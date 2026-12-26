import { Resolver } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { networkInterfaces } from "node:os";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { endpoint, formats, providers, relayAvailable, wireRequest } from "../src/ai/provider.js";
import { createRateLimiter } from "./http.js";

const message = z.strictObject({
  role: z.enum(["system", "user", "assistant"]),
  content: z.string().max(200000),
});
const chat = z.strictObject({
  model: z.string().trim().min(1).max(200),
  messages: z.array(message).min(1).max(16),
  stream: z.boolean().optional(),
  max_tokens: z.int().positive().max(32768).optional(),
});
const envelope = z.strictObject({
  base: z.string().max(1024),
  format: z.enum(Object.keys(formats)),
  chat: chat.optional(),
});

// Only globally routed addresses. Exclude local interfaces, special-use and transition ranges.
const blocked = new BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
  ["168.63.129.16", 32],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
])
  blocked.addSubnet(ip, bits, isIP(ip) === 6 ? "ipv6" : "ipv4");

export function publicAddress(ip) {
  const family = isIP(ip);
  return (
    (family === 4 || (family === 6 && /^[23][\da-f]{3}:/i.test(ip))) &&
    !blocked.check(ip, family === 6 ? "ipv6" : "ipv4")
  );
}

export function relayPolicy(env) {
  if (env.AI_RELAY_ENABLED !== "1") return env.AI_RELAY_ENABLED === "0" ? "off" : "sybil";
  return env.AI_RELAY_ALLOW_CUSTOM === "1" ? "custom" : "builtins";
}

export function destination(base, policy, origin) {
  const url = new URL(endpoint(base));
  if (
    !relayAvailable(base, policy) ||
    url.protocol !== "https:" ||
    url.port ||
    url.origin === origin ||
    isIP(url.hostname) ||
    !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(url.hostname) ||
    /\.(localhost|local|internal|home|lan|arpa|onion)$/.test(url.hostname) ||
    !/^\/[a-z0-9._~/-]*$/i.test(url.pathname) ||
    url.pathname.includes("//") ||
    url.href.replace(/\/$/, "") !== base
  )
    throw Error("Invalid provider");
  return url;
}

async function resolvePublic(host, signal) {
  const resolver = new Resolver({ timeout: 2500, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.throwIfAborted();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const results = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
    const addresses = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    if (!addresses.length) throw Error("DNS unavailable");
    const local = Object.values(networkInterfaces())
      .flat()
      .map((nic) => nic.address);
    return addresses.every((ip) => publicAddress(ip) && !local.includes(ip)) ? addresses[0] : null;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

function forward(url, address, wire, signal) {
  // Pin the verified IP, keeping TLS certificate checks and SNI on the original hostname.
  return new Promise((resolve, reject) => {
    const upstream = request(
      {
        hostname: address,
        port: 443,
        servername: url.hostname,
        agent: false,
        method: wire.body ? "POST" : "GET",
        path: url.pathname.replace(/\/$/, "") + wire.path,
        headers: { host: url.hostname, ...wire.headers },
        signal,
      },
      resolve,
    );
    upstream.on("error", reject);
    upstream.end(wire.body ? JSON.stringify(wire.body) : undefined);
  });
}

async function* bounded(source) {
  let bytes = 0;
  for await (const chunk of source) {
    bytes += chunk.length;
    if (bytes > 4_000_000) throw Error("Response too large");
    yield chunk;
  }
}

export function registerRelay(app, policy, origin, env) {
  if (policy === "off") return;
  const max = z.coerce
    .number()
    .int()
    .min(1)
    .max(300)
    .parse(env.AI_RELAY_RATE_LIMIT || 60);
  const timeout = z.coerce
    .number()
    .int()
    .min(1000)
    .max(120000)
    .parse(env.AI_RELAY_TIMEOUT_MS || 90000);
  const limit = createRateLimiter({ byAccount: true, max });
  const inFlight = new Map();
  let total = 0;
  async function relay(req, res, input, key) {
    const id = req.account.id;
    const parsed = envelope.safeParse(input);
    if (!parsed.success || !/^[\x21-\x7e]{1,4096}$/.test(key || "")) return res.sendStatus(400);
    const { base, format, chat } = parsed.data;
    const deny = () => res.set("X-Ares-Relay", "blocked").sendStatus(403);
    let url, wire;
    try {
      url = destination(base, policy, origin);
      wire = wireRequest(format, key, chat);
    } catch {
      return deny();
    }
    const active = inFlight.get(id) || 0;
    if (active >= 4 || total >= 32) return res.sendStatus(429);
    inFlight.set(id, active + 1);
    total++;
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(chat ? timeout : Math.min(timeout, 15000)),
    ]);
    try {
      const address = await resolvePublic(url.hostname, signal);
      if (!address) return deny();
      const upstream = await forward(url, address, wire, signal);
      const type = upstream.headers["content-type"]?.split(";")[0].trim().toLowerCase();
      const status = upstream.statusCode;
      if (
        status !== 200 ||
        (type !== "application/json" && !(chat?.stream && type === "text/event-stream"))
      ) {
        upstream.destroy();
        return res.sendStatus(status >= 400 && status <= 599 ? status : 502);
      }
      res.set("Content-Type", type);
      await pipeline(upstream, bounded, res, { signal });
    } catch {
      if (!res.headersSent && !res.destroyed) res.sendStatus(signal.aborted ? 504 : 502);
    } finally {
      total--;
      const remaining = inFlight.get(id) - 1;
      if (remaining) inFlight.set(id, remaining);
      else inFlight.delete(id);
    }
  }
  app.post("/api/ai/relay", limit, (req, res) =>
    relay(req, res, req.body, req.get("x-ares-provider-key")),
  );
  // Older installed Ares shells still use the fixed Sybil routes.
  const sybil = (req, res) =>
    relay(
      req,
      res,
      {
        base: providers.Sybil,
        format: "openai",
        chat: req.method === "POST" ? req.body : undefined,
      },
      req.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1],
    );
  app.get("/api/ai/sybil/models", limit, sybil);
  app.post("/api/ai/sybil/chat/completions", limit, sybil);
}
