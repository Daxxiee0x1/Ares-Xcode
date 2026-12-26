import { useState } from "react";
import { Icon } from "../ui/Controls";
import { Plus, Minus, ChevronRight, Palette } from "lucide-react";
import { selectedTheme } from "../ui/themes";

export const editorDefaults = {
  size: 14,
  wrap: false,
  minimap: false,
  sticky: false,
  whitespace: false,
  ruler: 0,
  formatOnSave: false,
  hideCursors: false,
  rememberLayout: false,
  paletteKey: "p",
};

export function readEditorSettings(raw) {
  if (raw.length > 4096) throw Error("Too large");
  const value = JSON.parse(raw);
  if (!value || Array.isArray(value) || typeof value !== "object" || !Object.keys(value).length)
    throw Error("Settings object required");
  for (const [key, v] of Object.entries(value)) {
    if (
      !Object.hasOwn(editorDefaults, key) ||
      typeof v !== typeof editorDefaults[key] ||
      (key === "size" && !(Number.isInteger(v) && v >= 11 && v <= 24)) ||
      (key === "ruler" && ![0, 80, 100, 120].includes(v)) ||
      (key === "paletteKey" && !["p", "o"].includes(v))
    )
      throw Error("Invalid setting");
  }
  return value;
}

export function portableSettings(prefs) {
  return Object.fromEntries(
    Object.entries(editorDefaults).map(([key, v]) => [key, prefs[key] ?? v]),
  );
}

export function downloadJSON(name, value) {
  const link = document.createElement("a");
  link.download = name + ".json";
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

export default function EditorSettings({ prefs, t, change, zoom, appearance, open }) {
  const [search, filter] = useState("");
  const [json, edit] = useState("");
  const [error, fail] = useState(false);
  const labels = {
    wrap: t("Bungkus baris", "Word wrap"),
    minimap: t("Peta kode", "Minimap"),
    sticky: t("Gulir melekat", "Sticky scroll"),
    formatOnSave: t("Format saat Ctrl+S", "Format on Ctrl+S"),
    hideCursors: t("Tampilkan kursor kolaborator", "Show collaborator cursors"),
    whitespace: t("Tampilkan spasi dan tab", "Show whitespace"),
    rememberLayout: t("Ingat tata letak proyek lokal", "Remember local project layout"),
  };
  const matches = (label) => label.toLowerCase().includes(search.trim().toLowerCase());
  const controls = [
    [
      t("Bahasa", "Language"),
      <select
        key="language"
        aria-label={t("Bahasa", "Language")}
        value={prefs.lang}
        onChange={(e) => change({ lang: e.target.value })}
      >
        <option value="en">English</option>
        <option value="id">Bahasa Indonesia</option>
      </select>,
    ],
    [
      appearance,
      <button className="btn" onClick={open}>
        <Palette />
        {prefs.theme?.name || selectedTheme(prefs).name}
        <ChevronRight />
      </button>,
    ],
    [
      t("Ukuran editor", "Editor font size"),
      <div className="flex items-center">
        <Icon title={t("Perkecil", "Decrease font size")} icon={Minus} onClick={() => zoom(-1)} />
        {prefs.size}px
        <Icon title={t("Perbesar", "Increase font size")} icon={Plus} onClick={() => zoom(1)} />
      </div>,
    ],
    [
      t("Garis kolom", "Column ruler"),
      <select value={prefs.ruler ?? 0} onChange={(e) => change({ ruler: Number(e.target.value) })}>
        {[0, 80, 100, 120].map((v) => (
          <option key={v} value={v}>
            {v || t("Mati", "Off")}
          </option>
        ))}
      </select>,
    ],
    [
      t("Palet perintah", "Command palette"),
      <select
        value={prefs.paletteKey || "p"}
        onChange={(e) => change({ paletteKey: e.target.value })}
      >
        <option value="p">Ctrl+Shift+P</option>
        <option value="o">Ctrl+Shift+O</option>
      </select>,
    ],
    ...Object.entries(labels).map(([k, label]) => [
      label,
      <input
        type="checkbox"
        checked={k === "hideCursors" ? !prefs[k] : !!prefs[k]}
        onChange={() => change({ [k]: !prefs[k] })}
      />,
    ]),
  ].filter(([label]) => matches(label));
  function apply(raw) {
    try {
      change(readEditorSettings(raw));
      fail(false);
      edit(JSON.stringify(portableSettings({ ...prefs, ...readEditorSettings(raw) }), null, 2));
    } catch {
      fail(true);
    }
  }
  return (
    <>
      <input
        type="search"
        data-dialog-focus
        aria-label={t("Cari pengaturan", "Search settings")}
        placeholder={t("Cari pengaturan…", "Search settings…")}
        value={search}
        onChange={(e) => filter(e.target.value)}
      />
      {!controls.length && <p role="status">{t("Tidak ada hasil.", "No matching settings.")}</p>}
      {controls.map(([label, control]) => (
        <div
          key={control.key ?? label}
          className="flex items-center justify-between flex-wrap gap-2"
        >
          <span>{label}</span>
          {control.type === "input" || control.type === "select" ? (
            <label>
              <span className="sr-only">{label}</span>
              {control}
            </label>
          ) : (
            control
          )}
        </div>
      ))}
      <details
        onToggle={(e) => {
          if (e.target.open) edit(JSON.stringify(portableSettings(prefs), null, 2));
        }}
      >
        <summary>{t("Pengaturan editor · JSON", "Editor settings · JSON")}</summary>
        <div className="stack mt-3">
          <textarea
            aria-label="JSON"
            rows={7}
            spellCheck={false}
            value={json}
            onChange={(e) => edit(e.target.value)}
          />
          <label>
            {t("Impor JSON", "Import JSON")}
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files[0];
                if (!file) return;
                try {
                  if (file.size > 4096) throw Error();
                  edit(await file.text());
                  fail(false);
                } catch {
                  fail(true);
                }
              }}
            />
          </label>
          {error && (
            <p role="alert">
              {t(
                "Periksa JSON, nama pengaturan, dan ukuran (maks. 4 KB).",
                "Check JSON, supported keys and size (4 KB max).",
              )}
            </p>
          )}
          <div className="flex gap-2 flex-wrap">
            <button className="btn primary" onClick={() => apply(json)}>
              {t("Terapkan", "Apply")}
            </button>
            <button
              className="btn"
              onClick={() => downloadJSON("ares-editor", portableSettings(prefs))}
            >
              {t("Ekspor JSON", "Export JSON")}
            </button>
            <button className="btn" onClick={() => edit(JSON.stringify(editorDefaults, null, 2))}>
              {t("Muat nilai awal", "Load defaults")}
            </button>
          </div>
        </div>
      </details>
    </>
  );
}
