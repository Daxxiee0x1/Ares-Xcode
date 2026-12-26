import { lazy, Suspense, useEffect, useState, useRef } from "react";
import { get, update } from "idb-keyval";
import { snapshot } from "../collaboration/documents";
import { applyEdits } from "../ai/agent";
import { Save, RotateCcw } from "lucide-react";
const Diff = lazy(() => import("./Diff"));

export function useTimeMachine({ project, map, files, t }) {
  const [history, list] = useState([]),
    [error, fail] = useState("");
  const key = project.owner ? null : `ares:versions:${project.id}`;
  useEffect(() => {
    if (key)
      get(key)
        .then((saved) => list((old) => (old.length ? old : saved || [])))
        .catch(() => fail(t("Riwayat tidak tersedia", "History unavailable")));
  }, [key]);
  async function record(auto = false) {
    const entry = { time: Date.now(), files: snapshot(map), auto };
    try {
      if (key) {
        await update(key, (old) => archive(old, entry));
        list(await get(key));
      } else list(archive(history, entry));
      fail("");
      return entry;
    } catch {
      fail(
        t(
          "Versi gagal disimpan. Ekspor ZIP sebelum melanjutkan.",
          "Could not save a version. Export ZIP before continuing.",
        ),
      );
      return null;
    }
  }
  useEffect(() => {
    if (!key) return;
    const id = setTimeout(() => record(true), 10000);
    return () => clearTimeout(id);
  }, [files, key]);
  return { history, record, error };
}
export function Timeline({ machine, map, files, t, pause, close, cloud, copyLocal }) {
  const [item, select] = useState(null),
    [file, focus] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const edits = item ? delta(files, item.files) : [];
  const current = edits.find((e) => e.path === file) || edits[0];
  async function restore(all) {
    if (cloud) return;
    if (
      !confirm(
        all
          ? t(
              "Pulihkan semua berkas? Berkas baru setelah versi ini akan dihapus.",
              "Restore all files? Files added later will be removed.",
            )
          : t("Pulihkan berkas yang dipilih?", "Restore selected file?"),
      )
    )
      return;
    wait(true);
    try {
      const backup = await machine.record();
      if (!backup) return;
      if (delta(files, snapshot(map)).length) throw Error("stale");
      pause();
      applyEdits(map, all ? edits : [current]);
      close();
    } catch {
      fail(t("Berkas berubah, periksa ulang.", "Files changed. Review again."));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="stack">
      <p>
        {!cloud
          ? t(
              "Versi di browser ini. Otomatis setelah 10 detik tanpa edit.",
              "Browser history. Auto-snapshot after 10 seconds idle.",
            )
          : t(
              "Versi cloud hanya untuk sesi ini. Pemulihan membuat proyek lokal baru.",
              "Cloud checkpoints last this session only. Restoring creates a new local project.",
            )}
      </p>
      <button className="btn" disabled={busy} onClick={() => machine.record()}>
        <Save />
        {t("Simpan versi", "Save checkpoint")}
      </button>
      {machine.error && <p role="alert">{machine.error}</p>}
      {error && <p role="alert">{error}</p>}
      {item ? (
        <>
          <button className="btn" disabled={busy} onClick={() => select(null)}>
            {t("Semua versi", "All versions")}
          </button>
          {current ? (
            <>
              <select
                aria-label={t("Perubahan", "Changes")}
                value={current.path}
                onChange={(e) => focus(e.target.value)}
              >
                {edits.map((e) => (
                  <option key={e.path}>{e.path}</option>
                ))}
              </select>
              <Suspense fallback="…">
                <Diff path={current.path} before={current.original} after={current.text} />
              </Suspense>
            </>
          ) : (
            <p>{t("Tidak ada perubahan.", "No differences.")}</p>
          )}
          {cloud ? (
            <button
              className="btn primary"
              disabled={busy}
              onClick={async () => {
                if (
                  !confirm(
                    t(
                      "Buka salinan lokal? Ekspor perubahan cloud yang belum tersimpan sebelum berpindah.",
                      "Open a local copy? Export unsaved cloud changes before switching.",
                    ),
                  )
                )
                  return;
                wait(true);
                try {
                  await copyLocal(item.files);
                } catch (err) {
                  fail(err.message);
                  wait(false);
                }
              }}
            >
              {t("Pulihkan sebagai salinan lokal", "Restore as local copy")}
            </button>
          ) : (
            current && (
              <div className="flex flex-wrap gap-2">
                <button className="btn" onClick={() => restore(false)} disabled={busy}>
                  {t("Pulihkan berkas", "Restore file")}
                </button>
                <button className="btn primary" disabled={busy} onClick={() => restore(true)}>
                  <RotateCcw />
                  {t("Pulihkan semua", "Restore all")} ({edits.length})
                </button>
              </div>
            )
          )}
        </>
      ) : (
        machine.history.map((entry, i) => (
          <button key={i} className="listbutton" onClick={() => select(entry)}>
            {new Date(entry.time).toLocaleString()} · {entry.auto ? "Auto" : "Manual"}{" "}
            <small>({Object.keys(entry.files).length})</small>
          </button>
        ))
      )}
    </div>
  );
}
export function ReplaceDialog({ files, map, pause, t }) {
  const worker = useRef();
  const [edits, set] = useState([]),
    [undo, invert] = useState([]),
    [msg, note] = useState(""),
    [index, choose] = useState(0),
    [busy, wait] = useState(false);
  useEffect(() => () => worker.current?.(), []);
  function preview(e) {
    e.preventDefault();
    worker.current?.();
    note("");
    choose(0);
    wait(true);
    const params = Object.fromEntries(new FormData(e.currentTarget));
    const task = new Worker(new URL("./replace.worker.js", import.meta.url), { type: "module" });
    const timeout = setTimeout(() => finish(null), 3000);
    worker.current = () => {
      clearTimeout(timeout);
      task.terminate();
    };
    function finish(data) {
      worker.current();
      wait(false);
      set(data || []);
      if (!data) note(t("Pola tidak valid atau terlalu berat.", "Invalid or expensive pattern."));
      else if (!data.length) note(t("Tidak ada perubahan", "No changes"));
    }
    task.onmessage = (event) => finish(event.data);
    task.onerror = () => finish(null);
    task.postMessage({ ...params, files });
  }
  function apply(inverse = false) {
    try {
      pause();
      const result = applyEdits(map, inverse ? undo : edits);
      set([]);
      invert(inverse ? [] : result);
      note(t("Selesai", "Done"));
    } catch {
      note(t("Berkas berubah. Periksa kembali.", "Files changed. Review again."));
    }
  }
  const item = edits[index];
  return (
    <div className="stack">
      <form
        className="stack"
        onSubmit={preview}
        onChange={() => {
          set([]);
          note("");
        }}
      >
        <fieldset className="stack" disabled={busy}>
          <label>
            {t("Cari", "Find")}
            <input name="query" required />
          </label>
          <label>
            {t("Ganti dengan teks", "Replace with literal text")}
            <input name="replacement" />
          </label>
          <label>
            {t("Jalur memuat", "Path contains")}
            <input name="filter" />
          </label>
          <div className="flex gap-4">
            <label>
              <input name="regex" type="checkbox" /> Regex
            </label>
            <label>
              <input name="sensitive" type="checkbox" /> {t("Peka huruf", "Match case")}
            </label>
          </div>
          <button className="btn">{busy ? "…" : t("Pratinjau", "Preview")}</button>
        </fieldset>
      </form>
      {item && (
        <>
          <select
            value={index}
            aria-label={t("Berkas", "Files")}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {edits.map((v, i) => (
              <option key={v.path} value={i}>
                {v.path} ({v.count})
              </option>
            ))}
          </select>
          <Suspense fallback="…">
            <Diff path={item.path} before={item.original} after={item.text} />
          </Suspense>
          <button className="btn primary" onClick={() => apply()}>
            {t("Ganti semua", "Replace all")} ({edits.length})
          </button>
        </>
      )}
      {msg && <p role="status">{msg}</p>}
      {!!undo.length && (
        <button className="btn" onClick={() => apply(true)}>
          Undo
        </button>
      )}
    </div>
  );
}
export function MobileKeys({ editor }) {
  return (
    <div className="touch-keys">
      {["Tab", "Esc", "←", "→", "{", "}", "(", ")", "[", "]", ";", "=", "/", "|"].map((key) => (
        <button
          key={key}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            const ed = editor.current;
            if (!ed) return;
            ed.focus();
            const action = {
              Tab: "tab",
              Esc: "hideSuggestWidget",
              "←": "cursorLeft",
              "→": "cursorRight",
            }[key];
            ed.trigger("toolbar", action || "type", { text: key });
          }}
        >
          {key}
        </button>
      ))}
    </div>
  );
}

