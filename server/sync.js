import { WebSocketServer } from "ws";
import { createHash } from "node:crypto";
import * as Y from "yjs";
import { z } from "zod";
import { storageQuota } from "./projects.js";
import { canWrite } from "./membership.js";
import { appendDiscussion, lineAnchor } from "../src/collaboration/documents.js";

function loadDocument(snapshot) {
  const doc = new Y.Doc({ gc: true });
  Y.applyUpdate(doc, snapshot);
  return doc;
}

// The server owns no bindings to this doc. Restore the last accepted state
// before any peer, ACK or queued write can see a rejected transaction.
function applyEdit(room, bytes) {
  let accepted = false;
  try {
    Y.applyUpdate(room.doc, bytes);
    const snapshot = Y.encodeStateAsUpdate(room.doc);
    if (!room.budget.accept(snapshot.length)) return false;
    room.snapshot = snapshot;
    accepted = true;
    return true;
  } finally {
    if (!accepted) {
      room.doc.destroy();
      room.doc = loadDocument(room.snapshot);
    }
  }
}

// Single VPS process: serialize snapshots per project and send transient cursors separately.
export function subscribe(server, { pool, origin, authorize, reserve = storageQuota(pool) }) {
  let stopping = false;
  const rooms = new Map(),
    pending = new Set(),
    sockets = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 + 1 });
  function flush(id, room) {
    clearTimeout(room.timer);
    room.timer = null;
    const state = room.snapshot;
    const snapshot = Buffer.from(state.buffer, state.byteOffset, state.byteLength);
    const receipts = [...room.clients].filter((ws) => ws.ack).map((ws) => [ws, ws.received]);
    const current = (room.persist = room.persist.then(async () => {
      try {
        const result = await pool.query(
          `UPDATE projects SET snapshot=$1,
           revision=revision+CASE WHEN snapshot=$1 THEN 0 ELSE 1 END,
           updated_at=CASE WHEN snapshot=$1 THEN updated_at ELSE now() END
           WHERE id=$2 AND state='active' AND generation=$3 RETURNING revision`,
          [snapshot, id, room.generation],
        );
        if (!result.rowCount) throw Error("Stale snapshot");
        room.durable = state;
        if (room.persist === current && !room.timer) room.budget.committed(snapshot.length);
        for (const [peer, received] of receipts) {
          if (peer.readyState === 1)
            peer.send(
              Buffer.concat([
                Buffer.from([3]),
                Buffer.from(JSON.stringify({ received, revision: result.rows[0].revision })),
              ]),
            );
        }
        if (!room.clients.size && !room.timer && room.persist === current) {
          rooms.delete(id);
          room.budget.release();
          room.doc.destroy();
        }
        return true;
      } catch {
        console.error("Project snapshot could not be persisted");
        if (room.persist === current && !room.timer)
          room.timer = setTimeout(() => flush(id, room), 5000);
        for (const peer of room.clients) peer.close(1011);
        return false;
      }
    }));
    return current;
  }
  server.on("upgrade", async (req, socket, head) => {
    if (stopping) return socket.destroy();
    if (
      req.url?.startsWith("/workspace/") &&
      process.env.WORKSPACE_URL &&
      process.env.WORKSPACE_TOKEN
    )
      return;
    if (req.url === "/interactive" && process.env.PISTON_URL) return;
    socket.on("error", () => socket.destroy());
    const [path, query] = req.url.split("?");
    const id = path.split("/")[2]?.toLowerCase();
    const v2 = query?.endsWith("&v=2");
    const generation =
      query === undefined ? 0 : Number(query.split("&")[0].slice("generation=".length));
    const attempt = { id, revoked: new Set() };
    const deny = () =>
      sockets.handleUpgrade(req, socket, head, (ws) => {
        ws.on("error", () => ws.terminate());
        ws.close(1008, "Access denied");
      });
    try {
      if (
        req.headers.origin !== origin ||
        (req.url !== `/sync/${id}` &&
          req.url !== `/sync/${id}?generation=${generation}${v2 ? "&v=2" : ""}`) ||
        !Number.isSafeInteger(generation) ||
        generation < 0 ||
        generation > 2147483647 ||
        !z.uuid().safeParse(id).success
      )
        return socket.destroy();
      pending.add(attempt);
      const grant = await authorize(req, id, generation);
      const member = typeof grant === "string" ? grant : grant?.id;
      const role = typeof grant === "string" ? "editor" : grant?.role;
      const blocked = () => attempt.revoked.has(member) || attempt.revoked.has(undefined);
      if (!member || blocked()) return deny();
      if (!rooms.has(id)) {
        const load = pool
          .query(
            "SELECT snapshot,owner FROM projects WHERE id=$1 AND state='active' AND generation=$2",
            [id, generation],
          )
          .then(async ({ rows }) => {
            const { snapshot, owner } = rows[0];
            const doc = loadDocument(snapshot);
            // Compact deleted payloads without rebasing IDs, anchors or offline edits.
            const compact = Y.encodeStateAsUpdate(doc);
            const budget = await reserve(owner, snapshot.length);
            return {
              doc,
              snapshot: compact.length < snapshot.length ? compact : snapshot,
              durable: snapshot,
              budget,
              generation,
              clients: new Set(),
              persist: Promise.resolve(),
            };
          })
          .catch((err) => {
            rooms.delete(id);
            throw err;
          });
        rooms.set(id, load);
      }
      const room = await rooms.get(id);
      if (blocked() || room.closing || room.generation !== generation) {
        if (!room.clients.size && !room.closing && !room.timer) flush(id, room);
        return deny();
      }
      sockets.handleUpgrade(req, socket, head, (ws) => {
        ws.member = member;
        ws.session = grant.session;
        ws.role = role;
        ws.ack = query !== undefined;
        ws.received = 0;
        room.clients.add(ws);
        const validate = setInterval(async () => {
          try {
            const fresh = await authorize(req, id, generation);
            if (
              typeof fresh === "string"
                ? fresh !== member
                : fresh?.id !== member || fresh?.role !== role
            )
              ws.close(1008);
            else ws.ping();
          } catch {
            ws.close(1011);
          }
        }, 60000);
        const broadcast = (data) => {
          for (const peer of room.clients)
            if (peer !== ws && peer.readyState === 1) peer.send(data);
        };
        ws.on("close", () => {
          clearInterval(validate);
          room.clients.delete(ws);
          if (!room.clients.size && !room.closing) flush(id, room);
        });
        ws.on("error", () => ws.terminate());
        ws.on("message", async (data, binary) => {
          if (ws.readyState !== 1 || room.closing) return;
          if (v2 && binary && data[0] === 5) {
            if (!canWrite(role) || ws.replaying || data.length <= 33) return ws.close(1008);
            ws.replaying = true;
            try {
              const fresh = await authorize(req, id, generation);
              if (
                room.closing ||
                ws.readyState !== 1 ||
                !fresh?.draftKey ||
                fresh.id !== member ||
                fresh.session !== ws.session ||
                fresh.role !== role ||
                fresh.draftKey !== grant.draftKey ||
                !canWrite(fresh.role)
              )
                return ws.close(1008);
              // Check and apply synchronously: a stale or duplicate replay must never overwrite a peer.
              const current = Y.encodeStateAsUpdate(room.doc);
              const digest = createHash("sha256").update(current).digest();
              if (!digest.equals(data.subarray(1, 33))) {
                // A lost receipt is distinguishable only if both live and committed
                // bytes match exactly. Keep the negative result for older v2 clients.
                const draft = data.subarray(33);
                if (draft.equals(current) && draft.equals(room.durable))
                  return ws.send(Buffer.from([6, 0, 1]));
                return ws.send(Buffer.from([6, 0]));
              }
              if (!applyEdit(room, data.subarray(33)))
                return ws.close(4009, "Cloud quota exceeded");
              const frame = Buffer.concat([Buffer.from([0]), data.subarray(33)]);
              ws.send(frame);
              broadcast(frame);
              if ((await flush(id, room)) && ws.readyState === 1) ws.send(Buffer.from([6, 1]));
            } catch {
              ws.close(1011);
            } finally {
              ws.replaying = false;
            }
            return;
          }
          if (!binary || !data.length || data[0] > 1) return ws.close(1003);
          try {
            if (data[0] === 0) {
              if (!canWrite(role)) return ws.close(1008, "Read only");
              if (!applyEdit(room, data.subarray(1))) return ws.close(4009, "Cloud quota exceeded");
              ws.received++;
              if (!room.timer) room.timer = setTimeout(() => flush(id, room), 500);
            } else if (data.length > 8192) return ws.close(1009);
            broadcast(data);
          } catch {
            ws.close(1007);
          }
        });
        if (v2)
          ws.send(
            Buffer.concat([
              Buffer.from([5]),
              Buffer.from(
                JSON.stringify({
                  member,
                  key: canWrite(role) ? grant.draftKey : null,
                }),
              ),
            ]),
          );
        if (!canWrite(role)) ws.send(Buffer.concat([Buffer.from([4]), Buffer.from(role)]));
        ws.send(Buffer.concat([Buffer.from([0]), room.snapshot]));
        ws.send(Buffer.concat([Buffer.from([2]), Y.encodeStateVector(room.doc)]));
      });
    } catch {
      socket.destroy();
    } finally {
      pending.delete(attempt);
    }
  });
  async function disconnect(id, member) {
    for (const attempt of pending) if (attempt.id === id) attempt.revoked.add(member);
    const room = await rooms.get(id);
    if (!room) return;
    if (room.closing) {
      if (!(await room.persist)) throw Error("Unable to save project");
      return;
    }
    if (member === undefined) room.closing = true;
    for (const peer of room.clients)
      if (room.closing || peer.member === member) {
        if (stopping) peer.close(1012, "Service restart");
        else peer.close(1008, "Access revoked");
      }
    if (room.closing && member === undefined) {
      // Close events can arrive after restore. Only this barrier may persist the retired room.
      room.clients.clear();
      if (!(await flush(id, room))) throw Error("Unable to archive unsaved changes");
    }
  }
  disconnect.snapshot = async (id) => {
    const room = await rooms.get(id);
    return room && !room.closing ? Buffer.from(room.snapshot) : null;
  };
  disconnect.session = (member, match) => {
    for (const attempt of pending) attempt.revoked.add(member);
    for (const ws of sockets.clients)
      if (ws.member === member && match(ws.session)) ws.close(1008, "Session ended");
  };
  // Commenters send a constrained HTTP command, never an arbitrary Yjs delta.
  disconnect.comment = async (id, account, body, mention) => {
    const room = await rooms.get(id);
    if (
      !room ||
      room.closing ||
      room.generation !== body.generation ||
      ![...room.clients].some(
        (ws) => ws.member === account.id && ws.role === "commenter" && ws.readyState === 1,
      )
    )
      return 409;
    const doc = loadDocument(room.snapshot);
    try {
      if (
        body.replyTo &&
        !doc
          .getArray("discussion")
          .toArray()
          .some((m) => m?.id === body.replyTo)
      )
        return 409;
      const anchor = body.path && lineAnchor(doc.getMap("files"), body.path, body.lineNumber);
      if (body.path && !anchor) return 409;
      let update;
      doc.once("update", (bytes) => {
        update = bytes;
      });
      appendDiscussion(doc, {
        id: crypto.randomUUID(),
        author: account.id,
        name: account.name || "Editor",
        message: body.message,
        time: Date.now(),
        ...(body.replyTo ? { replyTo: body.replyTo } : {}),
        ...(mention ? { mention } : {}),
        ...(anchor ? { path: body.path, lineNumber: body.lineNumber, anchor } : {}),
      });
      if (!applyEdit(room, update)) return 507;
      const frame = Buffer.concat([Buffer.from([0]), update]);
      for (const peer of room.clients) if (peer.readyState === 1) peer.send(frame);
      return (await flush(id, room)) ? 201 : 503;
    } finally {
      doc.destroy();
    }
  };
  disconnect.drain = async () => {
    stopping = true;
    for (const attempt of pending) attempt.revoked.add(undefined);
    await Promise.all([...rooms.keys()].map((id) => disconnect(id)));
  };
  return disconnect;
}
