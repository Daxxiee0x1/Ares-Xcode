import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";

const packet = z.discriminatedUnion("type", [
  z.object({ type: z.literal("input"), data: z.string().max(16384) }),
  z.object({
    type: z.literal("resize"),
    cols: z.int().min(1).max(500),
    rows: z.int().min(1).max(300),
  }),
  z.object({ type: z.literal("kill") }),
]);
const response = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("output"), data: z.string() }),
  z.object({ type: z.literal("exit"), code: z.int() }),
]);
export function workspaceBridge(server, { url, token, origin, authorize }) {
  if (!url || !token) return () => {};
  const gateway = new URL(url);
  if (
    (gateway.protocol !== "wss:" &&
      !(gateway.protocol === "ws:" && ["localhost", "127.0.0.1"].includes(gateway.hostname))) ||
    gateway.username ||
    gateway.password ||
    gateway.search ||
    gateway.hash
  )
    throw Error("Invalid WORKSPACE_URL");
  const clients = new WebSocketServer({ noServer: true, maxPayload: 65536 });
  const attempts = new Set();
  server.on("upgrade", async (req, socket, head) => {
    if (!req.url?.startsWith("/workspace/")) return;
    socket.on("error", () => socket.destroy());
    const [path, query] = req.url.split("?");
    const [, , project, terminal, ...extra] = path.split("/");
    const generation = query === undefined ? 0 : Number(query.slice("generation=".length));
    if (
      req.headers.origin !== origin ||
      (req.url !== path && req.url !== `${path}?generation=${generation}`) ||
      !Number.isSafeInteger(generation) ||
      generation < 0 ||
      generation > 2147483647 ||
      extra.length ||
      ![project, terminal].every((id) => z.uuid().safeParse(id).success && id === id.toLowerCase())
    )
      return socket.destroy();
    if (attempts.size + clients.clients.size >= 64) return socket.destroy();
    const attempt = { project, revoked: new Set() };
    attempts.add(attempt);
    try {
      const user = await authorize(req, project, generation);
      if (
        !user ||
        attempt.revoked.has(user) ||
        attempt.revoked.has(undefined) ||
        socket.destroyed ||
        [...clients.clients].filter((client) => client.user === user).length >= 4
      )
        return socket.destroy();
      clients.handleUpgrade(req, socket, head, (client) => {
        client.user = user;
        client.project = project;
        const peer = new WebSocket(gateway, {
          headers: { Authorization: `Bearer ${token}` },
          handshakeTimeout: 8000,
          maxPayload: 262144,
        });
        const end = () => {
          if (peer.readyState < 2) peer.terminate();
        };
        const stop = () => {
          end();
          client.close(1011);
        };
        let ready = false;
        const startup = setTimeout(stop, 20000);
        client.on("error", stop);
        peer.on("error", stop);
        const check = setInterval(async () => {
          try {
            if ((await authorize(req, project, generation)) !== user) client.revoke();
          } catch {
            stop();
          }
        }, 30000);
        client.revoke = () => {
          end();
          client.close(1008);
        };
        client.on("close", () => {
          clearTimeout(startup);
          clearInterval(check);
          end();
        });
        peer.on("close", () => client.close());
        peer.on("open", () =>
          peer.send(JSON.stringify({ type: "attach", user, project, terminal })),
        );
        peer.on("message", (raw) => {
          if (client.readyState !== 1) return;
          if (client.bufferedAmount > 1024 * 1024) return stop();
          try {
            const msg = response.parse(JSON.parse(raw));
            if (msg.type === "ready") {
              clearTimeout(startup);
              ready = true;
            }
            if (msg.type === "exit") ready = false;
            client.send(JSON.stringify(msg));
          } catch {
            stop();
          }
        });
        client.on("message", (raw) => {
          if (
            !ready ||
            client.readyState !== 1 ||
            peer.readyState !== 1 ||
            peer.bufferedAmount > 262144
          )
            return stop();
          try {
            peer.send(JSON.stringify(packet.parse(JSON.parse(raw))));
          } catch {
            client.revoke();
          }
        });
      });
    } catch {
      socket.destroy();
    } finally {
      attempts.delete(attempt);
    }
  });
  return (project, user) => {
    for (const item of attempts) if (item.project === project) item.revoked.add(user);
    for (const client of clients.clients)
      if (client.project === project && (user === undefined || client.user === user))
        client.revoke();
  };
}
