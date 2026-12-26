import * as Y from "yjs";
import { get, set, del } from "idb-keyval";
import { snapshot } from "../collaboration/documents.js";

// Only the authorized socket supplies this session/project/generation key.
// Neither the key nor a readable project identifier goes into IndexedDB.
export async function vault(secret) {
  const raw = Uint8Array.from(atob(secret), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  const id =
    "ares:draft:1:" +
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", raw))).join(".");
  return {
    id,
    async seal(base, state) {
      if (state.length > 8 * 1024 ** 2 - 32) throw Error("Draft too large");
      const bytes = new Uint8Array(32 + state.length);
      if (base) bytes.set(new Uint8Array(await crypto.subtle.digest("SHA-256", base)));
      bytes.set(state, 32);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      return { iv, data: await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes) };
    },
    async open({ iv, data }) {
      const bytes = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data));
      const doc = new Y.Doc();
      try {
        Y.applyUpdate(doc, bytes.subarray(32));
        return {
          bytes,
          files: snapshot(doc.getMap("files")),
          conflict: !bytes.subarray(0, 32).some(Boolean),
        };
      } finally {
        doc.destroy();
      }
    },
  };
}

export function offlineJournal(secret, notify, replay, storage = { get, set, del }) {
  let enabled = false,
    active = true,
    ready = false,
    saved,
    base,
    sequence = 0,
    pending,
    locked = false,
    deleting = false,
    recorded = false;
  let writes = Promise.resolve();
  const release = Promise.withResolvers();
  const warn = () => notify({ draftSaved: false, draftError: true });
  const setup = vault(secret)
    .then(async (box) => {
      await navigator.locks.request(box.id, { ifAvailable: true }, async (lock) => {
        if (!active || !lock) return;
        const entry = await storage.get(box.id);
        if (entry) saved = await box.open(entry);
        if (!active) return;
        ready = true;
        function discard() {
          if (!active || locked || deleting) return;
          deleting = !!saved;
          pending = null;
          const ticket = ++sequence;
          notify({ draftSaved: false });
          writes = writes
            .then(() => storage.del(box.id))
            .then(() => {
              saved = null;
              notify({ draft: null, ...(ticket === sequence && { draftError: false }) });
            })
            .catch(warn)
            .finally(() => {
              deleting = false;
            });
        }
        function offer() {
          notify({
            draft: {
              files: saved.files,
              conflict: saved.conflict,
              matched: saved.matched,
              discard,
              apply() {
                if (locked || deleting || !active || !saved || saved.conflict) return;
                locked = replay(saved.bytes);
                notify({ replaying: locked });
              },
            },
          });
        }
        if (saved) offer();
        notify({
          journal: {
            toggle(on) {
              if (!active || saved) return;
              enabled = on;
              notify({ journalEnabled: on });
              if (!on && !saved) discard();
            },
            save(doc) {
              if (!enabled || saved || !active) return;
              recorded = true;
              const ticket = ++sequence;
              const original = base;
              notify({ draftSaved: false });
              pending = null;
              try {
                pending = Y.encodeStateAsUpdate(doc);
              } catch {
                warn();
                return;
              }
              writes = writes
                .then(async () => {
                  // A delayed write must never borrow the next connection's base
                  // or report a later, failed snapshot as safely stored.
                  if (ticket !== sequence) return;
                  const state = pending;
                  pending = null;
                  await storage.set(box.id, await box.seal(original, state));
                  if (ticket === sequence) notify({ draftSaved: true, draftError: false });
                })
                .catch(() => {
                  if (ticket === sequence) warn();
                });
            },
            ack() {
              if (recorded && !saved) {
                recorded = false;
                discard();
              }
            },
            result(ok, matched = false) {
              if (!active || !locked || !saved) return;
              locked = false;
              notify({ replaying: false });
              if (ok) discard();
              else if (saved) {
                saved.conflict = true;
                saved.matched = matched;
                offer();
              }
            },
          },
        });
        await release.promise;
        await writes;
      });
      if (active && !ready) warn();
    })
    .catch(warn);
  return {
    disconnect(doc, clean) {
      base = null;
      if (enabled && clean) {
        try {
          base = Y.encodeStateAsUpdate(doc);
        } catch {
          warn();
        }
      }
      locked = false;
      notify({ replaying: false });
    },
    close() {
      active = false;
      release.resolve();
      return setup;
    },
  };
}
