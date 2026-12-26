import { WebSocketServer, WebSocket } from "ws";
import { z } from "zod";
import { createRateLimiter } from "./http.js";

// Piston must be an independently isolated, operator-controlled service.
export function registerRunner(app, base) {
  app.get("/api/runtimes", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    if (!base) return res.json([]);
    const runtimes = await request("runtimes");
    res.json([...new Set(runtimes.flatMap((r) => [r.language, ...r.aliases]))]);
  });
  if (!base) return;
  const url = new URL(base);
  if (!["http:", "https:"].includes(url.protocol)) throw Error("PISTON_URL");
  async function request(path, body) {
    const res = await fetch(new URL("/api/v2/" + path, url), {
      redirect: "error",
      signal: AbortSignal.timeout(14000),
      ...(body && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    if (!res.ok) throw Error("Runtime unavailable");
    return res.json();
  }
  app.post("/api/run", createRateLimiter({ max: 8 }), async (req, res) => {
    const { name, content } = z
      .object({
        name: z.string().regex(/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/),
        content: z.string().max(100000),
      })
      .parse(req.body);
    const extension = name.split(".").pop().toLowerCase();
    const runtimes = await request("runtimes");
    const runtime = runtimes.find((r) => r.language === extension || r.aliases.includes(extension));
    if (!runtime) return res.status(422).json({ message: `No runtime for .${extension}` });
    const result = await request("execute", {
      language: runtime.language,
      version: runtime.version,
      files: [{ name, content }],
      run_timeout: 3000,
      compile_timeout: 8000,
      run_memory_limit: 268435456,
      compile_memory_limit: 536870912,
    });
    res.json({
      output: [
        result.compile?.output,
        result.run?.output,
        `Exit: ${result.run?.code ?? result.compile?.code ?? "?"}`,
      ]
        .filter(Boolean)
        .join("\n")
        .slice(0, 64000),
    });
  });
}

const running = new Set();
const job = z.object({
  name: z.string().regex(/^[\w-]+\.[a-zA-Z0-9]+$/),
  content: z.string().max(100000),
  shell: z.boolean().optional(),
});
export function buildJob(input, runtimes) {
  const file = job.parse(input);
  const ext = file.shell ? "bash" : file.name.split(".").pop().toLowerCase();
  const runtime = runtimes.find((r) => r.language === ext || r.aliases.includes(ext));
  if (!runtime) throw Error("Runtime unavailable");
  return {
    type: "init",
    language: runtime.language,
    version: runtime.version,
    files: [
      file.shell
        ? { name: "session.sh", content: "exec bash --noprofile --norc -i" }
        : { name: file.name, content: file.content },
    ],
    run_timeout: 30000,
    compile_timeout: 8000,
    run_memory_limit: 268435456,
    compile_memory_limit: 536870912,
  };
}
export function interactive(server, { origin, session, base }) {
  if (!base) return;
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 420000 });
  const target = new URL("/api/v2/connect", base);
  target.protocol = target.protocol === "https:" ? "wss:" : "ws:";
  server.on("upgrade", async (req, socket, head) => {
    if (req.url !== "/interactive") return;
    socket.on("error", () => socket.destroy());
    try {
      if (req.headers.origin !== origin) return socket.destroy();
      const account = await session(req);
      const id = account?.user.id;
      if (!id || running.has(id) || running.size >= 4) return socket.destroy();
      sockets.handleUpgrade(req, socket, head, (ws) => {
        running.add(id);
        const timer = setTimeout(() => ws.terminate(), 45000);
        let backend,
          started = false,
          total = 0,
          received = 0;
        ws.on("close", () => {
          clearTimeout(timer);
          running.delete(id);
          backend?.terminate();
        });
        ws.on("error", () => ws.terminate());
        ws.on("message", async (data) => {
          try {
            const input = JSON.parse(data.toString());
            if (started) {
              received += data.length;
              if (received > 100000 || typeof input.stdin !== "string" || input.stdin.length > 4096)
                return ws.close(1003);
              if (backend?.readyState === 1)
                backend.send(JSON.stringify({ type: "data", stream: "stdin", data: input.stdin }));
              return;
            }
            started = true;
            const response = await fetch(new URL("/api/v2/runtimes", base), {
              redirect: "error",
              signal: AbortSignal.timeout(5000),
            });
            const init = buildJob(input, await response.json());
            if (ws.readyState !== 1) return;
            backend = new WebSocket(target, { maxPayload: 262144, handshakeTimeout: 5000 });
            backend.on("open", () => backend.send(JSON.stringify(init)));
            backend.on("message", (payload) => {
              total += payload.length;
              if (total > 1_000_000) return ws.close(1009);
              if (ws.readyState === 1) ws.send(payload.toString());
            });
            backend.on("close", () => ws.close());
            backend.on("error", () => ws.close(1011));
          } catch {
            ws.close(1008, "Runtime unavailable or invalid input");
          }
        });
      });
    } catch {
      socket.destroy();
    }
  });
}
