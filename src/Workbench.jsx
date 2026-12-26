import CopilotFlow, { CopilotDialog } from "./ai/CopilotFlow";
import { useCopilotSuggestions } from "./ai/Copilot";
import InlineEdit from "./ai/InlineEdit";
import EditorSettings, {
  portableSettings,
  readEditorSettings,
  editorDefaults,
} from "./editor/EditorSettings";
import { chatRecords, inlineLabel, sendable } from "./ai/agent";
import { endpoint } from "./ai/provider";
import { useProviderProfiles } from "./ai/profiles";
import {
  MobileKeys,
  Timeline,
  ReplaceDialog,
  useTimeMachine,
  applyFormat,
  convertEndings,
  lineEnding,
  pretty,
} from "./editor/Productivity";
import { Columns2, Rows2, Pin, PinOff } from "lucide-react";
import { useNavigate, useLocation } from "react-router";
import Dashboard from "./projects/Dashboard";
import ProjectLoading, { EditorSkeleton } from "./ui/ProjectLoading";
import { ready, recover, safeMode } from "./startup";
import { observeFields } from "./collaboration/cursorPresence";
import Scenery from "./ui/Scenery";
import { defaultProjects } from "./projects/Samples";
import NewProject from "./projects/NewProject";
import LanguageLogo, { canUsePiston, execution, languageFor } from "./editor/Languages";
import { useFocusTimer, FocusControls } from "./ui/Focus";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  Files,
  Search,
  GitBranch,
  BugPlay,
  MessagesSquare,
  Blocks,
  Sparkles,
  Settings,
  CircleUserRound,
  Play,
  Users,
  ChevronDown,
  FolderOpen,
  ChevronRight,
  X,
  Plus,
  FilePlus2,
  FolderPlus,
  Upload,
  Download,
  Folder,
  Pencil,
  Trash2,
  PanelRight,
  Check,
  WifiOff,
  CircleX,
  TriangleAlert,
  SquareTerminal,
  CloudUpload,
  Palette,
  Menu,
  Save,
} from "lucide-react";
import {
  AresMark,
  Explorer,
  Extensions,
  FileThemes,
  FileIcon,
  Icon,
  Modal,
  SearchFiles,
  basename,
} from "./ui/Controls";
import { asset, image, valid, textFiles, readFiles, download, encodeText } from "./projects/files";
import {
  api,
  cloud,
  preference,
  store,
  useWorkspace,
  write,
  savePreferences,
  readProjects,
  startupProject,
} from "./projects/workspace";
import { Preview, Terminal } from "./tools/Preview";
import Login, { Account, Avatar, githubLogin, LoginPage, ProfileSetup } from "./projects/Login";
import Appearance, { useWallpaper } from "./ui/Appearance";
import { isLightColor, selectedTheme, themeStyle } from "./ui/themes";
import { set } from "idb-keyval";
import { gitKey } from "./git/github";
import { GitImport, PushDialog, SourceControl, useGitIndex } from "./git/SourceControl";
import SyncDialog from "./git/SyncDialog";
import Commands from "./editor/Commands";
import { Collaboration, useDiscussion } from "./collaboration/Collaboration";
import ProjectAccess, { Invitations } from "./projects/ProjectAccess";
const DeveloperTools = lazy(() => import("./tools/DeveloperTools"));
const Assistant = lazy(() => import("./ai/Assistant"));
import "./styles/panels.css";
import "./styles/ide.css";
import "./styles/dashboard.css";
import "./styles/motion.css";