export function lineEnding(text) {
  if (/\r(?!\n)/.test(text)) return "mixed";
  if (!text.includes("\r\n")) return "LF";
  return /(^|[^\r])\n/.test(text) ? "mixed" : "CRLF";
}

// Retain character IDs (including line anchors) rather than replacing the file.
export function convertEndings(text, original, ending, origin) {
  if (!["LF", "CRLF"].includes(ending) || text.toString() !== original) return false;
  const target = ending === "LF" ? "\n" : "\r\n";
  const delta = [];
  let offset = 0;
  for (const match of original.matchAll(/\r\n?|\n/g)) {
    if (match[0] === target) continue;
    if (match.index > offset) delta.push({ retain: match.index - offset });
    delta.push({ delete: match[0].length }, { insert: target });
    offset = match.index + match[0].length;
  }
  if (delta.length) text.doc.transact(() => text.applyDelta(delta), origin);
  return true;
}

export function applyFormat(ed, model, version, source, text, history) {
  if (
    model.isDisposed() ||
    ed.getModel() !== model ||
    version !== model.getVersionId() ||
    source?.toString() !== model.getValue()
  )
    return false;
  if (model.getValue() === text) return true;
  history?.stopCapturing();
  ed.pushUndoStop();
  const applied = ed.executeEdits("format", [{ range: model.getFullModelRange(), text }]);
  ed.pushUndoStop();
  history?.stopCapturing();
  return applied;
}

