import { useEffect, useRef, useState } from "react";
import { channel, languageClient } from "./protocols";
import { sendable } from "../ai/agent";

export default function DeveloperTools({ t, editor, path, launch, map, open }) {
  const [extra, select] = useState([]),
    [definition, setDefinition] = useState(null);
  const [message, status] = useState(""),
    [type, choose] = useState("lsp"),
    [busy, loading] = useState(false),
    [connected, mark] = useState(false);
  const [diagnostics, markers] = useState([]),
    [stack, frames] = useState([]),
    [variables, values] = useState([]),
    [paused, pause] = useState(false),
    [lines, breakpoints] = useState([]);
  const ref = useRef(),
    stop = useRef(),
    thread = useRef(1),
    generation = useRef(0);
  useEffect(() => {
    select([]);
    setDefinition(null);
    mark(false);
    markers([]);
    frames([]);
    values([]);
    pause(false);
    breakpoints([]);
    status("");
    loading(false);
    return () => {
      generation.current++;
      stop.current?.();
      stop.current = null;
    };
  }, [path, type]);
  const source = { path: "/workspace/" + path, name: path?.split("/").pop() };
  const fail = (error) => status(error.message);
  const setPoints = (points) =>
    ref.current.request("setBreakpoints", {
      source,
      breakpoints: points.map((line) => ({ line })),
    });
  async function locals(frame) {
    const scopes = await ref.current.request("scopes", { frameId: frame.id });
    const scope = scopes.scopes.find((s) => !s.expensive);
    if (scope)
      values(
        (
          await ref.current.request("variables", { variablesReference: scope.variablesReference })
        ).variables.slice(0, 60),
      );
    if (frame.source?.path === source.path) {
      editor.current?.revealLineInCenter(frame.line);
      editor.current?.setPosition({ lineNumber: frame.line, column: frame.column || 1 });
    }
  }
  async function attach(url, closed) {
    const debug = channel(
      url,
      true,
      (event, body) => {
        if (event === "initialized")
          setPoints(lines)
            .then(() => debug.request("configurationDone"))
            .catch(fail);
        if (event === "continued") {
          pause(false);
          frames([]);
          values([]);
        }
        if (event === "terminated") debug.close();
        if (event === "stopped") {
          pause(true);
          thread.current = body.threadId || 1;
          debug
            .request("stackTrace", { threadId: thread.current, levels: 24 })
            .then(({ stackFrames }) => {
              frames(stackFrames);
              if (stackFrames.length) return locals(stackFrames[0]);
            })
            .catch(fail);
        }
      },
      closed,
    );
    ref.current = debug;
    stop.current = debug.close;
    await debug.ready;
    await debug.request("initialize", {
      adapterID: "ares",
      clientID: "ares",
      linesStartAt1: true,
      columnsStartAt1: true,
      pathFormat: "path",
      supportsRunInTerminalRequest: false,
    });
    await debug.request("attach", {});
  }
  async function connect(e) {
    e.preventDefault();
    const url = e.currentTarget.elements.url.value,
      run = ++generation.current;
    if (connected) {
      stop.current?.();
      mark(false);
      markers([]);
      setDefinition(null);
    }
    const closed = () => {
      if (run === generation.current) {
        mark(false);
        pause(false);
        markers([]);
        setDefinition(null);
        status(t("Terputus", "Disconnected"));
      }
    };
    loading(true);
    status("");
    try {
      if (type === "lsp") {
        const monaco = await import("monaco-editor");
        if (run !== generation.current) return;
        const model = editor.current?.getModel();
        if (!model) throw Error(t("Editor belum siap", "Editor not ready"));
        const close = await languageClient({
          url,
          model,
          monaco,
          closed,
          markers: (rows) => {
            if (run === generation.current) markers(rows);
          },
          map,
          extra: extra.filter((p) => sendable(p) && map.has(p)),
          navigate: open,
          ready: (go) => {
            if (run === generation.current) setDefinition(() => go);
          },
        });
        if (run !== generation.current) {
          close();
          return;
        }
        stop.current = close;
      } else await attach(url, closed);
      if (run === generation.current) mark(true);
    } catch (err) {
      if (run === generation.current) {
        stop.current?.();
        fail(err);
      }
    } finally {
      if (run === generation.current) loading(false);
    }
  }
  function toggleLine() {
    const n = editor.current?.getPosition()?.lineNumber;
    if (!n) return;
    const next = lines.includes(n) ? lines.filter((l) => l !== n) : [...lines, n];
    breakpoints(next);
    if (connected) setPoints(next).catch(fail);
  }
  return (
    <div className="stack overflow-auto px-3 pb-4">
      {launch && (
        <button className="btn primary" onClick={launch}>
          {t("Buka sandbox", "Open sandbox")}
        </button>
      )}
      <select
        disabled={connected || busy}
        aria-label="Protocol"
        value={type}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="lsp">Language Server · LSP</option>
        <option value="dap">Debugger · DAP</option>
      </select>
      <b className="truncate">{path}</b>
      <p>
        {type === "lsp"
          ? t(
              "Berkas aktif, berkas terpilih dan edit dikirim ke server yang kamu pilih.",
              "The active file, selected files and edits go to your chosen language server.",
            )
          : t(
              "Hubungkan ke sesi debug terisolasi yang sudah berjalan di /workspace.",
              "Attach to an existing isolated debug session at /workspace.",
            )}
      </p>
      {type === "lsp" && (
        <details>
          <summary>
            {t("Berkas tambahan", "Additional files")} ({extra.length}/16)
          </summary>
          {[...map.keys()]
            .filter((p) => p !== path && sendable(p))
            .map((p) => (
              <label key={p} className="checkrow break-all">
                <input
                  type="checkbox"
                  checked={extra.includes(p)}
                  disabled={busy || connected || (extra.length >= 16 && !extra.includes(p))}
                  onChange={(e) =>
                    select(e.target.checked ? [...extra, p] : extra.filter((x) => x !== p))
                  }
                />
                {p}
              </label>
            ))}
        </details>
      )}
      {type === "dap" && (
        <>
          <button className="btn" disabled={!path} onClick={toggleLine}>
            {t("Breakpoint di kursor", "Toggle breakpoint here")}
          </button>
          <small>Breakpoints: {lines.join(", ") || "–"}</small>
        </>
      )}
      <form className="stack" onSubmit={connect}>
        <label>
          WebSocket URL
          <input
            name="url"
            type="url"
            placeholder="wss://…"
            required
            disabled={connected || busy}
          />
        </label>
        {connected ? (
          <>
            <button type="button" className="btn" onClick={() => stop.current?.()}>
              {t("Putuskan", "Disconnect")}
            </button>
            {type === "lsp" && (
              <button type="submit" className="btn">
                {t("Hubungkan ulang", "Restart connection")}
              </button>
            )}
          </>
        ) : (
          <button className="btn" disabled={!sendable(path) || busy}>
            {busy ? "…" : t("Hubungkan", "Connect")}
          </button>
        )}
      </form>
      {message && <p role="status">{message}</p>}
      {connected && definition && (
        <button
          className="btn"
          onClick={() =>
            definition(editor.current.getPosition())
              .then((ok) => {
                if (ok === false)
                  status(
                    t(
                      "Definisi tidak ditemukan dalam pilihan.",
                      "No definition in selected files.",
                    ),
                  );
              })
              .catch(fail)
          }
        >
          {t("Buka definisi", "Go to definition")}
        </button>
      )}
      {connected &&
        type === "lsp" &&
        diagnostics.map((item, i) => (
          <button
            className="listbutton"
            key={i}
            onClick={() =>
              open(item.path, {
                path: item.path,
                lineNumber: item.startLineNumber,
                column: item.startColumn,
              })
            }
          >
            {item.path}:{item.startLineNumber}: {item.message}
          </button>
        ))}
      {connected && type === "dap" && (
        <>
          <div className="panel-actions">
            {["continue", "next", "stepIn", "stepOut", "pause"].map((cmd) => (
              <button
                disabled={cmd === "pause" ? paused : !paused}
                key={cmd}
                className="btn"
                onClick={() => ref.current.request(cmd, { threadId: thread.current }).catch(fail)}
              >
                {cmd}
              </button>
            ))}
          </div>
          {stack.map((frame) => (
            <button className="listbutton" key={frame.id} onClick={() => locals(frame).catch(fail)}>
              {frame.name} : {frame.line}
            </button>
          ))}
          {variables.map((v, i) => (
            <code key={i}>
              {v.name} = {v.value}
            </code>
          ))}
        </>
      )}
    </div>
  );
}
