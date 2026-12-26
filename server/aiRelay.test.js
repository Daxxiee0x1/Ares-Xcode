import assert from "node:assert/strict";
import test from "node:test";
import { Resolver } from "node:dns/promises";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { PassThrough, Readable } from "node:stream";
import { publicAddress, registerRelay, destination, relayPolicy } from "./aiRelay.js";
import {
  wireRequest,
  normalizeReply,
  streamChat,
  modelIds,
  request,
  providers,
} from "../src/ai/provider.js";

const base = "https://models.example.com/v1";
const chat = {
  model: "sample",
  messages: [
    { role: "system", content: "Guide" },
    { role: "user", content: "Hello" },
  ],
};
test("relay policy, destination and address restrictions", () => {
  assert.equal(relayPolicy({}), "sybil");
  assert.equal(relayPolicy({ AI_RELAY_ENABLED: "0" }), "off");
  assert.equal(relayPolicy({ AI_RELAY_ENABLED: "1" }), "builtins");
  assert.equal(relayPolicy({ AI_RELAY_ENABLED: "1", AI_RELAY_ALLOW_CUSTOM: "1" }), "custom");
  assert.equal(destination(base, "custom").host, "models.example.com");
  assert.throws(() => destination(base, "builtins"));
  for (const url of Object.values(providers).filter((s) => s.startsWith("https")))
    assert.doesNotThrow(() => destination(url, "builtins"));
  for (const invalid of [
    "http://localhost:11434/v1",
    "https://example.com:8443/v1",
    "https://user@example.com",
    base + "?foo=bar",
    "https://127.0.0.1",
    "https://example.com/%2e",
  ])
    assert.throws(() => destination(invalid, "custom"));
  for (const ip of [
    "127.0.0.1",
    "192.168.0.1",
    "169.254.169.254",
    "10.1.1.1",
    "::1",
    "::ffff:127.0.0.1",
    "fd00::1",
    "2001:db8::1",
  ])
    assert.equal(publicAddress(ip), false);
});

test("direct and relay send only to approved origins; relay does not put keys in the payload", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return Response.json({ data: [{ id: "demo" }] });
  });
  const config = { url: base, key: "fixture", keyOrigin: new URL(base).origin };
  await assert.rejects(request({ ...config, url: providers.OpenAI }, "/models"));
  await request(config, "/models");
  await request({ ...config, route: "relay" }, "/models");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, base + "/models");
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(calls[1].url, "/api/ai/relay");
  assert.equal(calls[1].options.headers["x-ares-provider-key"], "fixture");
  assert(!calls[1].options.body.includes("fixture"));
});

test("all supported chat dialects and streamed text", async () => {
  const examples = [
    [
      "openai",
      "/chat/completions",
      { choices: [{ message: { content: "ok" } }] },
      [{ choices: [{ delta: { content: "ok" } }] }, "[DONE]"],
    ],
    [
      "responses",
      "/responses",
      { output_text: "ok" },
      [
        { type: "response.output_text.delta", delta: "ok" },
        { type: "response.completed", response: {} },
      ],
    ],
    [
      "anthropic",
      "/messages",
      { content: [{ text: "ok" }] },
      [{ delta: { type: "text_delta", text: "ok" } }, { type: "message_stop" }],
    ],
    [
      "gemini",
      "/models/sample:generateContent",
      { candidates: [{ content: { parts: [{ text: "ok" }] } }] },
      [{ candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] }],
    ],
  ];
  for (const [format, path, result, chunks] of examples) {
    assert.equal(wireRequest(format, "test", chat).path, path);
    assert.equal(normalizeReply(format, result).choices[0].message.content, "ok");
    const body = new Response(
      chunks
        .map(
          (value) =>
            "data: " + (typeof value === "string" ? value : JSON.stringify(value)) + "\n\n",
        )
        .join(""),
    ).body;
    const streamed = await streamChat(body, () => {}, format);
    assert.equal(streamed.choices[0].message.content, "ok");
  }
  assert.deepEqual(modelIds({ models: [{ name: "models/sample" }] }), ["sample"]);
});

test("relay pins the approved address, keeps TLS hostname, strips session headers and rejects redirects", async (t) => {
  let call,
    status = 200,
    addresses = ["8.8.8.8"];
  t.mock.method(Resolver.prototype, "resolve4", async () => addresses);
  t.mock.method(Resolver.prototype, "resolve6", async () => []);
  t.mock.method(https, "request", (opts, respond) => {
    call = opts;
    const upstream = new PassThrough();
    upstream.on("finish", () =>
      respond(
        Object.assign(Readable.from([Buffer.from('{"data":[]}')]), {
          statusCode: status,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    return upstream;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  let handler;
  registerRelay(
    {
      post: (path, _, fn) => {
        if (path === "/api/ai/relay") handler = fn;
      },
      get() {},
    },
    "custom",
    "https://ares.example",
    {},
  );
  async function send() {
    const res = Object.assign(new PassThrough(), {
      set() {
        return this;
      },
      sendStatus(code) {
        this.code = code;
        this.end();
      },
    });
    res.resume();
    await handler(
      {
        account: { id: "demo" },
        get: (key) => (key === "x-ares-provider-key" ? "fixture" : "private"),
        body: { base, format: "openai", chat },
      },
      res,
    );
    return res.code;
  }
  assert.equal(await send(), undefined);
  assert.equal(call.hostname, addresses[0]);
  assert.equal(call.servername, "models.example.com");
  assert.equal(call.path, "/v1/chat/completions");
  assert.deepEqual(call.headers, {
    authorization: "Bearer fixture",
    "content-type": "application/json",
    host: "models.example.com",
  });
  status = 302;
  assert.equal(await send(), 502);
  addresses.push("127.0.0.1");
  call = null;
  assert.equal(await send(), 403);
  assert.equal(call, null);
});
