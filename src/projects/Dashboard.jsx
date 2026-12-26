import { useEffect, useRef, useState } from "react";
import {
  CircleX,
  Plus,
  ChevronDown,
  Search,
  Timer,
  Palette,
  Settings,
  Star,
  LayoutGrid,
  List,
  ArrowUpDown,
  Ellipsis,
  Upload,
  Folder,
  Cloud,
  FolderOpen,
  Archive,
  Trash2,
  Pencil,
  NotebookPen,
  Copy,
  RotateCcw,
  ChevronRight,
  ArrowRight,
  WifiOff,
  Download,
  Sparkles,
} from "lucide-react";
import { AresMark, Modal, Icon } from "../ui/Controls";
import LanguageLogo, { featured } from "../editor/Languages";
import NewProject from "./NewProject";
import { api, preference, store, localFiles, savePreferences } from "./workspace";
import { readFiles, download } from "./files";
import { GitImport } from "../git/SourceControl";
import Appearance, { Playback } from "../ui/Appearance";
import Scenery from "../ui/Scenery";
import Login, { Account, Avatar } from "./Login";
import { FocusControls } from "../ui/Focus";
import { safeMode } from "../startup";
import { Invitations, roles } from "./ProjectAccess";

function LocalHealth({ t }) {
  const [low, warn] = useState(false);
  const [update, offer] = useState(null);
  const [blocked, block] = useState(false);
  const activating = useRef(false);
  useEffect(() => {
    let active = true;
    const check = () =>
      navigator.storage
        ?.estimate?.()
        .then(({ usage, quota }) => {
          if (active) warn(quota > 0 && usage / quota >= 0.85);
        })
        .catch(() => {});
    check();
    window.addEventListener("focus", check);
    let registration;
    const result = (event) => {
      if (event.data === "ares:other-tabs" && activating.current) {
        activating.current = false;
        block(true);
      }
    };
    const reload = () => {
      if (activating.current) location.reload();
    };
    navigator.serviceWorker?.addEventListener("message", result);
    navigator.serviceWorker?.addEventListener("controllerchange", reload);
    function changed() {
      if (active && registration?.waiting && navigator.serviceWorker.controller)
        offer(registration.waiting);
    }
    function installing() {
      registration.installing?.addEventListener("statechange", changed);
    }
    if (import.meta.env.PROD && navigator.serviceWorker)
      navigator.serviceWorker.ready.then((reg) => {
        if (!active) return;
        registration = reg;
        changed();
        installing();
        reg.addEventListener("updatefound", installing);
      });
    return () => {
      active = false;
      window.removeEventListener("focus", check);
      registration?.removeEventListener("updatefound", installing);
      navigator.serviceWorker?.removeEventListener("message", result);
      navigator.serviceWorker?.removeEventListener("controllerchange", reload);
    };
  }, []);
  return (
    <>
      {low && (
        <p role="alert">
          {t(
            "Penyimpanan browser hampir penuh. Ekspor ZIP sebelum melanjutkan.",
            "Browser storage is almost full. Export a ZIP before continuing.",
          )}
        </p>
      )}
      {update && (
        <div className="flex flex-wrap gap-3 items-center" role="status">
          {t(
            "Versi baru tersedia. Simpan pekerjaan dan tutup tab Ares lain dulu.",
            "Update available. Save your work and close other Ares tabs first.",
          )}
          <button
            className="btn"
            onClick={() => {
              block(false);
              activating.current = true;
              update.postMessage("ares:activate");
            }}
          >
            {t("Perbarui dan muat ulang", "Update and reload")}
          </button>
          <button className="btn" onClick={() => offer(null)}>
            {t("Nanti", "Later")}
          </button>
          {blocked && (
            <p role="alert">
              {t(
                "Tab Ares lain masih terbuka. Tutup sebelum mencoba lagi.",
                "Another Ares tab is open. Close it before retrying.",
              )}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function Badge({ type }) {
  if (type === "GitHub") return <img src="/icons/github.svg" alt="" />;
  return type && type !== "ZIP" ? <LanguageLogo name={type} /> : <Folder />;
}
function Cover({ project: p }) {
  return (
    <div
      className={
        "project-cover " +
        (["orbit", "focus", "palette"].includes(p.id) ? "cover-" + p.id : "project-symbol")
      }
      aria-hidden="true"
    >
      {p.id === "orbit" ? (
        <div>
          <span>Orbit</span>
          <strong>Beyond Earth</strong>
          <small>Discover the wonders of the universe.</small>
        </div>
      ) : p.id === "focus" ? (
        <div>
          <small>FOCUS</small>
          <strong>25:00</strong>
        </div>
      ) : p.id === "palette" ? (
        <div>
          {["#ebacbe", "#ed8a6c", "#ffce7c", "#98d6be", "#89aee3"].map((c) => (
            <i key={c} style={{ background: c }} />
          ))}
        </div>
      ) : p.owner ? (
        <Cloud />
      ) : (
        <Badge type={p.type} />
      )}
    </div>
  );
}
export default function Dashboard({
  damaged,
  runtimes,
  projects,
  update,
  remote,
  sync,
  user,
  login,
  prefs,
  change,
  t,
  timer,
  wallpaper,
  create,
  switchTo,
}) {
  const [query, search] = useState(""),
    [section, filter] = useState("recent"),
    [modal, show] = useState(() =>
      new URLSearchParams(location.search).has("github") && !safeMode ? "github" : "",
    ),
    [target, select] = useState(null),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [type, choose] = useState(null);
  const [online, connected] = useState(navigator.onLine),
    [install, offer] = useState(null);
  const field = useRef();
  const [inactive, setInactive] = useState([]);
  const [loading, load] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, retry] = useState(0);
  const [confirmation, confirmName] = useState("");
  const [savingStar, setSavingStar] = useState(null);
  const [starError, setStarError] = useState(false);
  const copyId = useRef();
  const [cancelled] = useState(
    () => new URLSearchParams(location.search).get("github") === "cancelled",
  );
  useEffect(() => {
    if (new URLSearchParams(location.search).has("github"))
      history.replaceState(history.state, "", location.pathname);
  }, []);
  useEffect(() => {
    setInactive([]);
    setUnavailable(false);
    if (!user || !["archived", "trash"].includes(section)) {
      load(false);
      return;
    }
    const controller = new AbortController();
    load(true);
    api(
      "projects?state=" + (section === "trash" ? "trashed" : "archived"),
      null,
      AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    )
      .then((rows) => {
        if (!controller.signal.aborted)
          setInactive(rows.map((p) => ({ ...p, trashed: p.state === "trashed" })));
      })
      .catch(() => {
        if (!controller.signal.aborted) setUnavailable(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) load(false);
      });
    return () => controller.abort();
  }, [section, user, attempt]);
  useEffect(() => {
    const key = (e) => {
      if (!modal && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        field.current.focus();
      }
    };
    const network = () => connected(navigator.onLine);
    const prompt = (e) => {
      e.preventDefault();
      offer(e);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    window.addEventListener("beforeinstallprompt", prompt);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
      window.removeEventListener("beforeinstallprompt", prompt);
    };
  }, [modal]);
  const tabs = {
    recent: t("Terbaru", "Recent"),
    favorites: t("Favorit", "Favorites"),
    shared: t("Dibagikan", "Shared with me"),
    ...(user && { archived: t("Arsip cloud", "Cloud archive") }),
    trash: t("Sampah", "Trash"),
  };
  const titles = {
    new: t("Proyek baru", "New project"),
    import: t("Impor proyek", "Import project"),
    github: t("Impor dari GitHub", "Import from GitHub"),
    settings: t("Pengaturan", "Settings"),
    appearance: "Ares Atmosphere",
    timer: t("Waktu fokus", "Focus timer"),
    account: user ? t("Akun", "Account") : t("Masuk", "Sign in"),
    manage: target?.name,
    rename: t("Ganti nama", "Rename"),
    description: t("Deskripsi pribadi", "Private description"),
    duplicate: t("Duplikat proyek", "Duplicate project"),
    archive: t("Arsipkan proyek", "Archive project"),
    trash: t("Pindahkan ke sampah", "Move to trash"),
    delete: t("Hapus permanen", "Delete permanently"),
    sort: t("Urutkan", "Sort by"),
  };
  function dialog(id, p = target) {
    if (id === "duplicate") copyId.current = crypto.randomUUID();
    confirmName("");
    select(p);
    show(id);
    fail("");
  }
  const favorite = (p) => (p.owner ? p.favorite : prefs.favorites?.includes(p.id));
  async function toggleFavorite(p) {
    if (!p.owner) {
      change({
        favorites: favorite(p)
          ? prefs.favorites.filter((id) => id !== p.id)
          : [...(prefs.favorites || []), p.id],
      });
      return;
    }
    setStarError(false);
    setSavingStar(p.id);
    try {
      await savePreferences(p, { favorite: !favorite(p) }, sync);
    } catch {
      setStarError(true);
    } finally {
      setSavingStar(null);
    }
  }
  const term = query.trim().toLowerCase();
  const list = [...projects, ...remote, ...inactive]
    .filter((p) => {
      if (
        term &&
        ![p.name, p.description].some(
          (value) => typeof value === "string" && value.toLowerCase().includes(term),
        )
      )
        return false;
      if (section === "archived") return p.state === "archived";
      if (p.state === "archived") return false;
      if (section === "trash") return p.trashed;
      if (p.trashed) return false;
      if (section === "shared") return p.owner && p.owner !== user?.id;
      return section !== "favorites" || favorite(p);
    })
    .map((p) => ({
      ...p,
      opened: p.owner ? Date.parse(p.openedAt) || 0 : preference("opened:" + p.id, 0),
    }))
    .sort((a, b) => (prefs.sort === "name" ? a.name.localeCompare(b.name) : b.opened - a.opened));
  function start(kind) {
    choose(kind);
    dialog("new");
  }
  async function perform(fn) {
    wait(true);
    fail("");
    try {
      await fn();
      show("");
    } catch (e) {
      fail(
        e.status === 507
          ? t(
              "Kuota cloud tidak cukup untuk duplikat ini.",
              "Not enough cloud storage for this duplicate.",
            )
          : e.message || t("Gagal menyimpan", "Could not save"),
      );
    } finally {
      wait(false);
    }
  }
  function edit(patch) {
    update(projects.map((p) => (p.id === target.id ? { ...p, ...patch } : p)));
    show("");
  }
  async function lifecycle(action, extra = {}) {
    const result = await api(
      `projects/${target.id}/lifecycle`,
      { action, generation: target.generation, ...extra },
      AbortSignal.timeout(30000),
    );
    if (action !== "duplicate") setInactive((old) => old.filter((p) => p.id !== target.id));
    sync((old) => {
      const rest = old.filter((p) => p.id !== result.id);
      if (action === "restore") return [{ ...target, ...result, trashed: false }, ...rest];
      return action === "duplicate" ? [result, ...rest] : rest;
    });
    if (action === "restore" || action === "duplicate") {
      search("");
      filter("recent");
    }
  }
  function submit(e) {
    e.preventDefault();
    const name = e.target.elements.projectName.value.trim();
    if (!name) return fail(t("Nama wajib diisi", "Enter a name"));
    perform(async () => {
      if (modal === "rename") {
        if (target.owner) {
          const renamed = await api(`projects/${target.id}/rename`, {
            name,
            generation: target.generation,
          });
          sync((old) => old.map((p) => (p.id === target.id ? { ...p, ...renamed } : p)));
        } else edit({ name });
      } else if (modal === "duplicate") {
        if (target.owner) await lifecycle("duplicate", { name, copyId: copyId.current });
        else await create(name, await localFiles(target), null, target.type);
      }
    });
  }
  function tile(kind) {
    return (
      <button className="language-shortcut" key={kind} onClick={() => start(kind)}>
        <Badge type={kind} />
        {kind}
        <ChevronRight />
      </button>
    );
  }
  const name = user?.name || user?.email || t("Tamu", "Guest");
  return (
    <div className="dashboard">
      <header className="home-header">
        <div className="home-wrap">
          <div className="brand">
            <AresMark />
            <strong>Ares Xcode</strong>
          </div>
          <div className="finder" role="search">
            <Search />
            <input
              type="search"
              placeholder={t("Cari proyek…", "Search projects…")}
              aria-label={t("Cari proyek", "Search projects")}
              ref={field}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {query ? (
              <Icon
                icon={CircleX}
                title={t("Hapus pencarian", "Clear search")}
                onClick={() => {
                  search("");
                  field.current.focus();
                }}
              />
            ) : (
              <kbd>Ctrl K</kbd>
            )}
          </div>
          <div className="home-tools">
            {!online && (
              <span className="inline-flex items-center gap-1">
                <WifiOff /> Offline
              </span>
            )}
            <button className="focus-badge" title={titles.timer} onClick={() => dialog("timer")}>
              <Timer />
              <span>{timer.active || timer.done ? timer.label : t("Fokus", "Focus")}</span>
            </button>
            <Icon icon={Palette} title={titles.appearance} onClick={() => dialog("appearance")} />
            <Icon icon={Settings} title={titles.settings} onClick={() => dialog("settings")} />
            <Invitations {...{ user, t, sync }} />
            <button
              className="account"
              onClick={() => dialog("account")}
              aria-label={titles.account}
            >
              <Avatar user={user} fallback={name} />
              <span>{name}</span>
              <ChevronDown />
            </button>
          </div>
        </div>
      </header>
      <main className="home-wrap home-main">
        <LocalHealth t={t} />
        {damaged && (
          <p role="alert">
            {t(
              "Daftar proyek tidak terbaca sepenuhnya. Perubahan daftar hanya berlaku di tab ini. Ekspor pekerjaan baru sebelum keluar.",
              "The project list could not be fully read. List changes are temporary. Export new work before leaving.",
            )}
          </p>
        )}
        {safeMode && (
          <p className="flex items-center flex-wrap justify-between gap-3" role="status">
            {t(
              "Mode aman · Pengaturan sementara, tanpa koneksi cloud.",
              "Safe mode · Temporary preferences, cloud disconnected.",
            )}
            <a className="btn" href="/dashboard">
              {t("Keluar mode aman", "Exit safe mode")}
            </a>
          </p>
        )}
        <section className="sky-banner" data-wall={wallpaper.id}>
          <Scenery wallpaper={wallpaper} />
          <div>
            <h1>{t("Ruang kerja saya", "My workspace")}</h1>
            <div className="hero-actions">
              <button className="btn primary" onClick={() => start(null)}>
                <Plus />
                {titles.new}
              </button>
              <button className="btn" onClick={() => dialog("import")}>
                <Upload />
                {t("Impor", "Import")}
                <ChevronDown />
              </button>
            </div>
          </div>
          <div className="cover-controls">
            <Playback {...{ wallpaper, change, t }} compact />
            <button
              className="change-cover"
              title={titles.appearance}
              aria-label={titles.appearance}
              onClick={() => dialog("appearance")}
            >
              <Sparkles aria-hidden="true" />
              {titles.appearance}
            </button>
          </div>
        </section>
        <section>
          <div className="home-heading">
            <h2>{t("Pilih bahasa", "Choose a language")}</h2>
            <button onClick={() => start(null)}>
              {t("Semua bahasa", "All languages")}
              <ArrowRight />
            </button>
          </div>
          <div className="language-shortcuts">{featured.map(tile)}</div>
        </section>
        <section>
          <div className="project-toolbar home-heading">
            <h2>
              {t("Proyek", "Projects")}{" "}
              {!loading && !unavailable && (
                <span className="project-count" role="status">
                  {list.length}
                </span>
              )}
            </h2>
            <div className="view-controls">
              <button
                className="sort-control"
                onClick={() => dialog("sort")}
                aria-label={titles.sort}
              >
                <ArrowUpDown />
                <span>
                  {prefs.sort === "name" ? t("Nama", "Name") : t("Terakhir dibuka", "Last opened")}
                </span>
              </button>
              <Icon
                icon={LayoutGrid}
                title={t("Kisi", "Grid")}
                aria-pressed={!prefs.list}
                active={!prefs.list}
                onClick={() => change({ list: false })}
              />
              <Icon
                icon={List}
                title={t("Daftar", "List")}
                aria-pressed={!!prefs.list}
                active={prefs.list}
                onClick={() => change({ list: true })}
              />
            </div>
          </div>
          <div
            className="filter-tabs"
            role="group"
            aria-label={t("Filter proyek", "Project filters")}
          >
            {Object.entries(tabs).map(([key, label]) => (
              <button key={key} aria-pressed={section === key} onClick={() => filter(key)}>
                {label}
              </button>
            ))}
          </div>
          {starError && (
            <p role="alert">
              {t("Favorit belum tersimpan. Coba lagi.", "Favorite not saved. Try again.")}
            </p>
          )}
          <div
            key={section + !!prefs.list}
            className={"project-grid " + (prefs.list ? "rows" : "")}
          >
            {list.map((p) => (
              <article key={p.id}>
                <button
                  className="launch"
                  onClick={() =>
                    p.trashed || p.state === "archived" ? dialog("manage", p) : switchTo(p)
                  }
                >
                  <Cover project={p} />
                  <div className="project-meta">
                    <strong>{p.name}</strong>
                    {p.owner && p.description && (
                      <small className="block truncate" title={p.description}>
                        {p.description}
                      </small>
                    )}
                    <div>
                      {!p.owner && ["orbit", "focus", "palette"].includes(p.id) && (
                        <Badge type={p.type || "HTML"} />
                      )}
                      <span>
                        {p.owner
                          ? (p.owner !== user?.id && roles(t)[p.role]) || "Cloud"
                          : p.type || "HTML"}
                      </span>
                      <i />
                      <time>
                        {p.opened
                          ? new Date(p.opened).toLocaleDateString(prefs.lang, {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })
                          : p.owner
                            ? t("Belum dibuka", "Not opened")
                            : t("Lokal", "Local")}
                      </time>
                    </div>
                  </div>
                </button>
                <div className="card-actions">
                  {!p.trashed && p.state !== "archived" && (
                    <button
                      className="icon"
                      aria-label={tabs.favorites + " · " + p.name}
                      aria-pressed={!!favorite(p)}
                      disabled={!!p.owner && !!savingStar}
                      aria-busy={savingStar === p.id}
                      onClick={() => toggleFavorite(p)}
                    >
                      <Star fill={favorite(p) ? "currentColor" : "none"} />
                    </button>
                  )}
                  <Icon
                    icon={Ellipsis}
                    title={t("Opsi", "Options") + " · " + p.name}
                    onClick={() => dialog("manage", p)}
                  />
                </div>
              </article>
            ))}
          </div>
          {loading && <p role="status">{t("Memuat proyek cloud…", "Loading cloud projects…")}</p>}
          {unavailable && (
            <div role="alert">
              {t(
                "Cloud tidak tersedia atau dijeda. Proyek lokal tetap bisa dibuka.",
                "Cloud unavailable or paused. Local projects still work.",
              )}
              <button className="btn" onClick={() => retry((n) => n + 1)}>
                {t("Coba lagi", "Retry")}
              </button>
            </div>
          )}
          {!list.length && !loading && !unavailable && (
            <div className="empty-projects">
              <FolderOpen />
              <p>
                {term
                  ? t("Tidak ada proyek yang cocok.", "No matching projects.")
                  : {
                      favorites: t(
                        "Beri bintang pada proyek untuk menambahkannya di sini.",
                        "Star a project to find it here.",
                      ),
                      shared: t("Belum ada proyek yang dibagikan.", "No shared projects yet."),
                      archived: t("Arsip cloud kosong.", "Cloud archive is empty."),
                      trash: t("Sampah kosong.", "Trash is empty."),
                      recent: t("Belum ada proyek.", "No projects yet."),
                    }[section]}
              </p>
              {section === "shared" && !user && (
                <button className="btn" onClick={() => dialog("account")}>
                  {titles.account}
                </button>
              )}
            </div>
          )}
        </section>
      </main>
      {modal && (
        <Modal key={modal} title={titles[modal]} locked={busy} close={() => !busy && show("")}>
          {modal === "account" &&
            (user ? <Account {...{ user, login, t }} /> : <Login t={t} done={() => show("")} />)}
          {modal === "settings" && (
            <div className="stack">
              <label>
                {t("Bahasa", "Language")}
                <select value={prefs.lang} onChange={(e) => change({ lang: e.target.value })}>
                  <option value="en">English</option>
                  <option value="id">Bahasa Indonesia</option>
                </select>
              </label>
              <label className="checkrow">
                <input
                  type="checkbox"
                  checked={!!prefs.resume}
                  onChange={(e) => change({ resume: e.target.checked })}
                />
                {t(
                  "Langsung buka proyek lokal terakhir saat memulai",
                  "Open last local project on startup",
                )}
              </label>
              <button className="btn" onClick={() => dialog("appearance")}>
                <Palette />
                {titles.appearance}
              </button>
              {install && (
                <button
                  className="btn"
                  onClick={() => {
                    install.prompt();
                    offer(null);
                  }}
                >
                  <Download />
                  {t("Pasang aplikasi", "Install app")}
                </button>
              )}
            </div>
          )}
          {modal === "timer" && <FocusControls {...{ timer, t }} />}
          {modal === "appearance" && <Appearance {...{ prefs, change, wallpaper, t }} />}
          {modal === "new" && <NewProject initial={type} {...{ t, create, runtimes }} />}
          {modal === "sort" && (
            <div className="stack">
              {["opened", "name"].map((k) => (
                <button
                  className="listbutton"
                  key={k}
                  onClick={() => {
                    change({ sort: k });
                    show("");
                  }}
                >
                  {k === "name" ? t("Nama", "Name") : t("Terakhir dibuka", "Last opened")}
                </button>
              ))}
            </div>
          )}
          {modal === "import" && (
            <div className="stack">
              <button className="btn" onClick={() => dialog("github")}>
                <Badge type="GitHub" />
                GitHub
              </button>
              <label className="btn upload-wallpaper">
                <Upload />
                {t("Berkas atau ZIP", "Files or ZIP")}
                <input
                  type="file"
                  multiple
                  disabled={busy}
                  onChange={(e) => {
                    const input = [...e.target.files];
                    if (input.length)
                      perform(async () => {
                        const files = await readFiles(input);
                        if (!Object.keys(files).length)
                          throw Error(t("Tidak ada berkas yang didukung", "No supported files"));
                        await create(
                          input[0].name.replace(/\.zip$/i, "").slice(0, 59) || "project",
                          files,
                          null,
                          "ZIP",
                        );
                      });
                  }}
                />
              </label>
            </div>
          )}
          {modal === "github" && <GitImport {...{ t, create, user, cancelled }} dashboard />}
          {modal === "description" && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const description = e.currentTarget.elements.description.value.trim();
                perform(() => savePreferences(target, { description }, sync));
              }}
            >
              <label>
                {t("Hanya terlihat oleh Anda", "Only visible to you")}
                <textarea
                  autoFocus
                  name="description"
                  rows={3}
                  maxLength={280}
                  defaultValue={target.description || ""}
                />
              </label>
              <button className="btn primary" disabled={busy}>
                {t("Simpan", "Save")}
              </button>
            </form>
          )}
          {["rename", "duplicate"].includes(modal) && (
            <form className="stack" onSubmit={submit}>
              <label>
                {t("Nama proyek", "Project name")}
                <input
                  autoFocus
                  required
                  maxLength={59}
                  name="projectName"
                  placeholder="my-project"
                  defaultValue={
                    modal === "rename" ? target.name : target.name.slice(0, 54) + "-copy"
                  }
                />
              </label>
              <button className="btn primary" disabled={busy}>
                {t("Simpan", "Save")}
              </button>
            </form>
          )}
          {["archive", "trash", "delete"].includes(modal) && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (modal === "delete" && confirmation !== target.name) return;
                perform(() => lifecycle(modal, { confirmName: confirmation }));
              }}
            >
              <strong className="break-all">{target.name}</strong>
              {modal === "delete" ? (
                <>
                  <p>
                    {t(
                      "Berkas, diskusi dan akses cloud akan dihapus. Tindakan ini tidak bisa dibatalkan.",
                      "Files, discussions and cloud access will be deleted. This cannot be undone.",
                    )}
                  </p>
                  <label>
                    {t("Ketik nama proyek untuk menghapus", "Type the project name to delete")}
                    <input
                      autoComplete="off"
                      required
                      value={confirmation}
                      onChange={(e) => confirmName(e.target.value)}
                    />
                  </label>
                </>
              ) : (
                <p>
                  {t(
                    "Semua sesi cloud akan ditutup. Edit offline tidak ikut disimpan. Setelah dipulihkan, editor sebelumnya dapat kembali mengakses proyek.",
                    "All cloud sessions will close. Offline edits are not included. Previous editors regain access after restore.",
                  )}
                </p>
              )}
              <button
                className={"btn " + (modal === "delete" ? "danger" : "primary")}
                disabled={busy || (modal === "delete" && confirmation !== target.name)}
              >
                {titles[modal]}
              </button>
            </form>
          )}
          {modal === "manage" && (
            <fieldset disabled={busy} className="project-options">
              {target.owner && (target.trashed || target.state === "archived") ? (
                <>
                  <button
                    className="listbutton"
                    onClick={() => perform(() => lifecycle("restore"))}
                  >
                    <RotateCcw />
                    {t("Pulihkan ke cloud", "Restore to cloud")}
                  </button>
                  <button
                    className="listbutton danger"
                    onClick={() => dialog(target.trashed ? "delete" : "trash")}
                  >
                    <Trash2 />
                    {target.trashed ? titles.delete : titles.trash}
                  </button>
                </>
              ) : target.trashed ? (
                <button className="listbutton" onClick={() => edit({ trashed: false })}>
                  <RotateCcw />
                  {t("Pulihkan", "Restore")}
                </button>
              ) : (
                <>
                  <button className="listbutton" onClick={() => switchTo(target)}>
                    <FolderOpen />
                    {t("Buka proyek", "Open project")}
                  </button>
                  {target.owner && (
                    <button className="listbutton" onClick={() => dialog("description")}>
                      <NotebookPen />
                      {titles.description}
                    </button>
                  )}
                  {(!target.owner || target.owner === user?.id) && (
                    <button className="listbutton" onClick={() => dialog("rename")}>
                      <Pencil />
                      {titles.rename}
                    </button>
                  )}
                  {(!target.owner || target.owner === user?.id) && (
                    <>
                      <button className="listbutton" onClick={() => dialog("duplicate")}>
                        <Copy />
                        {titles.duplicate}
                      </button>
                      {target.owner ? (
                        <>
                          <button className="listbutton" onClick={() => dialog("archive")}>
                            <Archive />
                            {titles.archive}
                          </button>
                          <button className="listbutton danger" onClick={() => dialog("trash")}>
                            <Trash2 />
                            {titles.trash}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            className="listbutton"
                            onClick={() =>
                              perform(async () => download(await localFiles(target), target.name))
                            }
                          >
                            <Download />
                            {t("Ekspor ZIP", "Export ZIP")}
                          </button>
                          <button
                            className="listbutton danger"
                            onClick={() => edit({ trashed: true })}
                          >
                            <Trash2 />
                            {t("Pindahkan ke sampah", "Move to trash")}
                          </button>
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </fieldset>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </div>
  );
}