function archive(previous = [], entry) {
  const weight = JSON.stringify(entry.files).length;
  if (weight > 8_000_000) throw Error("Snapshot > 8M");
  if (entry.auto && JSON.stringify(previous[0]?.files) === JSON.stringify(entry.files))
    return previous;
  let total = weight;
  return [
    entry,
    ...previous
      .slice(0, 24)
      .filter((item) => (total += JSON.stringify(item.files).length) <= 12_000_000),
  ];
}
function delta(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((path) => before[path] !== after[path])
    .map((path) => ({ path, original: before[path], text: after[path] }));
}

export async function pretty(path, text, range) {
  const ext = path.split(".").pop().toLowerCase();
  const parser = {
    js: "babel",
    jsx: "babel",
    ts: "typescript",
    tsx: "typescript",
    html: "html",
    css: "css",
    scss: "scss",
    json: "json",
    md: "markdown",
    vue: "vue",
  }[ext];
  if (!parser) throw Error("Unsupported format");
  const { format } = await import("prettier/standalone");
  const plugins = await Promise.all([
    import("prettier/plugins/babel"),
    import("prettier/plugins/estree"),
    import("prettier/plugins/html"),
    import("prettier/plugins/postcss"),
    import("prettier/plugins/typescript"),
    import("prettier/plugins/markdown"),
  ]);
  return format(text, { parser, plugins, filepath: path, endOfLine: "auto", ...range });
}
