import { StarterPreview, isStarter } from "../projects/Samples";
import { useEffect, useLayoutEffect, useRef, useState, lazy, Suspense } from "react";
const WorkspaceTerminal = lazy(() => import("./Terminals"));
const Interactive = lazy(() =>
  import("./Terminals").then(({ Interactive }) => ({ default: Interactive })),
);
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Monitor,
  Smartphone,
  RotateCw,
  X,
  Globe,
  Trash2,
  Plus,
  SquareTerminal,
  LockKeyhole,
} from "lucide-react";
import { api, cloud } from "../projects/workspace";
import { Icon } from "../ui/Controls";
import { renderPage, textFiles } from "../projects/files";
import { canUsePiston } from "../editor/Languages";
import { sendable } from "../ai/agent";

export function Preview({
  scriptRun,
  files,
  entry,
  setEntry,
  version,
  close,
  t,
  full,
  expand,
  allow,
  trust,
  report,
}) {
  const [phone, setPhone] = useState(false),
    [refresh, reload] = useState(0);
  const [page, setPage] = useState(null);
  const iframe = useRef(),
    channel = useRef(crypto.randomUUID());
  const pages = Object.keys(files).filter((p) => /\.html?$/i.test(p));
  const path = scriptRun?.path ?? (pages.includes(entry) ? entry : pages[0]);
  useEffect(() => {
    function render() {
      const html = scriptRun
        ? renderScript(scriptRun, allow, channel.current)
        : renderPage(files, path, allow, channel.current);
      setPage({ html, allow, id: crypto.randomUUID() });
    }
    if (!path) return;
    if (scriptRun) return render();
    const timeout = setTimeout(render, 180);
    return () => clearTimeout(timeout);
  }, [scriptRun ? null : files, path, allow, refresh, version, scriptRun]);
  useLayoutEffect(() => {
    let sent = false,
      remaining = 100;
    const onMessage = (e) => {
      if (!iframe.current || e.source !== iframe.current.contentWindow) return;
      if (page?.allow && !sent && e.origin === "null" && e.data === "ares:preview" && e.ports[0]) {
        sent = true;
        e.ports[0].postMessage(page.html);
        e.ports[0].close();
        return;
      }
      if (
        sent &&
        e.origin === "null" &&
        e.data?.channel === channel.current &&
        typeof e.data.text === "string" &&
        ["log", "info", "warn", "error"].includes(e.data.level) &&
        remaining-- > 0
      )
        report(e.data.level, e.data.text.slice(0, 1000));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [page]);
  return (
    <section className={"preview column " + (full ? "expanded" : "")}>
      <div className="panelbar">
        <Globe className="purple" />
        <strong>{scriptRun ? "JavaScript" : t("Pratinjau", "Live Preview")}</strong>
        <span className="green-dot" />
        <div className="grow" />
        <Icon
          title={t("Desktop", "Desktop")}
          icon={Monitor}
          active={!phone}
          onClick={() => setPhone(false)}
        />
        <Icon
          title={t("Ponsel", "Mobile")}
          icon={Smartphone}
          active={phone}
          onClick={() => setPhone(true)}
        />
        <i />
        <Icon
          icon={full ? Minimize2 : Maximize2}
          title={t("Perbesar / perkecil", "Toggle full screen")}
          onClick={expand}
        />
        <Icon title={t("Tutup", "Close preview")} icon={X} onClick={close} />
      </div>
      <div className="address">
        <Icon
          icon={RotateCw}
          title={t("Muat ulang", "Refresh")}
          onClick={() => reload(refresh + 1)}
        />
        <label>
          <LockKeyhole />
          <span className="truncate">preview://local/{path}</span>
          {pages.length > 1 && (
            <>
              <ChevronDown />
              <select aria-label="HTML" value={path} onChange={(e) => setEntry(e.target.value)}>
                {pages.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </>
          )}
        </label>
      </div>
      {!allow && (
        <button className="safe" onClick={trust}>
          {t(
            "JavaScript dijeda. Aktifkan untuk proyek tepercaya.",
            "Scripts paused. Enable only if you trust this project.",
          )}
        </button>
      )}
      {allow && isStarter(files, path) ? (
        <StarterPreview phone={phone} key={refresh + "-" + version} />
      ) : path && page?.allow === allow ? (
        <iframe
          key={page.id}
          title={t("Pratinjau proyek", "Project preview")}
          ref={iframe}
          sandbox={allow ? "allow-scripts" : ""}
          src={allow ? "/preview.html" : undefined}
          srcDoc={allow ? undefined : page.html}
          className={phone ? "phone" : ""}
        />
      ) : !path ? (
        <p className="m-auto">
          {t("Buat index.html untuk pratinjau.", "Create index.html to preview.")}
        </p>
      ) : null}
    </section>
  );
}

// Run only the explicitly selected snapshot, inside the same restricted iframe as HTML.
function renderScript({ path, content }, allow, channel) {
  const bridge = `(() => {
    const out = document.getElementById('output');
    function print(...args) {
      if (out.textContent.length >= 64000) return;
      out.append(document.createTextNode(args.map(String).join(' ').slice(0,4000)+'\\n'));
    }
    for(const level of ['log','info','warn','error']){
      const prior=console[level];
      console[level]=(...args)=>{prior(...args);print(...args)};
    }
    addEventListener('error',e=>print(e.message));
    addEventListener('unhandledrejection',e=>print(e.reason));
  })();`;
  const html = `<style>body{background:#15161c;color:#e6e8f4}pre{font:14px/1.6 monospace;white-space:pre-wrap;overflow-wrap:anywhere}</style>
    <pre id="output"></pre><script>${bridge}</script><script ${/\.mjs$/i.test(path) ? 'type="module"' : ""} src="entry.js"></script>`;
  return renderPage(
    { "index.html": html, "entry.js": content.replace(/<\/script/gi, "<\\/script") },
    "index.html",
    allow,
    channel,
  );
}

export function Terminal({
  piston,
  runtimes,
  canPreview,
  user,
  path,
  files,
  open,
  run,
  close,
  t,
  project,
  errors,
  output,
  clearOutput,
  version,
  tab,
  setTab,
  big,
  expand,
}) {
  const [log, setLog] = useState([]),
    [history, commands] = useState([]),
    [index, setIndex] = useState(0);
  const input = useRef(),
    out = useRef();
  const prompt = (
    <>
      <b className="mint">➜</b> <b className="blue">{project.name}</b>{" "}
    </>
  );
  const start =
    canPreview && version ? (
      <>
        <div>{prompt} ares dev</div>
        <div className="mt-2">
          <b className="purple">ARES</b> <span className="muted">v1.0.0</span> &nbsp;{" "}
          <span className="mint">{t("pratinjau siap", "preview ready")}</span>
        </div>
        <div className="mb-2">
          {" "}
          <span className="mint">➜</span> &nbsp;Local: &nbsp;{" "}
          <button className="blue underline" onClick={run}>
            preview://local/
          </button>
        </div>
      </>
    ) : (
      <div className="mb-2 muted">
        {t("Terminal lokal · ketik help untuk bantuan", "Local terminal · type help for commands")}
      </div>
    );
  useEffect(() => {
    if (version && canPreview) setLog((l) => [...l, start]);
  }, [version]);
  useEffect(() => {
    if (out.current) out.current.scrollTop = out.current.scrollHeight;
  }, [log, tab]);
  async function submit(e) {
    e.preventDefault();
    const line = input.current.value.trim(),
      [cmd, ...rest] = line.split(" "),
      path = rest.join(" ");
    input.current.value = "";
    commands([...history, line]);
    setIndex(history.length + 1);
    if (cmd === "clear") return setLog([null]);
    let value = "";
    if (cmd === "help")
      value =
        t("Terminal lokal, bukan shell server. ", "Local terminal, not a server shell. ") +
        "ls, cat <file>, open <file>, pwd, echo, clear, ares dev, run <file> (Piston), help";
    else if (cmd === "ls") value = Object.keys(files).join("   ");
    else if (cmd === "echo") value = path;
    else if (cmd === "run" && path) {
      if (!cloud || !user)
        value = t(
          "Butuh akun dan sandbox Piston.",
          "Requires an account and configured Piston sandbox.",
        );
      else if (!textFiles(files).includes(path)) value = t("Berkas tidak ada", "File not found");
      else if (!sendable(path) || !canUsePiston(path, runtimes, files[path]))
        value = t("Runtime Piston tidak tersedia.", "No Piston runtime available.");
      else {
        setLog((l) => [
          ...l,
          <>
            {prompt}
            {line} ...
          </>,
        ]);
        try {
          value = (await api("run", { name: path.split("/").pop(), content: files[path] })).output;
        } catch (err) {
          value = err.message;
        }
        return setLog((l) => [...l, value]);
      }
    } else if (cmd === "pwd") value = "/" + project.name;
    else if (["cat", "open"].includes(cmd)) {
      if (!textFiles(files).includes(path)) value = t("Berkas tidak ada", "File not found");
      else if (cmd === "cat") value = files[path];
      else open(path);
    } else if (["ares dev", "run", "npm run dev"].includes(line)) return run();
    else if (cmd)
      value = t("Perintah lokal tidak tersedia. Ketik help.", "Unknown local command. Type help.");
    setLog((l) => [
      ...l,
      <>
        {prompt}
        {line}
        <div>{value}</div>
      </>,
    ]);
  }
  return (
    <section className="terminal column">
      <div className="bottomtabs">
        {["Terminal", t("Keluaran", "Output"), t("Masalah", "Problems"), "Piston", "Workspace"].map(
          (name, i) =>
            (i !== 3 || piston) &&
            (i !== 4 || (project.owner && user)) && (
              <button key={name} onClick={() => setTab(i)} className={tab === i ? "on" : ""}>
                {name}
                {i === 2 && !!errors.length && ` (${errors.length})`}
              </button>
            ),
        )}
        <div className="grow" />
        <span className="shell">
          <SquareTerminal /> ares
        </span>
        <Icon
          icon={Plus}
          title={t("Sesi baru", "New session")}
          onClick={() => {
            commands([]);
            setIndex(0);
            setLog([]);
            setTab(0);
            input.current?.focus();
          }}
        />
        <Icon
          title={t("Bersihkan", "Clear terminal")}
          icon={Trash2}
          onClick={() => (tab === 1 || tab === 2 ? clearOutput() : setLog([null]))}
        />
        <Icon
          title={t("Ubah ukuran", "Resize panel")}
          icon={big ? ChevronDown : ChevronUp}
          onClick={expand}
        />
        <Icon icon={X} title={t("Tutup", "Close panel")} onClick={close} />
      </div>
      {tab === 4 ? (
        <Suspense fallback="…">
          <WorkspaceTerminal {...{ project, user, t }} />
        </Suspense>
      ) : tab === 3 && piston ? (
        <Suspense fallback="…">
          <Interactive {...{ path, files, user, t }} bash={runtimes.includes("bash")} />
        </Suspense>
      ) : (
        <div ref={out} className="output" onClick={() => input.current?.focus()}>
          {tab === 2 ? (
            errors.length ? (
              errors.map((err, i) => <div key={i}>{err}</div>)
            ) : (
              t("Tidak ada masalah pratinjau.", "No preview errors.")
            )
          ) : tab === 1 ? (
            output.length ? (
              output.map(({ level, text }, i) => (
                <div className="break-all" key={i}>
                  [{level}] {text}
                </div>
              ))
            ) : (
              start
            )
          ) : (
            <>
              {!log.length && start}
              {log.map((node, i) => (
                <div key={i}>{node}</div>
              ))}
              <form className="flex items-center gap-2" onSubmit={submit}>
                {prompt}
                <input
                  ref={input}
                  spellCheck="false"
                  aria-label="Terminal"
                  autoComplete="off"
                  onKeyDown={(e) => {
                    if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                      e.preventDefault();
                      const next = Math.min(
                        history.length,
                        Math.max(0, index + (e.key === "ArrowUp" ? -1 : 1)),
                      );
                      setIndex(next);
                      e.target.value = history[next] || "";
                    }
                  }}
                />
              </form>
            </>
          )}
        </div>
      )}
    </section>
  );
}
