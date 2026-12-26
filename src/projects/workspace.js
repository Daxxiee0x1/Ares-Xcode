import { useEffect, useState } from "react";
import * as Y from "yjs";
import { IndexeddbPersistence } from "y-indexeddb";
import { Awareness, encodeAwarenessUpdate, applyAwarenessUpdate } from "y-protocols/awareness";
import { write, snapshot, patchSnapshot } from "../collaboration/documents";
export { write };
import { examples } from "./Samples";
import { safeMode } from "../startup";
import { observeFields } from "../collaboration/cursorPresence";
import { offlineJournal } from "./recovery";

const endpoint = import.meta.env.VITE_CLOUD_URL?.replace(/\/$/, "");
export const cloud = safeMode ? undefined : endpoint === "same-origin" ? location.origin : endpoint;
export async function api(path, body, signal) {
  const response = await fetch(`${cloud}/api/${path}`, {
    credentials: "include",
    cache: "no-store",
    signal,
    ...(body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = Error(data?.message || response.statusText);
    error.status = response.status;
    throw error;
  }
  if (data === null && path !== "auth/get-session") throw Error("Invalid response");
  return data;
}
export async function savePreferences(project, patch, sync) {
  const result = await api(
    `projects/${project.id}/preferences`,
    { generation: project.generation, ...patch },
    AbortSignal.timeout(15000),
  );
  // A late "opened" response must not overwrite a newer favorite or read marker.
  const changed = {};
  for (const key of Object.keys(patch)) {
    const field = key === "opened" ? "openedAt" : key;
    changed[field] = result[field];
  }
  sync((rows) =>
    rows.map((row) =>
      row.id === project.id && row.generation === project.generation ? { ...row, ...changed } : row,
    ),
  );
}
export function preference(key, fallback) {
  if (safeMode && ["settings", "timer", "current"].includes(key)) return fallback;
  try {
    return JSON.parse(localStorage.getItem("ares:" + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
export function store(key, data) {
  if (safeMode && ["settings", "timer", "current"].includes(key)) return;
  try {
    localStorage.setItem("ares:" + key, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
export function useWorkspace(project, initial, user) {
  const [state, set] = useState({});
  useEffect(() => {
    if (!project.owner || !state.awareness) return;
    state.awareness.setLocalStateField("name", user.name || "Editor");
  }, [user?.name, state.awareness, project.owner]);
  useEffect(() => {
    const doc = new Y.Doc(),
      map = doc.getMap("files");
    const awareness = new Awareness(doc);
    let alive = true,
      persistence,
      socket,
      recovery,
      reconnect;
    const update = (extra) => {
      if (alive) set((old) => ({ ...old, ...extra }));
    };
    let currentFiles;
    const ready = (status) => {
      currentFiles = snapshot(map);
      update({ map, files: currentFiles, status, awareness });
    };
    const dirty = new Map();
    let sent = 0,
      synced = false,
      changed = false,
      journal;
    map.observeDeep((events, transaction) => {
      if (!currentFiles) return;
      const paths = new Set();
      for (const event of events) {
        if (event.path.length) paths.add(event.path[0]);
        else for (const path of event.keysChanged) paths.add(path);
      }
      if (project.owner && transaction.local) for (const path of paths) dirty.set(path, sent + 1);
      currentFiles = patchSnapshot(currentFiles, map, paths);
      update({ files: currentFiles, dirty: new Set(dirty.keys()) });
    });
    const unwatch = observeFields(awareness, ["name"], () =>
      update({ people: [...awareness.getStates().values()].map((p) => p.name).filter(Boolean) }),
    );
    if (project.owner) {
      const hue = Array.from(user.id).reduce((n, c) => (31 * n + c.charCodeAt(0)) % 360, 0);
      awareness.setLocalState({ name: user.name || "Editor", hue });
      let restricted, identity;
      const send = (type, bytes) => {
        if (restricted && type === 0) return;
        if (type === 0) {
          update({ pending: true });
        }
        if (!synced || socket.readyState !== 1) return;
        if (type === 0 && bytes.byteLength > 8 * 1024 ** 2) {
          socket.close(4009, "Update too large");
          return;
        }
        if (type === 0) sent++;
        const frame = new Uint8Array(1 + bytes.byteLength);
        frame[0] = type;
        frame.set(bytes, 1);
        socket.send(frame);
      };
      const presence = () => send(1, encodeAwarenessUpdate(awareness, [doc.clientID]));
      const connect = () => {
        sent = 0;
        synced = false;
        for (const path of dirty.keys()) dirty.set(path, 1);
        restricted = undefined;
        socket = new WebSocket(
          cloud.replace(/^http/, "ws") +
            "/sync/" +
            project.id +
            "?generation=" +
            (project.generation ?? 0) +
            "&v=2",
        );
        socket.binaryType = "arraybuffer";
        socket.onmessage = (e) => {
          if (!alive || socket.readyState !== 1) return;
          const bytes = new Uint8Array(e.data),
            body = bytes.subarray(1);
          if (bytes[0] === 5) {
            const grant = JSON.parse(new TextDecoder().decode(body));
            if (grant.member !== user.id || (identity !== undefined && identity !== grant.key))
              return socket.close(4008);
            identity = grant.key;
            if (identity && !recovery)
              recovery = offlineJournal(
                identity,
                (patch) => {
                  if (patch.journal) journal = patch.journal;
                  update(patch);
                },
                (payload) => {
                  if (!synced || restricted || changed || socket.readyState !== 1) return false;
                  send(5, payload);
                  return true;
                },
              );
          } else if (identity === undefined) return socket.close(4008);
          else if (bytes[0] === 6) journal?.result(body[0] === 1, body[0] === 0 && body[1] === 1);
          else if (bytes[0] === 4) {
            restricted = new TextDecoder().decode(body);
            update({ restricted });
          } else if (bytes[0] === 3) {
            const { received, revision } = JSON.parse(new TextDecoder().decode(body));
            for (const [path, seq] of dirty) if (seq <= received) dirty.delete(path);
            if (synced && received === sent) {
              if (changed) journal?.ack();
              changed = false;
            }
            update({ pending: received !== sent, revision, dirty: new Set(dirty.keys()) });
          } else if (bytes[0] === 1) applyAwarenessUpdate(awareness, body, "remote");
          else if (bytes[0] === 2) {
            synced = true;
            update({ restricted });
            if (!restricted) send(0, Y.encodeStateAsUpdate(doc, body));
            presence();
            ready("online");
          } else Y.applyUpdate(doc, body, "remote");
        };
        socket.onclose = (event) => {
          if (alive) {
            if (synced) recovery?.disconnect(doc, !changed);
            synced = false;
            if (event.code === 1008 || event.code === 4008) {
              recovery?.close();
              update({ status: "revoked", journal: null, draft: null });
              return;
            }
            if (event.code === 4009 || event.code === 1009) {
              update({ status: "quota", pending: true });
              return;
            }
            update({ status: "offline" });
            reconnect = setTimeout(connect, 4000);
          }
        };
      };
      connect();
      // Monaco can emit one transaction per character in a single input event.
      // Quota checks and acknowledgements must apply to that edit as a unit.
      let batch = [];
      doc.on("update", (bytes, origin) => {
        if (origin === "remote") return;
        changed = true;
        batch.push(bytes);
        if (batch.length !== 1) return;
        queueMicrotask(() => {
          const updates = batch;
          batch = [];
          if (alive) {
            if (!synced) journal?.save(doc);
            send(0, updates.length === 1 ? updates[0] : Y.mergeUpdates(updates));
          }
        });
      });
      awareness.on("update", (_, origin) => {
        if (origin === "local") presence();
      });
    } else {
      const start = (status) => {
        if (!alive) return;
        if (!doc.getMap("meta").get("initialized")) {
          const seed = localSeed(initial, examples, project.id);
          if (!seed || map.size || (status === "memory" && !initial))
            return update({ status: "unavailable" });
          doc.transact(() => {
            write(map, seed);
            doc.getMap("meta").set("initialized", true);
          });
        }
        ready(status);
      };
      try {
        persistence = new IndexeddbPersistence("ares-" + project.id, doc);
        persistence.whenSynced
          .then(() => start("local"))
          .catch(() => update({ status: "unavailable" }));
        persistence._db.catch(() => start("memory"));
      } catch {
        start("memory");
      }
    }
    return () => {
      alive = false;
      recovery?.close();
      clearTimeout(reconnect);
      unwatch();
      awareness.destroy();
      socket?.close();
      doc.destroy();
    };
  }, [project.id]);
  return state;
}

export async function localFiles(project) {
  if (project.owner) throw Error("Local projects only");
  const doc = new Y.Doc();
  try {
    const db = new IndexeddbPersistence("ares-" + project.id, doc);
    await db._db;
    await db.whenSynced;
    if (doc.getMap("meta").get("initialized")) return snapshot(doc.getMap("files"));
    if (Object.hasOwn(examples, project.id)) return examples[project.id];
    throw Error("IndexedDB: project unavailable");
  } finally {
    doc.destroy();
  }
}

export function readProjects(raw, defaults) {
  if (raw == null) return { projects: defaults, damaged: false };
  let rows;
  try {
    rows = JSON.parse(raw);
  } catch {
    return { projects: [], damaged: true };
  }
  if (!Array.isArray(rows)) return { projects: [], damaged: true };
  const seen = new Set();
  const projects = rows.filter((p) => {
    if (
      !p ||
      typeof p.id !== "string" ||
      !p.id ||
      seen.has(p.id) ||
      p.owner ||
      typeof p.name !== "string" ||
      (p.type != null && typeof p.type !== "string")
    )
      return false;
    seen.add(p.id);
    return true;
  });
  return { projects, damaged: rows.length !== projects.length };
}

export function startupProject(projects, last) {
  return projects.find((p) => !p.trashed && (last == null || p.id === last));
}

function localSeed(initial, examples, id) {
  return initial ?? (Object.hasOwn(examples, id) ? examples[id] : undefined);
}
