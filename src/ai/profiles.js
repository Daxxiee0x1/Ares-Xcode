import { useEffect, useState } from "react";
import { endpoint, formats, providers } from "./provider";

export const copilotId = "github-copilot";
export function profileName(profile, t) {
  const preset = Object.keys(providers).find((k) => providers[k] === profile.url);
  return (
    profile.name.trim() ||
    (profile.url === copilotId ? "GitHub Copilot" : preset) ||
    (profile.url && "Custom") ||
    t("Profil baru", "New profile")
  );
}
function blank(id) {
  return { id, name: "", url: "", model: "", models: [], key: "", route: "auto" };
}
const text = (value) => (typeof value === "string" ? value : "");
// Persist only the public profile fields. Never spread the live object into storage.
function metadata(item) {
  let url = "";
  try {
    url = item.url === copilotId ? copilotId : endpoint(item.url);
  } catch {
    /* incomplete input */
  }
  return {
    id: item.id,
    name: text(item.name).slice(0, 60),
    url,
    route: ["direct", "relay"].includes(item.route) ? item.route : "auto",
    format: Object.hasOwn(formats, item.format) ? item.format : undefined,
    model: text(item.model).slice(0, 200),
    agentProfile: text(item.agentProfile),
    agentModel: text(item.agentModel).slice(0, 200),
    inlineModel: text(item.inlineModel).slice(0, 200),
    stream: item.stream === true,
  };
}
function read(owner) {
  const key = owner && `ares:providers:${owner}`;
  try {
    const stored = key && JSON.parse(localStorage.getItem(key));
    if (Array.isArray(stored?.items) && stored.items.length) {
      const items = stored.items
        .filter((p) => typeof p?.id === "string")
        .map((p) => ({ ...blank(p.id), ...metadata(p) }));
      if (items.length)
        return {
          key,
          items,
          active: items.some((p) => p.id === stored.active) ? stored.active : items[0].id,
        };
    }
  } catch {
    /* In-memory profiles work when storage is unavailable. */
  }
  const id = owner ? crypto.randomUUID() : "default";
  return { key, items: [blank(id)], active: id };
}
export function useProviderProfiles(owner) {
  const [state, update] = useState(() => read(owner));
  const [storageError, report] = useState(false);
  const key = owner && `ares:providers:${owner}`;
  if (state.key !== key) update(read(owner));
  const { items, active } = state;
  const config = items.find((p) => p.id === active);
  useEffect(() => {
    if (!key || key !== state.key || !state.dirty) return;
    try {
      localStorage.setItem(key, JSON.stringify({ active, items: items.map(metadata) }));
      report(false);
    } catch {
      report(true);
    }
  }, [key, state]);
  function save(change) {
    update((old) => {
      if (old.key !== key) return old;
      const previous = old.items.find((p) => p.id === active);
      if (!previous) return old;
      const value = typeof change === "function" ? change(previous) : change;
      const current = { name: previous.name, route: "auto", ...value, id: active };
      return {
        ...old,
        dirty: true,
        items: old.items.map((p) =>
          p.id === active ? current : current.inline && p.inline ? { ...p, inline: false } : p,
        ),
      };
    });
  }
  function stopInline() {
    update((old) =>
      old.items.some((p) => p.inline)
        ? { ...old, items: old.items.map((p) => (p.inline ? { ...p, inline: false } : p)) }
        : old,
    );
  }
  return {
    config,
    save,
    items,
    storageError,
    stopInline,
    inline: items.find((p) => p.inline),
    select(id) {
      if (items.some((p) => p.id === id)) update({ ...state, active: id, dirty: true });
    },
    add() {
      const p = blank(crypto.randomUUID());
      update({ ...state, active: p.id, items: [...items, p], dirty: true });
    },
    remove() {
      const remaining = items
        .filter((p) => p.id !== active)
        .map((p) => (p.agentProfile === active ? { ...p, agentProfile: "" } : p));
      if (!remaining.length) remaining.push(blank(crypto.randomUUID()));
      update({ ...state, active: remaining[0].id, items: remaining, dirty: true });
    },
  };
}