const Editor = lazy(() => import("./editor/Editor"));
const Diff = lazy(() => import("./editor/Diff"));
const defaultPrefs = {
  lang: navigator.language.startsWith("id") ? "id" : "en",
  size: 14,
  light: false,
  wrap: false,
  minimap: false,
};
const safeName = (name) => name?.trim().length > 0 && name.length < 60;
export default function Workbench() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const timer = useFocusTimer();
  const [catalog] = useState(() => {
    try {
      return readProjects(localStorage.getItem("ares:projects"), defaultProjects);
    } catch {
      return { projects: defaultProjects, damaged: true };
    }
  });
  const [projects, list] = useState(catalog.projects);
  const [project, select] = useState(() =>
    safeMode ? null : startupProject(projects, preference("current", null)),
  );
  const [remote, sync] = useState([]),
    [user, login] = useState(null),
    [prefs, settings] = useState(() => ({
      ...defaultPrefs,
      ...(safeMode ? { wallpaper: "none", reduceMotion: true } : preference("settings", {})),
    }));
  const [features, setFeatures] = useState(null);
  const [githubSelected, setGithubSelected] = useState(false);
  const [checking, setChecking] = useState(!!cloud);
  const [setup, setSetup] = useState(null);
  const [guest, setGuest] = useState(() => {
    try {
      return pathname !== "/" && sessionStorage.getItem("ares:guest") === "1";
    } catch {
      return false;
    }
  });
  function continueAsGuest() {
    setGuest(true);
    try {
      sessionStorage.setItem("ares:guest", "1");
    } catch {
      // In-memory guest access still works when browser storage is blocked.
    }
    if (pathname !== "/editor") navigate("/dashboard", { replace: true });
  }
  const profiles = useProviderProfiles(!safeMode && user?.id);
  const { config: provider, save } = profiles;
  const seed = useRef(null);
  const [runtimes, setRuntimes] = useState([]);
  useEffect(() => {
    setRuntimes([]);
    if (!user || !cloud) return;
    const controller = new AbortController();
    api("runtimes", null, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]))
      .then((list) => {
        if (!controller.signal.aborted && Array.isArray(list)) setRuntimes(list);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [user?.id]);
  const wallpaper = useWallpaper(prefs);
  const theme = selectedTheme(prefs);
  const editorBackground =
    prefs.editorColor || prefs.theme?.colors["editor.background"] || theme.bg;
  const t = (id, en) => (prefs.lang === "id" ? id : en);
  useEffect(() => {
    document.documentElement.lang = prefs.lang;
    if (!safeMode && edited.current) store("settings", prefs);
  }, [prefs]);
  useEffect(() => {
    if (!cloud) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
    Promise.all([
      api("auth/get-session", null, signal),
      api("providers?features=1", null, signal).catch(() => null),
    ])
      .then(([session, capabilities]) => {
        if (!controller.signal.aborted) setFeatures(capabilities);
        if (controller.signal.aborted || !session?.user) return;
        if (session.session?.otpLogin && !session.user.username) {
          setSetup(session.user);
          return;
        }
        login(session.user);
        api("projects", null, controller.signal)
          .then(sync)
          .catch(() => {});
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false);
      });
    return () => controller.abort();
  }, []);
  function switchTo(p, initial) {
    if (!p) return navigate("/dashboard");
    if (p.id !== project?.id) profiles.stopInline();
    seed.current = initial;
    select(p);
    if (!p.owner) {
      store("current", p.id);
      store("opened:" + p.id, Date.now());
    }
    if (pathname !== "/editor") navigate(safeMode ? "/editor?safe=1" : "/editor");
  }
  function update(next) {
    list(next);
    if (!catalog.damaged) store("projects", next);
  }
  async function create(name, initial, git, type = "HTML") {
    const p = { id: crypto.randomUUID(), name, type: git ? "GitHub" : type };
    if (git) await set(gitKey(p.id), git);
    if (initial) store("restricted:" + p.id, true);
    update([...projects, p]);
    switchTo(p, initial);
  }
  function rename(name) {
    const p = { ...current, name };
    update(projects.map((x) => (x.id === p.id ? p : x)));
    select(p);
  }
  const edited = useRef(false);
  const change = (patch) => {
    edited.current = true;
    settings((old) => ({ ...old, ...patch }));
  };
  const local = projects.filter((p) => !p.trashed);
  const current = project?.owner
    ? remote.find((p) => p.id === project.id) || project
    : local.find((p) => p.id === project?.id);
  const dashboard = !(pathname === "/editor" || (pathname === "/" && prefs.resume)) || !current;
  const copilotControl = useCopilotSuggestions(user, dashboard ? null : current.id, t);
  const copilotReturn = new URLSearchParams(location.search).get("copilot");
  const copilotEnabled = features?.suggestionsEnabled && features.methods.includes("github");
  useEffect(() => {
    if (!checking && user && pathname === "/dashboard" && copilotReturn === "setup") {
      navigate("/dashboard", { replace: true });
      if (copilotEnabled) copilotControl.show(true);
    }
  }, [checking, user, pathname, copilotEnabled, copilotReturn]);
  const showLogin = !safeMode && !user && (!guest || pathname === "/" || !!setup);
  useEffect(() => {
    if (!checking && (showLogin || dashboard)) ready();
  }, [checking, showLogin, dashboard]);
  if (checking) return null;
  return (
    <div
      className={`ide ${theme.light ? "light" : ""} ${wallpaper.url ? "has-wallpaper" : ""}`}
      data-motion={prefs.reduceMotion ? "reduced" : "auto"}
      style={{
        ...themeStyle(theme),
        "--editor-bg": editorBackground,
        "--panel-tint": isLightColor(editorBackground) === theme.light ? "24%" : "86%",
        "--wallpaper": wallpaper.url && !wallpaper.video ? `url("${wallpaper.url}")` : "none",
        "--opacity": wallpaper.opacity / 100,
        "--wallpaper-position":
          wallpaper.id === "aurora" && prefs.fit !== "contain" ? "66% 50%" : "center",
        "--wallpaper-blur": `${prefs.blur ?? 0}px`,
        "--fit": prefs.fit || "cover",
      }}
    >
      {!showLogin && !dashboard && <Scenery wallpaper={wallpaper} />}
      {copilotControl.open && <CopilotDialog control={copilotControl} t={t} />}
      {showLogin && githubSelected && !setup ? (
        <CopilotFlow
          t={t}
          login={() => githubLogin(false, true)}
          close={() => setGithubSelected(false)}
        />
      ) : showLogin ? (
        <LoginPage>
          {setup ? (
            <ProfileSetup
              user={setup}
              t={t}
              previewDone={(signOut) => {
                setSetup(null);
                if (!signOut) continueAsGuest();
              }}
            />
          ) : (
            <Login
              t={t}
              done={continueAsGuest}
              onSetup={setSetup}
              onGithub={copilotEnabled ? () => setGithubSelected(true) : undefined}
              cancelled={copilotReturn === "cancelled"}
            />
          )}
        </LoginPage>
      ) : dashboard ? (
        <Dashboard
          runtimes={runtimes}
          damaged={catalog.damaged}
          {...{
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
          }}
        />
      ) : (
        <FileThemes.Provider value={Array.isArray(prefs.extensions) ? prefs.extensions : []}>
          <Workspace
            copilotControl={copilotControl}
            profiles={profiles}
            relayPolicy={user && cloud === location.origin ? features?.relay : "off"}
            runtimes={runtimes}
            key={current.id}
            {...{
              t,
              project: current,
              projects: local,
              timer,
              home: () => navigate(safeMode ? "/dashboard?safe=1" : "/dashboard"),
              remote,
              sync,
              user,
              login,
              initial: current.id === project?.id ? seed.current : undefined,
              create,
              switchTo,
              rename,
              prefs,
              wallpaper,
              provider,
              save,
            }}
            change={change}
          />
        </FileThemes.Provider>
      )}
    </div>
  );
}
function Workspace(props) {
  const data = useWorkspace(props.project, props.initial, props.user);
  const { project, sync } = props;
  const opened = useRef(false);
  useEffect(() => {
    if (!project.owner) return;
    if (data.status === "revoked") {
      sync((old) => old.filter((p) => p.id !== project.id));
      // A role change closes the old socket too. Reload the grant so the
      // member can reopen the project from the dashboard without a page reload.
      api("projects", null, AbortSignal.timeout(10000))
        .then(sync)
        .catch(() => {});
    } else if (data.status === "online" && !opened.current) {
      opened.current = true;
      savePreferences(project, { opened: true }, sync).catch(() => {
        opened.current = false;
      });
    }
  }, [project.id, data.status, sync]);
  useEffect(() => {
    if (data.map || ["offline", "revoked", "quota"].includes(data.status)) ready();
    if (data.status === "unavailable") recover();
    else if (!props.project.owner && !data.map) {
      const timer = setTimeout(recover, 9000);
      return () => clearTimeout(timer);
    }
  }, [data.map, data.status, props.project.id]);
  if (!data.map && !["offline", "revoked", "quota"].includes(data.status))
    return <ProjectLoading project={project} t={props.t} />;
  if (!data.map)
    return (
      <div className="m-auto">
        {data.status === "quota" ? (
          <button className="btn" onClick={props.home}>
            {props.t(
              "Batas cloud tercapai. Kembali ke dasbor",
              "Cloud limit reached. Back to dashboard",
            )}
          </button>
        ) : (
          <button onClick={() => props.switchTo(props.projects[0])}>
            {data.status === "revoked"
              ? props.t("Akses berakhir. Buka proyek lokal", "Access ended. Open local project")
              : props.t("Offline. Buka proyek lokal", "Offline. Open local project")}
          </button>
        )}
      </div>
    );
  if (data.restricted) return <ReviewDesk {...props} {...data} />;
  return <Desk {...props} {...data} />;
}
function ReviewDesk({
  project,
  home,
  t,
  map,
  files,
  prefs,
  awareness,
  user,
  status,
  restricted,
  sync,
}) {
  const editor = useRef(null);
  const [file, select] = useState(null),
    [jump, go] = useState(null);
  const [pos, position] = useState({ lineNumber: 1, column: 1 });
  const [show, toggle] = useState(() => innerWidth >= 780);
  const discussion = useDiscussion(map.doc, project, user);
  const path = file && Object.hasOwn(files, file) ? file : Object.keys(files)[0];
  const open = (name, target) => {
    select(name);
    go(target);
    if (innerWidth < 780) toggle(false);
  };
  const role =
    restricted === "viewer" ? t("Pembaca", "Viewer") : t("Pemberi komentar", "Commenter");
  return (
    <>
      <header className="review-header">
        <button className="btn" title={t("Dasbor", "Dashboard")} onClick={home}>
          <FolderOpen /> {t("Dasbor", "Dashboard")}
        </button>
        <b className="truncate grow">{project.name}</b>
        <span>
          {status === "revoked"
            ? t("Akses berakhir", "Access ended")
            : status === "offline"
              ? "Offline"
              : role}
        </span>
        <Icon
          icon={MessagesSquare}
          title={t("Diskusi proyek", "Project discussion")}
          active={show}
          onClick={() => toggle(!show)}
        />
      </header>
      <div className="grow flex min-h-0 relative">
        <main className="grow min-w-0 column">
          <select
            className="review-files"
            aria-label={t("Berkas", "File")}
            value={path || ""}
            onChange={(e) => open(e.target.value)}
          >
            {Object.keys(files).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          {path &&
            (image(path) ? (
              <img alt={path} className="object-contain min-h-0" src={asset(files[path])} />
            ) : (
              <Suspense
                fallback={<EditorSkeleton label={t("Memuat editor…", "Loading editor…")} />}
              >
                <Editor
                  {...{ path, editor, awareness, prefs, position, jump }}
                  text={map.get(path)}
                  readOnly
                />
              </Suspense>
            ))}
        </main>
        {show && (
          <aside className="sidebar wide column review-discussion">
            <div className="paneltitle">
              {t("Diskusi proyek", "Project discussion")}
              <Icon icon={X} title={t("Tutup", "Close")} onClick={() => toggle(false)} />
            </div>
            <Collaboration
              {...{ project, t, map, user, awareness, open, pos, discussion, sync, restricted }}
              path={path && !image(path) ? path : null}
            />
          </aside>
        )}
      </div>
    </>
  );
}
function Desk({
  copilotControl,
  profiles,
  relayPolicy,
  runtimes,
  home: goHome,
  timer,
  project,
  initial,
  files,
  map,
  awareness,
  people,
  status,
  pending,
  dirty,
  journal,
  journalEnabled,
  draft,
  draftError,
  draftSaved,
  replaying,
  revision,
  user,
  login,
  t,
  prefs: defaults,
  wallpaper,
  change: globalChange,
  projects,
  remote,
  sync,
  switchTo,
  create,
  rename,
  provider,
  save,
}) {
  const scopeKey = "editor:" + project.id;
  const [localSettings, scope] = useState(() => {
    if (!safeMode && !project.owner)
      try {
        return readEditorSettings(JSON.stringify(preference(scopeKey, null)));
      } catch {
        /* No project overrides. */
      }
    return null;
  });
  const prefs = localSettings ? { ...defaults, ...localSettings } : defaults;
  function saveScope(value) {
    scope(value);
    store(scopeKey, value);
  }
  function change(patch) {
    if (!localSettings) return globalChange(patch);
    const other = Object.fromEntries(
      Object.entries(patch).filter(([key]) => !Object.hasOwn(editorDefaults, key)),
    );
    if (Object.keys(other).length) globalChange(other);
    if (Object.keys(patch).length > Object.keys(other).length)
      saveScope(portableSettings({ ...prefs, ...patch }));
  }
  const rememberLayout = !safeMode && !project.owner && prefs.rememberLayout;
  const [layout] = useState(() => (rememberLayout ? preference("layout:" + project.id, {}) : {}));
  const [side, panel] = useState(() => (innerWidth >= 1020 ? "files" : "")),
    [previewOpen, show] = useState(
      () => innerWidth >= 780 && Object.keys(files).some((p) => /\.html?$/i.test(p)),
    ),
    [full, expand] = useState(false);
  const [terminalOpen, dock] = useState(
      () =>
        innerHeight > 580 &&
        innerWidth >= 780 &&
        Object.keys(files).some((p) => /\.html?$/i.test(p)),
    ),
    [big, maximize] = useState(false),
    [tab, bottom] = useState(0);
  const [active, activate] = useState(() =>
    [layout.active, "index.html", ...textFiles(files)].find(
      (k) => typeof k === "string" && Object.hasOwn(files, k),
    ),
  );
  const [tabs, setTabs] = useState(() =>
    [
      ...new Set([
        active,
        ...(Array.isArray(layout.tabs) ? layout.tabs : ["src/style.css", "src/script.js"]),
      ]),
    ].filter((p) => p && Object.hasOwn(files, p)),
  );
  const [pos, position] = useState({ lineNumber: 1, column: 1 }),
    [jump, go] = useState(null),
    [entry, setEntry] = useState("index.html");
  useEffect(() => {
    if (copilotControl.provider && profiles.inline) profiles.stopInline();
  }, [copilotControl.provider, profiles.inline]);
  const completionProvider = copilotControl.provider || profiles.inline || provider;
  const [inline, setInline] = useState(null);
  const [modal, dialog] = useState(""),
    [target, focus] = useState(""),
    [menu, popup] = useState(""),
    [error, fail] = useState("");
  const [version, reload] = useState(0),
    [allow, trust] = useState(
      !project.owner && !initial && !preference("restricted:" + project.id, false),
    );
  const [errors, setErrors] = useState([]);
  const [output, setOutput] = useState([]);
  const clearOutput = () => {
    setOutput([]);
    setErrors([]);
  };
  const machine = useTimeMachine({ project, map, files, t });
  const [pinned, pin] = useState(() =>
      tabs.filter((p) => Array.isArray(layout.pinned) && layout.pinned.includes(p)),
    ),
    [second, split] = useState(() =>
      textFiles(files).includes(layout.second) ? layout.second : null,
    ),
    [stacked, stack] = useState(layout.stacked === true),
    [ratio, divide] = useState(
      layout.ratio >= 20 && layout.ratio <= 80 ? Number(layout.ratio) : 50,
    ),
    [zen, setZen] = useState(false);
  const secondary = useRef(),
    primaryHistory = useRef(),
    secondaryHistory = useRef(),
    lastEditor = useRef(),
    closed = useRef([]),
    dragTab = useRef();
  const [width, resize] = useState(
    layout.width >= 32 && layout.width <= 65 ? Number(layout.width) : null,
  );
  useEffect(() => {
    if (rememberLayout)
      store("layout:" + project.id, { active, tabs, pinned, second, stacked, ratio, width });
  }, [rememberLayout, project.id, active, tabs, pinned, second, stacked, ratio, width]);
  const editor = useRef(),
    main = useRef(),
    drag = useRef(false);
  const path = active && Object.hasOwn(files, active) ? active : null;
  const source = useGitIndex(project.id, t);
  const chatKey = `localChat:${project.id}`;
  const localChat = !project.owner && !safeMode;
  const [remember, rememberChat] = useState(
    () => localChat && preference(chatKey + ":enabled", false) === true,
  );
  const [chat, updateChat] = useState(() => (remember ? chatRecords(preference(chatKey, [])) : []));
  const [chatStorageError, setChatStorageError] = useState(false);
  const lastChat = useRef({ remember, chat });
  useEffect(() => {
    if (!localChat || (lastChat.current.remember === remember && lastChat.current.chat === chat))
      return;
    const wasEnabled = lastChat.current.remember;
    lastChat.current = { remember, chat };
    if (!remember && !wasEnabled) return;
    const enabled = store(chatKey + ":enabled", remember);
    const written = store(chatKey, remember ? chatRecords(chat) : []);
    setChatStorageError(!enabled || !written);
  }, [remember, chat]);
  const [memberRevision, refreshMembers] = useState(0);
  const discussion = useDiscussion(map.doc, project, user);
  const [copying, setCopying] = useState(false);
  const pendingCopy = useRef(null);
  useEffect(() => {
    if (!pending) return;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);
  const [selection, capture] = useState(null);
  const [aiDiff, setAiDiff] = useState(null);
  const pauseScripts = () => {
    trust(false);
    store("restricted:" + project.id, true);
  };
  const code = path && !image(path) ? path : null;
  const primaryEnding = useMemo(() => lineEnding(files[code] || ""), [files[code]]);
  const secondaryEnding = useMemo(() => lineEnding(files[second] || ""), [files[second]]);
  const language = languageFor(code, project.type);
  const hasHtml = Object.keys(files).some((p) => /\.html?$/i.test(p));
  const piston = sendable(code) && canUsePiston(code, runtimes, files[code]);
  const mode = execution(code, piston ? runtimes : [], hasHtml);
  const canRun = mode !== "edit";
  const canPreview = mode === "web" || mode === "javascript";
  const [scriptRun, setScriptRun] = useState(null);
  const preview = previewOpen && canPreview && (mode === "web" || scriptRun?.path === code);
  const terminal = terminalOpen && canRun;
  function home() {
    if (
      (!pending && !["offline", "revoked", "memory"].includes(status)) ||
      confirm(
        t(
          "Perubahan belum tentu tersimpan. Kembali ke dasbor?",
          "Changes may not be saved. Return to dashboard?",
        ),
      )
    )
      goHome();
  }
  function focusedEditor() {
    const right =
      secondary.current && (lastEditor.current === secondary.current || !editor.current);
    const ed = right ? secondary.current : editor.current;
    const model = ed?.getModel();
    return {
      ed,
      model,
      file: model?.uri.path.slice(1),
      history: right ? secondaryHistory : primaryHistory,
    };
  }
  function rememberFocus(instance) {
    lastEditor.current = instance;
  }
  function undoEdit(redo) {
    const { ed, history } = focusedEditor();
    const manager = history.current;
    if (!manager) return;
    manager.stopCapturing();
    if (redo) manager.redo();
    else manager.undo();
    ed.focus();
  }
  useEffect(() => {
    if (!project.owner) return;
    awareness.setLocalStateField("location", { path: code, ...pos });
  }, [awareness, project.owner, code, pos]);
  useEffect(() => {
    if (!project.owner) return;
    const style = document.createElement("style");
    document.head.append(style);
    const paint = () => {
      const rules = Array.from(awareness.getStates(), ([id, p]) => {
        if (!Number.isSafeInteger(id) || !Number.isInteger(p?.hue)) return "";
        const hue = p.hue % 360;
        return `.ide .yRemoteSelectionHead-${id}{border-color:hsl(${hue} 75% 60%)}.ide .yRemoteSelection-${id}{background:hsl(${hue} 75% 60% / 30%)}`;
      }).join("");
      if (style.textContent !== rules) style.textContent = rules;
    };
    const unwatch = observeFields(awareness, ["hue"], paint);
    return () => {
      unwatch();
      style.remove();
    };
  }, [awareness, project.owner]);
  function sandbox() {
    if (!piston) return;
    dock(true);
    bottom(3);
    maximize(true);
    if (innerWidth < 1020) panel("");
  }
  const [formatError, showFormatError] = useState("");
  async function format(selectionOnly = false) {
    const { ed, model, file, history } = focusedEditor();
    if (!model || !file) return false;
    const version = model.getVersionId();
    try {
      const selection = ed.getSelection();
      if (selectionOnly === true && (!selection || selection.isEmpty())) {
        showFormatError(t("Pilih kode terlebih dahulu.", "Select code first."));
        action("format");
        return false;
      }
      const text = await pretty(
        file,
        model.getValue(),
        selectionOnly === true
          ? {
              rangeStart: model.getOffsetAt(selection.getStartPosition()),
              rangeEnd: model.getOffsetAt(selection.getEndPosition()),
            }
          : undefined,
      );
      if (model.isDisposed()) return false;
      if (!applyFormat(ed, model, version, map.get(file), text, history.current)) {
        showFormatError(
          t(
            "Berkas berubah. Periksa lalu ulangi pemformatan.",
            "File changed. Review it and retry formatting.",
          ),
        );
        action("format");
        return false;
      }
      return true;
    } catch {
      showFormatError(
        t(
          "Periksa sintaks, tipe berkas, atau perubahan bersamaan.",
          "Check syntax, file type or concurrent changes.",
        ),
      );
      action("format");
      return false;
    }
  }
  const splitEditor = (vertical = false) => {
    if (second && stacked === vertical) {
      split(null);
      return;
    }
    stack(vertical);
    show(false);
    split(textFiles(files).find((p) => p !== code) || code);
  };
  const reopen = () => {
    while (closed.current.length) {
      const f = closed.current.pop();
      if (Object.hasOwn(files, f)) {
        open(f);
        return;
      }
    }
  };
  function pinTab(p) {
    pin((old) => (old.includes(p) ? old.filter((v) => v !== p) : [...old, p]));
    setTabs((old) => [p, ...old.filter((x) => x !== p)]);
  }
  function reorder(target) {
    const from = dragTab.current;
    if (!from || from === target) return;
    setTabs((old) => {
      const next = old.filter((p) => p !== from);
      next.splice(next.indexOf(target), 0, from);
      return next;
    });
    dragTab.current = null;
  }
  const toggleSide = (name) => {
    panel(side === name ? "" : name);
    expand(false);
  };
  function action(name, p = "") {
    if (name === "sync") source.fail("");
    popup("");
    focus(p);
    dialog(name);
    fail("");
  }
  function open(path, match) {
    if (!Object.hasOwn(files, path)) return;
    activate(path);
    setTabs((old) => (old.includes(path) ? old : [...old, path]));
    dialog("");
    popup("");
    if (match?.lineNumber) go(match);
    if (innerWidth < 1020) panel("");
    if (innerWidth < 780) show(false);
    expand(false);
  }
  function close(p) {
    if (tabs.includes(p)) closed.current = [...closed.current.slice(-19), p];
    pin((old) => old.filter((v) => v !== p));
    const left = tabs.filter((n) => n !== p && Object.hasOwn(files, n));
    setTabs(left);
    if (p === active) activate(left.at(-1));
  }
  function run() {
    if (!canRun) return;
    if (mode === "piston") return sandbox();
    if (mode === "javascript") setScriptRun({ path: code, content: files[code] });
    if (/\.html?$/i.test(path)) setEntry(path);
    clearOutput();
    show(true);
    reload((i) => i + 1);
    popup("");
    if (innerWidth < 1020) panel("");
  }
  function hidePreview() {
    show(false);
    expand(false);
  }
  const zoom = (n) => change({ size: Math.min(24, Math.max(11, prefs.size + n)) });
  const checkpoint = async () => {
    if (prefs.formatOnSave && !(await format())) return;
    await machine.record();
    action("history");
  };
  const [converting, setConverting] = useState(false);
  async function changeEndings(ending) {
    const { history, file } = focusedEditor();
    const manager = history.current;
    if (!manager || file !== target || converting) return;
    setConverting(true);
    try {
      if (!(await machine.record())) return;
      const text = map.get(file);
      manager.stopCapturing();
      if (
        history.current !== manager ||
        !text ||
        !convertEndings(text, files[file], ending, history)
      ) {
        fail(t("Berkas berubah. Periksa ulang.", "File changed. Review again."));
        return;
      }
      manager.stopCapturing();
      dialog("");
    } finally {
      setConverting(false);
    }
  }
  const title = {
    files: t("Penjelajah", "Explorer"),
    search: t("Cari", "Search"),
    history: "Time Machine",
    format: t("Format dokumen", "Format document"),
    endings: t("Ubah akhir baris", "Change line endings"),
    encoding: t(
      "Ekspor berkas · Enkode dan akhir baris",
      "Export file · Encoding and line endings",
    ),
    replace: t("Ganti di proyek", "Replace in project"),
    source: t("Kontrol sumber", "Source Control"),
    tools: t("Jalankan dan debug", "Run and debug"),
    discussion: t("Diskusi proyek", "Project discussion"),
    importGit: t("Impor dari GitHub", "Import from GitHub"),
    push: t("Push ke GitHub", "Push to GitHub"),
    sync: t("Sinkronisasi GitHub", "Sync with GitHub"),
    commands: t("Palet perintah", "Command palette"),
    inlineEdit: t("Sunting pilihan dengan AI", "Edit selection with AI"),
    aiDiff: `Diff · ${aiDiff?.path}`,
    diff: `Diff · ${target}`,
    extensions: t("Ekstensi", "Extensions"),
    ai: "Ares AI",
    timer: t("Waktu fokus", "Focus timer"),
    settings: t("Pengaturan", "Settings"),
    appearance: "Ares Atmosphere",
    file: t("Berkas baru", "New file"),
    folder: t("Folder baru", "New folder"),
    rename: t("Ganti nama", "Rename"),
    new: t("Proyek baru", "New project"),
    project: t("Nama proyek", "Rename project"),
    projects: t("Proyek saya", "My projects"),
    quick: t("Buka cepat", "Quick open"),
    account: user ? t("Akun", "Account") : t("Masuk", "Sign in"),
    manage: target,
    share: t("Bagikan proyek", "Share project"),
    delete: t("Hapus", "Delete"),
    help: t("Pintasan keyboard", "Keyboard shortcuts"),
    trust: t("Percayai proyek ini?", "Trust this project?"),
    mobile: "Menu",
    upload: t("Impor berkas", "Import files"),
  };
  function inlineEdit() {
    const { ed, model, file } = focusedEditor(),
      range = ed?.getSelection();
    if (!range || range.isEmpty() || !sendable(file)) return action("commands");
    try {
      endpoint(provider.url);
      if (!provider.model || !provider.ready) throw Error();
    } catch {
      panel("ai");
      popup("");
      return;
    }
    const original = model.getValue();
    if (original !== map.get(file)?.toString()) return;
    capture({
      path: file,
      original,
      start: model.getOffsetAt(range.getStartPosition()),
      end: model.getOffsetAt(range.getEndPosition()),
    });
    action("inlineEdit");
  }
  const menus = {
    [t("Berkas", "File")]: [
      [title.file, () => action("file")],
      [title.folder, () => action("folder")],
      [title.quick, () => action("quick"), "Ctrl P"],
      [t("Dasbor", "Dashboard"), home],
      [title.projects, () => action("projects")],
      [title.new, () => action("new")],
      [title.importGit, () => action("importGit")],
      [t("Impor berkas / ZIP", "Import files / ZIP"), () => action("upload")],
      [t("Ekspor ZIP", "Export ZIP"), () => download(files, project.name)],
      ...(code ? [[title.encoding, () => action("encoding")]] : []),
      [t("Simpan versi", "Save checkpoint"), checkpoint, "Ctrl S"],
    ],
    [t("Sunting", "Edit")]: [
      [title.inlineEdit, inlineEdit, "Ctrl K"],
      [title.format, () => format(), "Alt Shift F"],
      [t("Format pilihan", "Format selection"), () => format(true)],
      ...(code || second ? [[title.endings, () => action("endings", focusedEditor().file)]] : []),
      [
        t("Simbol dokumen", "Document symbols"),
        () => focusedEditor().ed?.trigger("menu", "editor.action.quickOutline"),
      ],
      [
        t("Perbaikan cepat", "Quick fix"),
        () => focusedEditor().ed?.trigger("menu", "editor.action.quickFix"),
      ],
      [
        t("Ke definisi", "Go to definition"),
        () => focusedEditor().ed?.trigger("menu", "editor.action.revealDefinition"),
      ],
      [title.replace, () => action("replace"), "Ctrl Shift H"],
      [t("Buka kembali tab", "Reopen closed tab"), reopen, "Ctrl Shift T"],
      [t("Urungkan", "Undo"), () => undoEdit(false)],
      [t("Ulangi", "Redo"), () => undoEdit(true)],
      [t("Cari", "Find"), () => focusedEditor().ed?.trigger("menu", "actions.find")],
      [
        t("Ganti", "Replace"),
        () => focusedEditor().ed?.trigger("menu", "editor.action.startFindReplaceAction"),
      ],
    ],
    [t("Tampilan", "View")]: [
      [
        "Zen Mode",
        () => {
          setZen(!zen);
          show(false);
          popup("");
        },
      ],
      [t("Bagi kanan", "Split right"), () => splitEditor(false)],
      [t("Bagi bawah", "Split down"), () => splitEditor(true)],
      [title.history, () => action("history")],
      [
        title.commands,
        () => action("commands"),
        prefs.paletteKey === "o" ? "Ctrl Shift O" : "Ctrl Shift P",
      ],
      [title.files, () => toggleSide("files"), "Ctrl B"],
      [title.source, () => toggleSide("source"), "Ctrl Shift G"],
      [title.ai, () => toggleSide("ai")],
      [title.tools, () => toggleSide("tools")],
      [title.discussion, () => toggleSide("discussion")],
      [title.extensions, () => toggleSide("extensions")],
      ...(canPreview
        ? [[t("Pratinjau", "Live Preview"), () => (preview ? hidePreview() : run())]]
        : []),
      ["Word Wrap", () => change({ wrap: !prefs.wrap })],
      [title.appearance, () => action("appearance")],
      [title.settings, () => action("settings")],
    ],
    ...(canRun && {
      Terminal: [
        [t("Tampilkan terminal", "Toggle terminal"), () => dock(!terminal), "Ctrl `"],
        [
          mode === "piston"
            ? t("Terminal interaktif", "Interactive terminal")
            : t("Jalankan pratinjau", "Run preview"),
          run,
          "Ctrl Enter",
        ],
        ...(piston && canPreview
          ? [[t("Terminal interaktif", "Interactive terminal"), sandbox]]
          : []),
        [
          t("Masalah", "Problems"),
          () => {
            dock(true);
            bottom(2);
          },
        ],
      ],
    }),
    [t("Bantuan", "Help")]: [[title.help, () => action("help")]],
  };
  useEffect(() => {
    const key = (e) => {
      if (document.querySelector("dialog[open] .inbox, dialog.cp-dialog[open]")) return;
      if (e.key === "Escape") {
        popup("");
        if (!modal) {
          setZen(false);
          expand(false);
          if (innerWidth < 1020) panel("");
        }
        return;
      }
      if (!modal && e.altKey && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        e.stopPropagation();
        format();
        return;
      }
      if (modal || !(e.ctrlKey || e.metaKey)) return;
      if (!e.altKey && /^[zy]$/i.test(e.key) && focusedEditor().ed?.hasTextFocus()) {
        e.preventDefault();
        e.stopPropagation();
        undoEdit(e.shiftKey || e.key.toLowerCase() === "y");
        return;
      }
      const fn = {
        p: () => action("quick"),
        ...(e.shiftKey && { [prefs.paletteKey === "o" ? "o" : "p"]: () => action("commands") }),
        k: inlineEdit,
        s: checkpoint,
        ...(e.shiftKey && { g: () => toggleSide("source"), h: () => action("replace"), t: reopen }),
        b: () => toggleSide("files"),
        ...(canRun && { "`": () => dock(!terminal), enter: run }),
      }[e.key.toLowerCase()];
      if (fn) {
        e.preventDefault();
        e.stopPropagation();
        fn();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  function submit(e) {
    e.preventDefault();
    const name = e.target.nameInput.value.trim();
    if (modal === "project") {
      if (!safeName(name)) return fail(t("Nama harus 1-59 karakter", "Use 1–59 characters"));
      rename(name);
      return dialog("");
    }
    const folder = modal === "folder" || (target.endsWith("/") && modal === "rename");
    const next = name + (folder ? "/" : "");
    if (
      !valid(name) ||
      Object.keys(files).some(
        (p) => p === name || p.startsWith(name + "/") || name.startsWith(p + "/"),
      )
    )
      return fail(t("Jalur tidak valid atau sudah ada", "Invalid or duplicate path"));
    if (modal === "rename") {
      map.doc.transact(() => {
        for (const p of Object.keys(files))
          if (folder ? p.startsWith(target) : p === target) {
            write(map, { [next + p.slice(target.length)]: files[p] });
            map.delete(p);
          }
      });
      const renamed = (p) =>
        p && (folder ? p.startsWith(target) : p === target) ? next + p.slice(target.length) : p;
      setTabs((old) => old.map(renamed));
      pin((old) => old.map(renamed));
      split(renamed);
      if (path && (folder ? path.startsWith(target) : path === target))
        activate(next + path.slice(target.length));
    } else {
      write(map, { [next + (folder ? ".keep" : "")]: "" });
      if (!folder) {
        activate(next);
        setTabs([...tabs, next]);
        if (innerWidth < 780) hidePreview();
      }
    }
    dialog("");
    if (innerWidth < 1020) panel("");
  }
  function remove() {
    map.doc.transact(() => {
      for (const p of Object.keys(files))
        if (target.endsWith("/") ? p.startsWith(target) : p === target) map.delete(p);
    });
    close(target);
    dialog("");
  }
  async function upload(e) {
    try {
      const added = await readFiles([...e.target.files]);
      e.target.value = "";
      if (!Object.keys(added).length)
        throw Error(t("Tidak ada berkas yang didukung", "No supported files"));
      if (Object.keys(added).some((p) => map.has(p)))
        throw Error(
          t(
            "Nama berkas sudah ada. Gunakan proyek kosong.",
            "Duplicate name. Import as a new project.",
          ),
        );
      trust(false);
      store("restricted:" + project.id, true);
      write(map, added);
      dialog("");
    } catch (err) {
      fail(err.message);
    }
  }
  async function cloudCopy() {
    if (copying) return;
    if (pendingCopy.current?.files !== files || pendingCopy.current.name !== project.name) {
      pendingCopy.current = { name: project.name, files, copyId: crypto.randomUUID() };
    }
    setCopying(true);
    fail("");
    try {
      const p = await api("projects", pendingCopy.current, AbortSignal.timeout(30000));
      sync((old) => [p, ...old.filter((item) => item.id !== p.id)]);
      switchTo(p);
    } catch (err) {
      fail(
        err.status === 401
          ? t("Sesi berakhir. Masuk kembali.", "Session expired. Sign in again.")
          : err.status === 507
            ? t(
                "Kuota cloud tidak cukup. Proyek lokal tetap utuh.",
                "Not enough cloud storage. Your local project is unchanged.",
              )
            : err.status === 413 || err.status === 400
              ? t(
                  "Periksa nama berkas dan batas 200 berkas atau 8 MB per permintaan.",
                  "Check file names and the limit of 200 files or 8 MB per request.",
                )
              : t(
                  "Salinan belum terkonfirmasi. Coba lagi tanpa mengubah berkas agar salinan tidak ganda.",
                  "Copy not confirmed. Retry without changing files to avoid a duplicate.",
                ),
      );
    } finally {
      setCopying(false);
    }
  }
  const timeline = (
    <Timeline
      {...{ machine, map, files, t }}
      cloud={!!project.owner}
      copyLocal={async (files) =>
        create(project.name.slice(0, 54) + "-copy", files, null, project.type)
      }
      pause={pauseScripts}
      close={() => dialog("")}
    />
  );
  const entries = [
    ["files", Files],
    ["search", Search],
    ["source", GitBranch],
    ["tools", BugPlay],
    ["extensions", Blocks],
    ["ai", Sparkles],
    ["discussion", MessagesSquare],
  ];
  const hooks = { files, active: path, open, action, t };
  return (
    <>
      <header className={zen ? "topbar zen-active" : "topbar"}>
        <button className="brand" onClick={home} title={t("Dasbor", "Dashboard")}>
          <AresMark />
          <strong>Ares Xcode</strong>
        </button>
        <Icon className="hamb" icon={Menu} title="Menu" onClick={() => action("mobile")} />
        <nav>
          {Object.keys(menus).map((name) => (
            <div className="relative" key={name}>
              <button
                className={menu === name ? "active" : ""}
                onClick={() => popup(menu === name ? "" : name)}
              >
                {name}
              </button>
              {menu === name && (
                <>
                  <button className="shield" aria-label="Esc" onClick={() => popup("")} />
                  <div className="dropdown">
                    {menus[name].map(([label, fn, key]) => (
                      <button
                        key={label}
                        onClick={() => {
                          popup("");
                          fn();
                        }}
                      >
                        {label}
                        <small>{key}</small>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ))}
        </nav>
        <button className="project" onClick={() => action("projects")}>
          <FolderOpen />
          <span className="truncate">{project.name}</span>
          <ChevronDown />
        </button>
        <div className="actions">
          {canRun && (
            <button title="Ctrl + Enter" className="btn primary" onClick={run}>
              <Play fill="currentColor" />
              {mode === "piston" ? "Piston" : t("Jalankan", "Run")}
            </button>
          )}
          <button
            className="btn share"
            title={title.share}
            aria-label={title.share}
            onClick={() => action("share")}
          >
            <Users />
            <span>{t("Bagikan", "Share")}</span>
          </button>
          <Invitations
            {...{ t, user, sync }}
            messages={discussion.unread.size}
            openDiscussion={() => {
              panel("discussion");
              expand(false);
            }}
          />
          <i />
          <button className="account" onClick={() => action("account")} title={title.account}>
            <Avatar user={user} fallback="G" />
            <span>{user?.name || t("Tamu", "Guest")}</span>
            <ChevronDown />
          </button>
        </div>
      </header>
      {(primaryEnding === "mixed" || secondaryEnding === "mixed") && (
        <p role="status" className="px-3 py-2">
          {t(
            "Akhir baris campuran atau CR. Pilih Sunting → Ubah akhir baris sebelum mengetik.",
            "Mixed or CR line endings. Choose Edit → Change line endings before typing.",
          )}
        </p>
      )}
      {draft && (
        <div role="alert" className="flex flex-wrap items-center gap-2 px-3 py-2 bg-[var(--panel)]">
          <span className="flex-1 min-w-48">
            {draft.matched
              ? t(
                  "Draf sama dengan versi tersimpan saat diperiksa. Tidak ada perubahan yang diterapkan. Ekspor atau hapus draf.",
                  "The draft matched the saved version. Nothing was replayed. Export or discard the draft.",
                )
              : draft.conflict
                ? t(
                    "Versi berbeda. Ekspor draf dan bandingkan secara manual.",
                    "Version conflict. Export the draft and compare manually.",
                  )
                : t(
                    "Draf offline ditemukan. Pemulihan memerlukan versi cloud yang sama.",
                    "Offline draft found. Recovery requires an unchanged cloud version.",
                  )}
          </span>
          <button className="btn" onClick={() => download(draft.files, project.name + "-offline")}>
            {t("Ekspor draf", "Export draft")}
          </button>
          {!draft.conflict && (
            <button
              className="btn primary"
              disabled={status !== "online" || pending || replaying}
              onClick={() => {
                pauseScripts();
                draft.apply();
              }}
            >
              {t("Pulihkan draf", "Recover draft")}
            </button>
          )}
          <button
            className="btn"
            disabled={replaying}
            onClick={() => {
              if (confirm(t("Hapus draf offline?", "Delete offline draft?"))) draft.discard();
            }}
          >
            {t("Hapus draf", "Discard draft")}
          </button>
        </div>
      )}
      {draftError && (journalEnabled || draft || status === "offline") && (
        <p role="alert" className="px-3 py-2">
          {t(
            "Draf offline tidak tersedia. Ekspor ZIP sebelum keluar.",
            "Offline draft unavailable. Export ZIP before leaving.",
          )}
        </p>
      )}
      {status === "quota" && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[var(--panel)]"
        >
          <span className="flex-1 min-w-48">
            {t(
              "Batas cloud tercapai. Sinkronisasi berhenti. Ekspor berkas sebelum menutup atau berpindah proyek.",
              "Cloud limit reached. Sync stopped. Export your files before closing or switching projects.",
            )}
          </span>
          <button className="btn" onClick={() => download(files, project.name)}>
            <Download />
            {t("Ekspor ZIP", "Export ZIP")}
          </button>
        </div>
      )}
      <div className="work flex grow min-h-0 relative">
        <aside className="rail column">
          {entries.map(([key, I]) => (
            <Icon
              key={key}
              title={title[key]}
              {...(key === "discussion" && discussion.unread.size > 0
                ? {
                    "data-unread": discussion.unread.size,
                    "aria-description": `${discussion.unread.size} ${t("belum dibaca", "unread")}`,
                  }
                : {})}
              icon={I}
              active={side === key}
              onClick={() => toggleSide(key)}
            />
          ))}
          <div className="grow" />
          <Icon title={title.appearance} icon={Palette} onClick={() => action("appearance")} />
          <Icon title={title.account} icon={CircleUserRound} onClick={() => action("account")} />
          <Icon title={title.settings} icon={Settings} onClick={() => action("settings")} />
        </aside>
        {side && (
          <>
            <button className="dismiss" aria-label="Esc" onClick={() => panel("")} />
            <aside
              className={
                "sidebar column " +
                (side === "files" ? "" : "wide") +
                (side === "source" ? " source-panel" : side === "ai" ? " ai-panel" : "")
              }
            >
              {side === "files" ? (
                <Explorer {...hooks} project={project} collapse={() => panel("")} editor={editor} />
              ) : (
                <div className="paneltitle">
                  {title[side]}
                  <Icon icon={X} title={t("Tutup", "Close")} onClick={() => panel("")} />
                </div>
              )}
              {side === "search" && <SearchFiles {...hooks} />}
              {side === "extensions" && <Extensions {...{ prefs, change, t }} />}
              {side === "tools" && (
                <Suspense fallback={<p role="status">{t("Memuat…", "Loading…")}</p>}>
                  <DeveloperTools
                    {...{ t, editor, map, open, path: code, launch: piston ? sandbox : null }}
                  />
                </Suspense>
              )}
              {side === "discussion" && (
                <Collaboration
                  {...{
                    t,
                    map,
                    awareness,
                    user,
                    project,
                    open,
                    pos,
                    path: code,
                    discussion,
                    sync,
                    memberRevision,
                  }}
                />
              )}
              {side === "source" && <SourceControl {...{ source, files, t, open, action }} />}
              {side === "ai" && (
                <Suspense fallback={<p role="status">{t("Memuat…", "Loading…")}</p>}>
                  <Assistant
                    key={provider.id}
                    profiles={profiles}
                    relayPolicy={relayPolicy}
                    record={machine.record}
                    signedIn={!!user}
                    {...{
                      t,
                      path: code,
                      map,
                      config: provider,
                      inlineStatus: inline?.state,
                      copilotControl,
                      save,
                      chat,
                      remember,
                      chatStorageError,
                      localProject: localChat ? project.id : null,
                      rememberChat: localChat ? rememberChat : null,
                      update: updateChat,
                      pause: pauseScripts,
                    }}
                    review={(item) => {
                      setAiDiff(item);
                      action("aiDiff");
                    }}
                  />
                </Suspense>
              )}
            </aside>
          </>
        )}
        <main className="grow column min-w-0">
          <div className={"split flex grow min-h-0 " + (preview ? "show-preview" : "")} ref={main}>
            <section className="editor column min-w-0 grow">
              <div className="tabs flex">
                <div className="flex overflow-auto grow">
                  {tabs
                    .filter((p) => Object.hasOwn(files, p))
                    .map((p) => (
                      <div
                        draggable
                        onDragStart={() => {
                          dragTab.current = p;
                        }}
                        onDragEnd={() => {
                          dragTab.current = null;
                        }}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          reorder(p);
                        }}
                        className={"filetab " + (p === path ? "current" : "")}
                        key={p}
                      >
                        <button onClick={() => open(p)} title={p}>
                          <FileIcon path={p} />
                          {basename(p)}
                          {dirty?.has(p) && (
                            <CloudUpload
                              aria-label={t("Berkas belum tersinkron", "File sync pending")}
                            />
                          )}
                        </button>
                        <Icon
                          icon={pinned.includes(p) ? PinOff : Pin}
                          className={pinned.includes(p) ? "pinned" : ""}
                          title={
                            (pinned.includes(p) ? t("Lepas ", "Unpin ") : t("Sematkan ", "Pin ")) +
                            p
                          }
                          onClick={() => pinTab(p)}
                        />
                        {!pinned.includes(p) && (
                          <Icon
                            icon={X}
                            title={t("Tutup ", "Close ") + p}
                            onClick={() => close(p)}
                          />
                        )}
                      </div>
                    ))}
                </div>
                <Icon
                  icon={stacked ? Rows2 : Columns2}
                  active={!!second}
                  title={t("Bagi editor", "Split editor")}
                  onClick={() => splitEditor(innerWidth < 780)}
                />
                {canPreview && (
                  <Icon
                    icon={PanelRight}
                    title={t("Pratinjau", "Toggle preview")}
                    active={preview}
                    onClick={() => (preview ? hidePreview() : run())}
                  />
                )}
              </div>
              <div className={"editor-panes " + (stacked ? "stacked" : "")}>
                <section className="column min-w-0 grow" style={{ flexBasis: 0 }}>
                  {path ? (
                    <>
                      <div className="crumb">
                        <button onClick={() => toggleSide("files")}>{project.name}</button>
                        {path.split("/").map((p, i) => (
                          <span key={i}>
                            <ChevronRight />
                            {p === basename(path) && <FileIcon path={path} />} {p}
                          </span>
                        ))}
                      </div>
                      {image(path) ? (
                        <img
                          className="min-h-0 object-contain p-6"
                          src={asset(files[path])}
                          alt={path}
                        />
                      ) : (
                        <Suspense
                          fallback={
                            <EditorSkeleton label={t("Memuat editor…", "Loading editor…")} />
                          }
                        >
                          <Editor
                            history={primaryHistory}
                            onInline={setInline}
                            ending={primaryEnding}
                            onFocus={rememberFocus}
                            {...{
                              path,
                              text: map.get(path),
                              awareness: project.owner ? awareness : null,
                              editor,
                              prefs,
                              position,
                              jump,
                              provider: completionProvider,
                            }}
                          />
                        </Suspense>
                      )}
                    </>
                  ) : (
                    <div className="m-auto stack">
                      <button className="btn" onClick={() => action("quick")}>
                        <FolderOpen />
                        {title.quick} <kbd>Ctrl P</kbd>
                      </button>
                      <button className="btn" onClick={() => action("file")}>
                        <Plus />
                        {title.file}
                      </button>
                    </div>
                  )}
                  {code && <MobileKeys editor={editor} />}
                </section>
                {second && map.has(second) && (
                  <>
                    <input
                      className="split-size"
                      type="range"
                      min={25}
                      max={75}
                      value={ratio}
                      aria-label={t("Ukuran panel", "Pane size")}
                      onChange={(e) => divide(Number(e.target.value))}
                      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                      onPointerMove={(e) => {
                        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                        const rect = e.currentTarget.parentElement.getBoundingClientRect();
                        divide(
                          Math.min(
                            75,
                            Math.max(
                              25,
                              100 *
                                (stacked
                                  ? (rect.bottom - e.clientY) / rect.height
                                  : (rect.right - e.clientX) / rect.width),
                            ),
                          ),
                        );
                      }}
                    />
                    <section
                      style={{ flexBasis: ratio + "%" }}
                      className="column min-w-0"
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (textFiles(files).includes(dragTab.current)) split(dragTab.current);
                      }}
                    >
                      <div className="crumb">
                        <select
                          className="grow min-w-0"
                          aria-label={t("Berkas kedua", "Second file")}
                          value={second}
                          onChange={(e) => split(e.target.value)}
                        >
                          {textFiles(files).map((p) => (
                            <option key={p}>{p}</option>
                          ))}
                        </select>
                        <Icon
                          icon={stacked ? Columns2 : Rows2}
                          title={t("Ubah arah", "Flip split")}
                          onClick={() => stack(!stacked)}
                        />
                        <Icon icon={X} title={t("Tutup", "Close")} onClick={() => split(null)} />
                      </div>
                      <Suspense
                        fallback={<EditorSkeleton label={t("Memuat editor…", "Loading editor…")} />}
                      >
                        <Editor
                          history={secondaryHistory}
                          provider={completionProvider}
                          onInline={setInline}
                          ending={secondaryEnding}
                          onFocus={rememberFocus}
                          path={second}
                          text={map.get(second)}
                          awareness={project.owner ? awareness : null}
                          editor={secondary}
                          prefs={prefs}
                          position={() => {}}
                          secondary
                        />
                      </Suspense>
                      <MobileKeys editor={secondary} />
                    </section>
                  </>
                )}
              </div>
              {zen && (
                <button className="zen-exit btn" onClick={() => setZen(false)}>
                  Esc · Zen
                </button>
              )}
            </section>
            {preview && (
              <>
                <div
                  className="divider"
                  onPointerDown={(e) => {
                    drag.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onLostPointerCapture={() => (drag.current = false)}
                  onPointerMove={(e) => {
                    if (drag.current) {
                      const rect = main.current.getBoundingClientRect();
                      resize(
                        Math.min(65, Math.max(32, ((rect.right - e.clientX) * 100) / rect.width)),
                      );
                    }
                  }}
                />
                <div className="preview-slot" style={{ width: width ? `${width}%` : undefined }}>
                  <Preview
                    scriptRun={mode === "javascript" ? scriptRun : null}
                    {...{ t, files, entry, setEntry, version, full, allow }}
                    trust={() => action("trust")}
                    report={(level, text) => {
                      setOutput((old) => [...old, { level, text }].slice(-100));
                      if (level === "error") setErrors((old) => [...old, text].slice(-20));
                    }}
                    close={hidePreview}
                    expand={() => expand(!full)}
                  />
                </div>
              </>
            )}
          </div>
          {terminal && (
            <div className={"terminal-slot " + (big ? "large" : "")}>
              <Terminal
                canPreview={canPreview}
                piston={piston}
                runtimes={runtimes}
                {...{
                  user,
                  path: code,
                  files,
                  open,
                  run,
                  t,
                  project,
                  errors,
                  output,
                  clearOutput,
                  version,
                  tab: tab === 3 && !piston ? 0 : tab,
                  setTab: bottom,
                  big,
                }}
                close={() => dock(false)}
                expand={() => maximize(!big)}
              />
            </div>
          )}
        </main>
      </div>
      <footer className="statusbar">
        <button title={title.source} onClick={() => toggleSide("source")}>
          <GitBranch />
          {source.git?.branch || t("Lokal", "Local")}
        </button>
        {canRun && (
          <button
            onClick={() => {
              bottom(2);
              dock(true);
            }}
          >
            <CircleX />
            {errors.length} <TriangleAlert />
            {output.filter((item) => item.level === "warn").length}
          </button>
        )}
        <button onClick={() => action("projects")}>
          {["offline", "revoked", "quota"].includes(status) ? (
            <WifiOff />
          ) : pending ? (
            <CloudUpload />
          ) : (
            <Check />
          )}
          {
            {
              local: t("Tersimpan lokal", "Saved locally"),
              memory: t("Sesi saja", "Session only"),
              offline: draftSaved
                ? t("Offline · Draf terenkripsi", "Offline · Draft encrypted")
                : "Offline",
              quota: t("Kuota penuh", "Quota reached"),
              revoked: t("Akses berakhir", "Access ended"),
              online: `Online · ${people?.length || 1} · ${pending ? t("Menunggu simpan", "Pending") : t("Tersimpan", "Saved") + " v" + revision}`,
            }[status]
          }
        </button>
        <div className="grow" />
        {completionProvider.inline && completionProvider.model && (code || second) && (
          <button
            className="inline-status"
            data-state={inline?.state}
            title={`${t("Minta saran AI", "Request AI suggestion")} (Alt+\\) · ${completionProvider.inlineModel || completionProvider.model}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const { ed } = focusedEditor();
              ed?.focus();
              ed?.getAction("ares.inline")?.run();
            }}
          >
            <Sparkles />
            <span aria-live="polite">{inlineLabel(inline?.state, t)}</span>
          </button>
        )}
        <span>
          Ln {pos.lineNumber}, Col {pos.column}
        </span>
        <button onClick={() => action("timer")}>
          {timer.active ? timer.label : t("Fokus", "Focus")}
        </button>
        <span>{t("Spasi", "Spaces")}: 2</span>
        {code && (
          <span>
            <button title={title.encoding} onClick={() => action("encoding")}>
              {primaryEnding === "mixed" ? t("Campuran", "Mixed") : primaryEnding} · UTF-8
            </button>
          </span>
        )}
        <button
          className="status-language"
          title={canRun ? language.name : t("Edit saja", "Edit only")}
          onClick={() => action("quick")}
        >
          <LanguageLogo name={language.name} />
          {language.name}
        </button>
        {canRun && (
          <Icon
            title="Terminal"
            icon={SquareTerminal}
            active={terminal}
            onClick={() => dock(!terminal)}
          />
        )}
        {canPreview && (
          <Icon
            icon={PanelRight}
            title={t("Pratinjau", "Toggle preview")}
            onClick={() => (preview ? hidePreview() : run())}
          />
        )}
      </footer>
      {modal && (
        <Modal
          title={title[modal]}
          close={() => {
            if (!converting && !copying && (!["push", "sync"].includes(modal) || !source.busy))
              dialog("");
          }}
          locked={converting || copying || (["push", "sync"].includes(modal) && source.busy)}
        >
          {modal === "importGit" && <GitImport {...{ t, create, user }} />}
          {modal === "endings" && (
            <div className="stack">
              <b className="break-all">{target}</b>
              <p>
                {t(
                  "Simpan versi lalu ubah akhir baris di berkas ini.",
                  "Save a checkpoint and change line endings in this file.",
                )}
              </p>
              {["LF", "CRLF"].map((ending) => (
                <button
                  className="btn"
                  key={ending}
                  disabled={
                    converting ||
                    !files[target] ||
                    lineEnding(files[target]) === ending ||
                    !/[\r\n]/.test(files[target]) ||
                    (project.owner && (status !== "online" || pending))
                  }
                  onClick={() => changeEndings(ending)}
                >
                  {t("Ubah ke ", "Convert to ")}
                  {ending}
                </button>
              ))}
              {machine.error && <p role="alert">{machine.error}</p>}
            </div>
          )}
          {modal === "encoding" && code && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const { encoding, eol } = Object.fromEntries(new FormData(e.currentTarget));
                const link = document.createElement("a");
                link.href = URL.createObjectURL(new Blob([encodeText(files[code], encoding, eol)]));
                link.download = basename(code);
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href), 5000);
                dialog("");
              }}
            >
              <b className="break-all">{code}</b>
              <p>{t("Hanya mengubah salinan unduhan.", "Only the downloaded copy changes.")}</p>
              <label>
                {t("Enkode", "Encoding")}
                <select name="encoding">
                  <option value="utf8">UTF-8</option>
                  <option value="bom">UTF-8 BOM</option>
                  <option value="utf16le">UTF-16 LE BOM</option>
                </select>
              </label>
              <label>
                {t("Akhir baris", "Line endings")}
                <select name="eol">
                  <option value="keep">{t("Pertahankan", "Preserve")}</option>
                  <option>LF</option>
                  <option>CRLF</option>
                </select>
              </label>
              <button className="btn primary">
                <Download />
                {t("Unduh", "Download")}
              </button>
            </form>
          )}
          {modal === "push" && <PushDialog {...{ t, source }} close={() => dialog("")} />}
          {modal === "diff" && (
            <Suspense fallback="…">
              <Diff path={target} before={source.git.base[target]} after={files[target]} />
            </Suspense>
          )}
          {modal === "sync" && (
            <SyncDialog
              {...{ source, t, map, files }}
              mode={target}
              onApply={pauseScripts}
              close={() => dialog("")}
            />
          )}
          {modal === "inlineEdit" && (
            <InlineEdit
              record={machine.record}
              {...{ t, selection, map, provider }}
              pause={pauseScripts}
              close={() => dialog("")}
            />
          )}
          {modal === "aiDiff" && (
            <Suspense fallback="…">
              <Diff path={aiDiff.path} before={aiDiff.original} after={aiDiff.text} />
            </Suspense>
          )}
          {modal === "commands" && <Commands menus={menus} t={t} close={() => dialog("")} />}
          {modal === "quick" && <SearchFiles quick {...hooks} />}
          {modal === "format" && <p role="alert">{formatError}</p>}
          {modal === "replace" && <ReplaceDialog {...{ files, map, t }} pause={pauseScripts} />}
          {modal === "history" && timeline}
          {modal === "mobile" &&
            Object.values(menus)
              .flat()
              .map(([label, fn]) => (
                <button
                  key={label}
                  className="listbutton"
                  onClick={() => {
                    dialog("");
                    fn();
                  }}
                >
                  {label}
                </button>
              ))}
          {modal === "help" && (
            <div className="stack">
              <p>
                {t(
                  "Pengeditan lokal disimpan otomatis di browser. Gunakan Terminal → help untuk perintah lokal.",
                  "Local edits are saved in your browser. Type help in Terminal for local commands.",
                )}
              </p>
              {Object.values(menus)
                .flat()
                .filter((a) => a[2])
                .map(([label, , key]) => (
                  <div className="flex justify-between" key={key}>
                    {label}
                    <kbd>{key}</kbd>
                  </div>
                ))}
            </div>
          )}
          {modal === "appearance" && <Appearance {...{ prefs, change, wallpaper, t }} />}
          {modal === "timer" && <FocusControls {...{ timer, t }} />}
          {modal === "settings" && (
            <div className="stack">
              {!project.owner && !safeMode && (
                <label className="checkrow">
                  <input
                    type="checkbox"
                    checked={!!localSettings}
                    onChange={(e) => saveScope(e.target.checked ? portableSettings(prefs) : null)}
                  />
                  {t(
                    "Pengaturan editor khusus proyek ini",
                    "Separate editor settings for this project",
                  )}
                </label>
              )}
              {project.owner && (
                <label className="checkrow">
                  <input
                    type="checkbox"
                    disabled={!journal || !!draft || pending || status !== "online"}
                    checked={!!journalEnabled}
                    onChange={(e) => journal.toggle(e.target.checked)}
                  />
                  {t(
                    "Simpan edit offline terenkripsi selama proyek ini terbuka. Pulihkan sebelum keluar dari akun.",
                    "Encrypt offline edits while this project is open. Recover before signing out.",
                  )}
                </label>
              )}
              {draftError && (
                <small role="alert">
                  {t(
                    "Tutup tab proyek lain dan periksa penyimpanan browser.",
                    "Close other project tabs and check browser storage.",
                  )}
                </small>
              )}
              <EditorSettings
                {...{ prefs, t, change, zoom }}
                appearance={title.appearance}
                open={() => action("appearance")}
              />
              <button
                className="btn"
                onClick={() => {
                  dialog("");
                  panel("ai");
                }}
              >
                <Sparkles />
                Ares AI
              </button>
            </div>
          )}
          {modal === "projects" && (
            <>
              {status === "revoked" && (
                <p role="alert">
                  {t(
                    "Akses cloud berakhir. Perubahan tidak tersimpan. Ekspor ZIP sebelum berpindah proyek.",
                    "Cloud access ended. Changes are not saved. Export a ZIP before switching projects.",
                  )}
                </p>
              )}
              {[projects, remote].map(
                (group, i) =>
                  group.length > 0 && (
                    <section key={i}>
                      <h4>{i ? "Cloud" : t("Browser ini", "This browser")}</h4>
                      {group.map((p) => (
                        <button
                          className="listbutton"
                          key={p.id}
                          onClick={() => {
                            switchTo(p);
                            dialog("");
                          }}
                        >
                          {p.owner ? <CloudUpload /> : <Folder />}
                          {p.name}
                          {project.id === p.id && <Check />}
                        </button>
                      ))}
                    </section>
                  ),
              )}
              <div className="stack mt-4">
                <button className="btn primary" onClick={() => action("new")}>
                  <Plus />
                  {title.new}
                </button>
                {!project.owner && (
                  <button className="btn" onClick={() => action("project")}>
                    <Pencil />
                    {title.project}
                  </button>
                )}
                <button className="btn" onClick={() => action("upload")}>
                  <Upload />
                  {title.upload}
                </button>
                <button className="btn" onClick={() => action("importGit")}>
                  <GitBranch />
                  {title.importGit}
                </button>
                <button className="btn" onClick={() => download(files, project.name)}>
                  <Download />
                  {t("Ekspor ZIP", "Export ZIP")}
                </button>
              </div>
            </>
          )}
          {modal === "upload" && (
            <div className="stack">
              <button className="btn" onClick={() => action("importGit")}>
                <GitBranch />
                {title.importGit}
              </button>
              <p>
                {t(
                  "Berkas teks, gambar atau ZIP. Maksimal 5 MB dan 200 berkas.",
                  "Text, images or ZIP. Maximum 5 MB and 200 files.",
                )}
              </p>
              <label>
                {t("Tambahkan ke proyek ini", "Add to this project")}
                <input type="file" multiple onChange={upload} />
              </label>
              <label>
                {t("Impor sebagai proyek baru", "Import as new project")}
                <input
                  type="file"
                  multiple
                  onChange={async (e) => {
                    try {
                      const selection = [...e.target.files];
                      const data = await readFiles(selection);
                      if (!Object.keys(data).length) throw Error("No files");
                      create(selection[0].name.replace(/\.zip$/i, ""), data);
                    } catch (err) {
                      fail(err.message);
                    }
                  }}
                />
              </label>
            </div>
          )}
          {modal === "manage" && (
            <>
              {target.endsWith("/") && (
                <>
                  <button className="listbutton" onClick={() => action("file", target)}>
                    <FilePlus2 />
                    {title.file}
                  </button>
                  <button className="listbutton" onClick={() => action("folder", target)}>
                    <FolderPlus />
                    {title.folder}
                  </button>
                </>
              )}
              <button className="listbutton" onClick={() => action("rename", target)}>
                <Pencil />
                {title.rename}
              </button>
              <button className="listbutton danger" onClick={() => action("delete", target)}>
                <Trash2 />
                {title.delete}
              </button>
            </>
          )}
          {modal === "delete" && (
            <div className="stack">
              <p>
                {t("Hapus permanen", "Permanently delete")} {target}?
              </p>
              <button className="btn danger" onClick={remove}>
                {title.delete}
              </button>
            </div>
          )}
          {modal === "new" && <NewProject {...{ t, create, runtimes }} />}
          {["file", "folder", "rename", "project"].includes(modal) && (
            <form className="stack" onSubmit={submit}>
              <label>
                {t("Nama", "Name")}
                <input
                  autoFocus
                  data-dialog-focus
                  name="nameInput"
                  required
                  defaultValue={
                    modal === "project"
                      ? project.name
                      : modal === "rename"
                        ? target.replace(/\/$/, "")
                        : target
                  }
                  placeholder={modal === "file" ? "src/main.js" : ""}
                />
              </label>
              <button className="btn primary">{t("Simpan", "Save")}</button>
            </form>
          )}
          {modal === "account" &&
            (user ? <Account {...{ user, login, t }} /> : <Login t={t} done={() => dialog("")} />)}
          {modal === "trust" && (
            <div className="stack">
              <p>
                {t(
                  "Kode JavaScript akan berjalan di iframe terisolasi. Hanya lanjutkan jika kamu mengenali sumber kode.",
                  "JavaScript will run inside an isolated frame. Only continue if you trust the code and its collaborators.",
                )}
              </p>
              <button
                className="btn primary"
                onClick={() => {
                  trust(true);
                  dialog("");
                }}
              >
                {t("Jalankan JavaScript", "Enable JavaScript")}
              </button>
            </div>
          )}
          {modal === "share" && (
            <div className="stack">
              <h3>{project.name}</h3>
              <button className="btn" onClick={() => download(files, project.name)}>
                <Download />
                {t("Bagikan sebagai ZIP", "Share as ZIP")}
              </button>
              {!user ? (
                <>
                  <p>
                    {t(
                      "Masuk untuk menyinkronkan proyek dan mengundang editor.",
                      "Sign in to sync this project and invite editors.",
                    )}
                  </p>
                  <button className="btn primary" onClick={() => action("account")}>
                    {title.account}
                  </button>
                </>
              ) : !project.owner ? (
                <>
                  <p>
                    {t(
                      "Hanya berkas proyek yang disalin. Proyek asli tetap di browser ini.",
                      "Only project files are copied. The original stays in this browser.",
                    )}
                  </p>
                  <button
                    className="btn primary"
                    onClick={cloudCopy}
                    disabled={copying}
                    aria-busy={copying}
                  >
                    <CloudUpload />
                    {copying ? t("Menyalin…", "Copying…") : t("Salin ke cloud", "Copy to cloud")}
                  </button>
                </>
              ) : (
                <>
                  <p>Online: {people?.join(", ")}</p>
                  {(project.owner === user.id || project.role === "admin") && (
                    <ProjectAccess
                      {...{ project, user, t }}
                      revision={memberRevision}
                      changed={refreshMembers}
                    />
                  )}
                </>
              )}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </>
  );
}
