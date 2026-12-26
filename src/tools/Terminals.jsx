import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { api, cloud, preference, store } from "../projects/workspace";
import { Icon } from "../ui/Controls";
import { Plus, Columns2, Trash2, RotateCcw, Square, X } from "lucide-react";
import { sendable } from "../ai/agent";

function openTerminal(host, options = {}) {
  const screen = new Terminal({
    allowTransparency: true,
    theme: {
      background: "#00000000",
      foreground: getComputedStyle(host).getPropertyValue("--fg").trim(),
    },
    fontSize: 13,
    cursorBlink: true,
    ...options,
  });
  const fit = new FitAddon();
  screen.loadAddon(fit);
  screen.open(host);
  return { screen, fit };
}

function Pane({ id, project, t, onClose }) {
  const host = useRef(),
    socket = useRef(),
    term = useRef();
  const [status, set] = useState(""),
    [attempt, connect] = useState(0);
  useEffect(() => {
    set(t("Menghubungkan…", "Connecting…"));
    const { screen, fit } = openTerminal(host.current);
    term.current = screen;
    const ws = new WebSocket(
      cloud.replace(/^http/, "ws") +
        `/workspace/${project.id}/${id}?generation=${project.generation ?? 0}`,
    );
    socket.current = ws;
    let ready = false,
      ended = false;
    function send(data) {
      if (ready && ws.readyState === 1) ws.send(JSON.stringify(data));
    }
    const resize = () => {
      fit.fit();
      send({ type: "resize", cols: Math.min(screen.cols, 500), rows: Math.min(screen.rows, 300) });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host.current);
    screen.onData((data) => {
      for (let i = 0; i < data.length; i += 8192)
        send({ type: "input", data: data.slice(i, i + 8192) });
    });
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === "ready") {
        ready = true;
        set("PTY");
        resize();
        screen.focus();
      } else if (msg.type === "output" && typeof msg.data === "string") screen.write(msg.data);
      else if (msg.type === "exit") {
        ended = true;
        set(`Exit: ${Number(msg.code)}`);
        ws.close();
      }
    };
    ws.onclose = () => {
      if (!ended) set(t("Terputus", "Disconnected"));
    };
    return () => {
      ws.onmessage = null;
      ws.onclose = null;
      ws.close();
      observer.disconnect();
      screen.dispose();
    };
  }, [id, attempt]);
  return (
    <section className="column flex-1 min-w-0">
      <div className="flex items-center gap-1">
        <small role="status" className="grow">
          {status}
        </small>
        <Icon
          icon={RotateCcw}
          title={t("Sambung kembali", "Reconnect")}
          onClick={() => connect((v) => v + 1)}
        />
        <Icon icon={Trash2} title={t("Bersihkan", "Clear")} onClick={() => term.current.clear()} />
        <Icon
          icon={Square}
          disabled={status !== "PTY"}
          title={t("Hentikan proses", "Kill process")}
          onClick={() => {
            if (confirm(t("Hentikan proses?", "Kill process?")) && socket.current.readyState === 1)
              socket.current.send(JSON.stringify({ type: "kill" }));
          }}
        />
        <Icon icon={X} title={t("Putuskan", "Detach")} onClick={onClose} />
      </div>
      <div className="grow min-h-0 overflow-hidden" ref={host} />
    </section>
  );
}
export default function WorkspaceTerminal({ t, project, user }) {
  const key = `pty:${user?.id}:${project.id}`;
  const [sessions, set] = useState(() => preference(key, [])),
    [active, select] = useState(null),
    [split, toggle] = useState(false),
    [available, enable] = useState(null);
  useEffect(() => {
    if (!user || !project.owner) return;
    api("workspace")
      .then((data) => enable(data.enabled))
      .catch(() => enable(false));
  }, []);
  function update(next, id) {
    set(next);
    select(id);
    store(key, next);
  }
  if (!user || !project.owner)
    return (
      <p className="p-3">
        {t("Masuk dan buka proyek cloud untuk PTY.", "Sign in and open a cloud project for PTY.")}
      </p>
    );
  if (!available)
    return (
      <p className="p-3">
        {available === null
          ? "…"
          : t(
              "Gateway workspace belum tersedia. Gunakan terminal lokal atau Piston.",
              "Workspace gateway unavailable. Use local terminal or Piston.",
            )}
      </p>
    );
  return (
    <div className="flex min-h-0 grow px-3 pb-2 gap-2">
      <div className="column overflow-auto">
        {sessions.map((id, i) => (
          <button
            className={active === id ? "purple" : "muted"}
            key={id}
            onClick={() => select(id)}
          >
            PTY {i + 1}
          </button>
        ))}
        <Icon
          icon={Plus}
          title={t("Buka PTY", "New PTY")}
          disabled={sessions.length >= 4}
          onClick={() => {
            const id = crypto.randomUUID();
            update([...sessions, id], id);
          }}
        />
        <Icon
          icon={Columns2}
          title={t("Bagi", "Split")}
          disabled={sessions.length < 2}
          active={split}
          onClick={() => toggle(!split)}
        />
      </div>
      {!active && (
        <p>
          {t(
            "Tekan + untuk menghubungkan volume terisolasi. Berkas editor tidak otomatis disalin.",
            "Press + to attach an isolated volume. Editor files are not copied automatically.",
          )}
        </p>
      )}
      {active &&
        sessions
          .filter((id) => id === active || (split && id === sessions.find((s) => s !== active)))
          .map((id) => (
            <Pane
              key={id}
              {...{ id, project, t }}
              onClose={() => {
                const next = sessions.filter((s) => s !== id);
                update(next, id === active ? null : active);
              }}
            />
          ))}
    </div>
  );
}

