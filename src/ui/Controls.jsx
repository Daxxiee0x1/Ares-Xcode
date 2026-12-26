import LanguageLogo, { languageFor } from "../editor/Languages";
import { useEffect, useLayoutEffect, useRef, useState, createContext, useContext } from "react";
import {
  ChevronRight,
  Folder,
  FolderOpen,
  Image,
  X,
  FilePlus2,
  FolderPlus,
  PanelLeftClose,
  Ellipsis,
  Download,
  GitBranch,
  Search,
  ArrowUpRight,
  Blocks,
  RefreshCw,
  Upload,
} from "lucide-react";
import { parseExtension } from "../editor/extensions";
import { image, textFiles } from "../projects/files";

export function AresMark() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="currentColor" d="M1 28 13 4h6L7.5 28zm11 0 3-6h6L17 14l3.5-7L31 28z" />
    </svg>
  );
}

export function Icon({ icon: I, title, onClick, active, className = "", ...props }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`icon ${active ? "active" : ""} ${className}`}
      {...props}
    >
      <I />
    </button>
  );
}
export function useModalRef() {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector("[data-dialog-focus]")?.focus();
    return () => dialog.close();
  }, []);
  return ref;
}

export function Modal({ title, close, children, locked = false }) {
  const ref = useModalRef();
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) close();
      }}
      aria-label={title}
      onClick={(e) => {
        if (!locked && e.target === ref.current) close();
      }}
    >
      <div className="dialog-body">
        <header className="flex items-center justify-between">
          <h2>{title}</h2>
          <Icon icon={X} title="Esc" onClick={close} disabled={locked} />
        </header>
        {children}
      </div>
    </dialog>
  );
}
export const basename = (p) => p?.split("/").pop();
export const ext = (p) => p?.split(".").pop().toLowerCase();
export const FileThemes = createContext([]);
export function FileIcon({ path }) {
  const icons = useContext(FileThemes);
  const png = icons.find((pack) => !pack.disabled && Object.hasOwn(pack.fileIcons || {}, ext(path)))
    ?.fileIcons[ext(path)];
  if (typeof png === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(png))
    return <img src={png} width="16" height="16" className="file-icon" alt="" />;
  if (image(path)) return <Image className="file-icon" color="#be8efe" />;
  if (ext(path) === "gitignore") return <GitBranch className="file-icon" color="#ed785b" />;
  return <LanguageLogo className="file-icon" name={languageFor(path).name} />;
}
function Tree({ nodes, level = 0, root = "", active, open, action, t }) {
  const [hidden, hide] = useState({});
  const groups = new Map();
  for (const path of nodes) {
    const name = path.slice(root.length).split("/")[0];
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(path);
  }
  const ordered = [...groups]
    .filter(([name]) => name !== ".keep")
    .sort(
      ([a, x], [b, y]) =>
        Number(y[0] !== root + b) - Number(x[0] !== root + a) || a.localeCompare(b),
    );
  return ordered.map(([name, paths]) => {
    const p = root + name,
      folder = paths[0] !== p,
      closed = hidden[p] ?? false;
    const click = () => (folder ? hide({ ...hidden, [p]: !closed }) : open(p));
    const more = () => action("manage", p + (folder ? "/" : ""));
    return (
      <div key={p}>
        <div
          className={"tree-row " + (active === p ? "selected" : "")}
          style={{ paddingLeft: 12 + level * 15 }}
          onContextMenu={(e) => {
            e.preventDefault();
            more();
          }}
        >
          <button
            onClick={click}
            className="tree-name"
            title={p}
            aria-expanded={folder ? !closed : undefined}
          >
            {folder ? (
              <>
                <ChevronRight className={closed ? "" : "rotate-90"} />
                {closed ? <Folder /> : <FolderOpen />}
              </>
            ) : (
              <>
                <span className="w-3 shrink-0" />
                <FileIcon path={p} />
              </>
            )}
            <span className="truncate">{name}</span>
          </button>
          <Icon
            icon={Ellipsis}
            className="more"
            title={t("Kelola ", "Manage ") + name}
            onClick={more}
          />
        </div>
        {folder && !closed && (
          <Tree {...{ nodes: paths, root: p + "/", level: level + 1, active, open, action, t }} />
        )}
      </div>
    );
  });
}
export function Explorer({ files, project, active, open, action, t, collapse, editor }) {
  const [fold, foldSet] = useState(false),
    [outline, showOutline] = useState(false);
  const lines =
    files[active]
      ?.split("\n")
      .map((s, i) => ({ s: s.trim(), i }))
      .filter(({ s }) => /^(<\w|function |const |class |\.[\w-]+ *\{)/.test(s)) || [];
  return (
    <>
      <div className="paneltitle">
        <span>{t("Penjelajah", "Explorer")}</span>
        <Icon title={t("Tutup panel", "Hide sidebar")} icon={PanelLeftClose} onClick={collapse} />
      </div>
      <div className="flex items-center px-2 pb-1 pt-2">
        <button className="rootname" onClick={() => foldSet(!fold)}>
          <ChevronRight className={fold ? "" : "rotate-90"} />
          <span className="truncate">{project.name}</span>
        </button>
        <Icon
          icon={FilePlus2}
          title={t("Berkas baru", "New file")}
          onClick={() => action("file")}
        />
        <Icon
          icon={FolderPlus}
          title={t("Folder baru", "New folder")}
          onClick={() => action("folder")}
        />
      </div>
      <div className="grow overflow-auto">
        {!fold && <Tree {...{ nodes: Object.keys(files), active, open, action, t }} />}
      </div>
      <button className="fold" onClick={() => showOutline(!outline)}>
        <ChevronRight className={outline ? "rotate-90" : ""} />
        {t("Struktur", "Outline")}
      </button>
      {outline && (
        <div className="max-h-48 overflow-auto">
          {lines.length ? (
            lines.map(({ s, i }) => (
              <button
                key={i}
                className="listbutton"
                onClick={() => {
                  editor.current?.revealLineInCenter(i + 1);
                  editor.current?.setPosition({ lineNumber: i + 1, column: 1 });
                }}
              >
                <span className="truncate">{s}</span>
              </button>
            ))
          ) : (
            <p>{t("Tidak ada simbol", "No symbols")}</p>
          )}
        </div>
      )}
      <button className="fold" onClick={() => action("history")}>
        <ChevronRight />
        {t("Riwayat", "Timeline")}
      </button>
    </>
  );
}
export function SearchFiles({ t, files, open, quick = false }) {
  const [q, query] = useState("");
  const matches = [];
  for (const path of textFiles(files)) {
    if (matches.length >= 80) break;
    if (path.toLowerCase().includes(q.toLowerCase())) matches.push({ path });
    if (!quick && q)
      files[path].split("\n").forEach((line, i) => {
        const k = line.toLowerCase().indexOf(q.toLowerCase());
        if (k !== -1 && matches.length < 80)
          matches.push({ path, lineNumber: i + 1, column: k + 1, line });
      });
  }
  return (
    <div className="px-3 pb-3 overflow-auto">
      <label className="field">
        <span className="sr-only">{t("Cari", "Search")}</span>
        <input
          autoFocus
          value={q}
          onChange={(e) => query(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && matches.length) open(matches[0].path, matches[0]);
          }}
          placeholder={
            quick ? t("Nama berkas", "File name") : t("Cari di proyek", "Search project")
          }
        />
      </label>
      {matches.map((m, i) => (
        <button key={i} className="listbutton" onClick={() => open(m.path, m)}>
          <FileIcon path={m.path} />
          <span className="truncate">
            {m.path}
            {m.lineNumber && `:${m.lineNumber}`}
            <small className="block truncate">{m.line}</small>
          </span>
        </button>
      ))}
      {!matches.length && <p>{t("Tidak ada hasil", "No matches")}</p>}
    </div>
  );
}
export function Extensions({ prefs, change, t }) {
  const [q, query] = useState(""),
    [found, results] = useState([]),
    [installed, showInstalled] = useState(false),
    [category, choose] = useState("Themes"),
    [attempt, retry] = useState(0),
    [state, status] = useState("loading");
  const search = q.trim();
  useEffect(() => {
    if (installed) return;
    status("loading");
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const params = new URLSearchParams(
            search
              ? { size: "24", query: search }
              : {
                  size: "24",
                  category,
                  ...(category === "Snippets" && { query: "snippets" }),
                  sortBy: "downloadCount",
                  sortOrder: "desc",
                },
          );
          const r = await fetch("https://open-vsx.org/api/-/search?" + params, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
            credentials: "omit",
            cache: "no-store",
            referrerPolicy: "no-referrer",
          });
          if (!r.ok) throw Error();
          const entries = (await r.json()).extensions;
          if (controller.signal.aborted) return;
          if (!Array.isArray(entries)) throw Error();
          const matches = entries.filter((x) =>
            [x?.name, x?.namespace].every(
              (value) => typeof value === "string" && /^[\w-]{1,128}$/.test(value),
            ),
          );
          // Registry "Themes" also includes executable tools and SVG icon packs.
          results(
            search
              ? matches
              : matches.filter((x) =>
                  category === "Themes"
                    ? /theme|catppuccin|ayu|gruvbox/i.test(x.name) && !/icon/i.test(x.name)
                    : /snippet/i.test(x.name),
                ),
          );
          status("ready");
        } catch {
          if (!controller.signal.aborted) status("error");
        }
      },
      search ? 350 : 0,
    );
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [search, category, installed, attempt]);
  const [notice, notify] = useState("");
  const [busy, loading] = useState(false);
  const packs = prefs.extensions || [];
  async function download(x) {
    loading(`${x.namespace}.${x.name}`);
    notify("");
    try {
      const options = {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(30000),
      };
      const url = new URL(x.files?.download);
      if (url.origin !== "https://open-vsx.org" || !url.pathname.startsWith("/api/")) throw Error();
      const file = await fetch(url, options);
      if (!file.ok || Number(file.headers.get("content-length")) > 8000000) throw Error();
      await install(await file.blob(), `${x.namespace}.${x.name}`);
    } catch {
      notify(t("Unduhan gagal. Gunakan impor VSIX.", "Download failed. Import a VSIX instead."));
    } finally {
      loading(false);
    }
  }
  async function install(file, expectedId) {
    try {
      if (!file) return;
      if (file.size > 8000000) throw Error("Max. 8 MB");
      const pack = parseExtension(new Uint8Array(await file.arrayBuffer()));
      if (expectedId && pack.id.toLowerCase() !== expectedId.toLowerCase()) throw Error();
      const extensions = [pack, ...packs.filter((old) => old.id !== pack.id)];
      if (JSON.stringify(extensions).length > 1500000) throw Error();
      change({
        extensions,
        ...(pack.theme
          ? { theme: pack.theme, night: false, light: pack.theme.base === "vs", editorColor: null }
          : {}),
      });
      notify(t(`${pack.name} berhasil dipasang.`, `${pack.name} installed.`));
    } catch {
      notify(
        t(
          "Pilih VSIX dengan tema, ikon PNG, snippet atau kata kunci yang didukung, maks. 8 MB.",
          "Choose a supported theme, PNG icon, snippet or keyword VSIX, up to 8 MB.",
        ),
      );
    }
  }
  const items = [
    ["minimap", "Code Map", t("Peta mini editor", "Editor minimap")],
    ["wrap", "Word Wrap", t("Bungkus baris panjang", "Wrap long lines")],
  ];
  return (
    <div className="marketplace column grow">
      <div className="market-tabs">
        <button
          aria-pressed={!installed}
          onClick={() => {
            showInstalled(false);
            notify("");
          }}
        >
          Marketplace
        </button>
        <button
          aria-pressed={installed}
          onClick={() => {
            showInstalled(true);
            notify("");
          }}
        >
          {t("Terpasang", "Installed")} ({packs.length})
        </button>
      </div>
      {!installed && (
        <label className="market-search">
          <Search />
          <input
            type="search"
            aria-label="Open VSX"
            placeholder={t("Cari di Open VSX", "Search Open VSX")}
            value={q}
            onChange={(e) => {
              query(e.target.value);
              notify("");
            }}
          />
        </label>
      )}
      {notice && (
        <p role="status" className="market-notice">
          {notice}
        </p>
      )}
      <div className="overflow-auto grow px-3" key={installed ? "installed" : search || category}>
        {installed ? (
          <>
            <label className="btn market-import">
              <Upload /> {t("Impor file VSIX", "Import VSIX file")}
              <input
                className="sr-only"
                type="file"
                accept=".vsix"
                disabled={!!busy}
                onChange={(e) => {
                  install(e.target.files[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <p>
              {t("Ekstensi tersimpan di browser ini.", "Extensions are stored in this browser.")}
            </p>
            <h4>{t("Fitur bawaan", "Built-in features")}</h4>
            {items.map(([key, name, info]) => (
              <section className="item" key={key}>
                <strong>{name}</strong>
                <p>{info}</p>
                <button className="btn" onClick={() => change({ [key]: !prefs[key] })}>
                  {prefs[key] ? t("Nonaktifkan", "Disable") : t("Aktifkan", "Enable")}
                </button>
              </section>
            ))}
            {!!packs.length && <h4>{t("Ekstensi terpasang", "Installed extensions")}</h4>}
            <fieldset disabled={!!busy}>
              {packs.map((pack) => (
                <section key={pack.id} className="item">
                  <b>{pack.name}</b>
                  {pack.description && <p>{pack.description}</p>}
                  {pack.engine && <small>VS Code {pack.engine}</small>}
                  {(pack.inactiveCode || pack.grammars > 0 || pack.icons > 0) && (
                    <p>
                      {t(
                        "Kode ekstensi dinonaktifkan. Hanya kata kunci literal untuk teks biasa.",
                        "Extension code disabled. Only literal keywords for plain text.",
                      )}
                    </p>
                  )}
                  <p>
                    {pack.version} · {pack.snippets.length} snippets ·{" "}
                    {Object.keys(pack.fileIcons || {}).length} PNG
                    {pack.grammars > 0 &&
                      ` · ${t("Tata bahasa terbatas", "Limited grammars")}: ${pack.keywords?.length || 0}/${pack.grammars}`}
                  </p>
                  <div className="panel-actions">
                    {pack.theme && (
                      <button
                        className="btn"
                        onClick={() =>
                          change({
                            theme: pack.theme,
                            light: pack.theme.base === "vs",
                            editorColor: null,
                          })
                        }
                      >
                        {t("Pakai", "Use")}
                      </button>
                    )}
                    {(!!pack.snippets.length ||
                      !!pack.keywords?.length ||
                      !!Object.keys(pack.fileIcons || {}).length) && (
                      <button
                        className="btn"
                        onClick={() =>
                          change({
                            extensions: packs.map((x) =>
                              x.id === pack.id ? { ...x, disabled: !x.disabled } : x,
                            ),
                          })
                        }
                      >
                        {pack.disabled ? t("Aktifkan", "Enable") : t("Matikan", "Disable")}
                      </button>
                    )}
                    <button
                      className="btn"
                      onClick={() =>
                        change({
                          extensions: packs.filter((x) => x.id !== pack.id),
                          ...(prefs.theme?.name === pack.theme?.name ? { theme: null } : {}),
                        })
                      }
                    >
                      {t("Hapus", "Uninstall")}
                    </button>
                  </div>
                </section>
              ))}
            </fieldset>
          </>
        ) : (
          <>
            <div className="market-filter">
              <strong>Open VSX</strong>
              {!search && (
                <select
                  aria-label={t("Kategori populer", "Popular category")}
                  value={category}
                  onChange={(e) => {
                    choose(e.target.value);
                    notify("");
                  }}
                >
                  <option value="Themes">{t("Tema populer", "Popular themes")}</option>
                  <option value="Snippets">Snippets</option>
                </select>
              )}
            </div>
            <p>
              {t(
                "Hanya tema, ikon PNG, snippet, dan kata kunci literal. Kode ekstensi tidak dijalankan.",
                "Themes, PNG icons, snippets and literal keywords only. Extension code is not executed.",
              )}
            </p>
            {state === "loading" && (
              <p className="market-state" role="status">
                {t("Memuat ekstensi…", "Loading extensions…")}
              </p>
            )}
            {state === "error" && (
              <div className="market-state" role="alert">
                <p>{t("Tidak dapat terhubung ke Open VSX.", "Could not connect to Open VSX.")}</p>
                <button className="btn" onClick={() => retry((n) => n + 1)}>
                  <RefreshCw />
                  {t("Coba lagi", "Retry")}
                </button>
              </div>
            )}
            {state === "ready" && !found.length && (
              <p className="market-state">
                {t("Ekstensi tidak ditemukan.", "No extensions found.")}
              </p>
            )}
            {state === "ready" &&
              found.map((x) => {
                const id = `${x.namespace}.${x.name}`;
                const pack = packs.find((p) => p.id.toLowerCase() === id.toLowerCase());
                const current = !!pack && pack.version === x.version;
                const name =
                  typeof x.displayName === "string" ? x.displayName.slice(0, 80) : x.name;
                return (
                  <section className="item market-entry" key={id}>
                    <div className="market-icon">
                      <Blocks />
                      {typeof x.files?.icon === "string" &&
                        x.files.icon.startsWith("https://open-vsx.org/api/") && (
                          <img
                            src={x.files.icon}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={(event) => {
                              event.currentTarget.hidden = true;
                            }}
                          />
                        )}
                    </div>
                    <div className="min-w-0">
                      <a
                        className="market-title"
                        target="_blank"
                        rel="noreferrer"
                        href={`https://open-vsx.org/extension/${encodeURIComponent(x.namespace)}/${encodeURIComponent(x.name)}`}
                      >
                        <strong>{name}</strong>
                        <ArrowUpRight />
                      </a>
                      <small>
                        {x.namespace} · {String(x.version ?? "").slice(0, 40)}
                      </small>
                    </div>
                    <p>{String(x.description ?? "").slice(0, 240)}</p>
                    <div className="market-meta">
                      <small>
                        {Number.isFinite(x.downloadCount) && (
                          <>
                            <Download />
                            {Intl.NumberFormat(undefined, { notation: "compact" }).format(
                              x.downloadCount,
                            )}
                          </>
                        )}
                      </small>
                      <button
                        className={current ? "btn" : "btn primary"}
                        disabled={!!busy || current || !x.files?.download}
                        onClick={() => download(x)}
                      >
                        {busy === id
                          ? t("Memasang…", "Installing…")
                          : current
                            ? t("Terpasang", "Installed")
                            : pack
                              ? t("Perbarui", "Update")
                              : t("Pasang", "Install")}
                      </button>
                    </div>
                  </section>
                );
              })}
          </>
        )}
      </div>
    </div>
  );
}