export function Interactive({ path, files, user, t, bash }) {
  const host = useRef(null),
    term = useRef(),
    connection = useRef(),
    resetInput = useRef();
  const [active, mark] = useState(false);
  useEffect(() => {
    const { screen, fit } = openTerminal(host.current, {
      convertEol: true,
      fontFamily: "JetBrains Mono, monospace",
    });
    term.current = screen;
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(host.current);
    screen.writeln(
      t(
        "Sesi Piston sementara. Program menerima stdin. Ctrl+C untuk berhenti.",
        "Temporary Piston session. Programs accept stdin. Ctrl+C to stop.",
      ),
    );
    let buffer = "";
    resetInput.current = () => {
      buffer = "";
    };
    screen.onData((data) => {
      const ws = connection.current;
      if (ws?.readyState !== 1) return;
      if (data === "\x03") {
        ws.close();
        return;
      }
      if (data === "\x7f") {
        if (buffer) {
          buffer = buffer.slice(0, -1);
          screen.write("\b \b");
        }
        return;
      }
      if (data.startsWith("\x1b")) return;
      for (const c of data.replace(/\r\n?/g, "\n")) {
        if (c === "\n") {
          ws.send(JSON.stringify({ stdin: buffer + "\n" }));
          buffer = "";
          screen.write("\r\n");
        } else if (buffer.length < 4000) {
          buffer += c;
          screen.write(c);
        }
      }
    });
    return () => {
      connection.current?.close();
      connection.current = null;
      observer.disconnect();
      screen.dispose();
    };
  }, []);
  function start(shell) {
    resetInput.current();
    const screen = term.current;
    screen.reset();
    screen.writeln(t("Menghubungkan…", "Connecting…"));
    mark(true);
    const ws = new WebSocket(cloud.replace(/^http/, "ws") + "/interactive");
    connection.current = ws;
    ws.onopen = () => {
      ws.send(
        JSON.stringify(
          shell
            ? { shell: true, name: "session.sh", content: "" }
            : { name: path.split("/").pop(), content: files[path] },
        ),
      );
      screen.focus();
    };
    ws.onmessage = (e) => {
      if (connection.current !== ws) return;
      const message = JSON.parse(e.data);
      if (message.type === "data") screen.write(message.data);
      if (message.type === "runtime") screen.writeln(`${message.language} ${message.version}`);
      if (message.type === "exit")
        screen.writeln(`\r\n${message.stage} · ${message.code ?? message.signal}`);
      if (message.type === "error") screen.writeln(message.message || "Error");
    };
    ws.onclose = (e) => {
      if (connection.current !== ws) return;
      mark(false);
      screen.writeln(
        "\r\n" +
          (e.reason ||
            (e.code === 1006
              ? t("Periksa login dan PISTON_URL.", "Check sign-in and PISTON_URL.")
              : t("Sesi selesai.", "Session ended."))),
      );
    };
  }
  return (
    <div className="column grow px-3 pb-2 gap-2">
      {!user || !cloud ? (
        <p>
          {t(
            "Masuk dan hubungkan Piston di server untuk memulai.",
            "Sign in and connect Piston on the server to start.",
          )}
        </p>
      ) : (
        <div className="panel-actions">
          {active ? (
            <button className="btn" onClick={() => connection.current?.close()}>
              Stop
            </button>
          ) : (
            <>
              <button className="btn" disabled={!sendable(path)} onClick={() => start(false)}>
                {t("Jalankan", "Run")} {path}
              </button>
              {bash && (
                <button className="btn" onClick={() => start(true)}>
                  Bash · sandbox
                </button>
              )}
            </>
          )}
        </div>
      )}
      <div ref={host} className="grow min-h-0 overflow-hidden" />
    </div>
  );
}
