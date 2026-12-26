import { useEffect, useMemo, useRef, useState } from "react";
import { SuggestionSwitches } from "./CopilotFlow";
import { api, cloud } from "../projects/workspace";

// Device authorization belongs to this tab. Sharing file contents is per project.
export function useCopilotSuggestions(user, project, t) {
  const [client, connect] = useState(null);
  const [session, setSession] = useState({});
  const [permissions, setPermissions] = useState(() => new Map());
  const permission = permissions.get(project);
  const scope = permission?.scope;
  const nes = permission?.nes ?? false;
  const [open, show] = useState(false);
  const retry = useRef(false);
  const [reconnect, setReconnect] = useState(false);
  const sequence = useRef(0);
  const owner = user?.id;
  const activeOwner = useRef(null);
  const valid = !!owner && owner === activeOwner.current;
  function reset() {
    retry.current = false;
    setReconnect(false);
    connect(null);
    setSession({});
    setPermissions(new Map());
  }
  useEffect(() => {
    activeOwner.current = owner;
    show(false);
    reset();
  }, [owner]);
  useEffect(() => {
    // An opt-in during dashboard setup applies to the first project only.
    if (!project) return;
    setPermissions((old) => {
      if (!old.has(null)) return old;
      const updated = new Map(old).set(project, old.get(null));
      updated.delete(null);
      return updated;
    });
  }, [project]);
  useEffect(() => {
    if (!client || !project || !scope) return;
    return () => {
      api(
        "copilot/release",
        { client, sequence: ++sequence.current },
        AbortSignal.timeout(5000),
      ).catch(() => {});
    };
  }, [client, project, scope]);
  useEffect(() => {
    if (!client || !valid) return;
    const abort = new AbortController();
    let timer,
      failures = 0;
    async function poll(action) {
      try {
        const state = await api(
          "copilot/" + action,
          { client },
          AbortSignal.any([abort.signal, AbortSignal.timeout(35000)]),
        );
        if (abort.signal.aborted) return;
        failures = 0;
        setSession(state);
        timer = setTimeout(() => poll("status"), state.ready ? 30000 : 3000);
      } catch (error) {
        if (!abort.signal.aborted) {
          if (
            action === "status" &&
            retry.current &&
            failures < 3 &&
            (!error.status || [502, 504].includes(error.status))
          ) {
            setSession((old) => ({ ...old, retrying: true }));
            timer = setTimeout(() => poll("status"), 2000 * 2 ** failures++);
            return;
          }
          reset();
          setSession({ error: error.status || 502 });
        }
      }
    }
    poll("start");
    function stop() {
      clearTimeout(timer);
      abort.abort();
      fetch(cloud + "/api/copilot/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client }),
        credentials: "include",
        keepalive: true,
      }).catch(() => {});
    }
    function leave() {
      stop();
      reset();
      show(false);
    }
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      if (!abort.signal.aborted) stop();
    };
  }, [client, valid]);
  const provider = useMemo(
    () =>
      client && valid && session.ready && !session.retrying && scope
        ? {
            inline: true,
            model: "GitHub Copilot",
            native: true,
            nes,
            suggest: (data, signal) =>
              api(
                "copilot/suggest",
                { ...data, client, scope, sequence: ++sequence.current },
                signal,
              ),
            feedback: (id, event, length) =>
              api(
                "copilot/feedback",
                { client, id, event, length },
                AbortSignal.timeout(5000),
              ).catch(() => {}),
          }
        : null,
    [client, valid, session.ready, session.retrying, scope, nes],
  );
  const error = session.error;
  const message =
    {
      503: t(
        "Aktifkan COPILOT_SUGGESTIONS di server.",
        "Enable COPILOT_SUGGESTIONS on the server.",
      ),
      409: t(
        "Copilot aktif di tab lain. Tutup sesi itu dahulu.",
        "Close the other Copilot session first.",
      ),
      410: t("Sesi berakhir. Hubungkan kembali.", "Session expired. Reconnect."),
      429: t("Server sibuk. Coba lagi nanti.", "Server busy. Try again later."),
      401: t("Masuk ke Ares terlebih dahulu.", "Sign in to Ares first."),
    }[error] ||
    t(
      "Periksa akses GitHub dan runtime Copilot di server.",
      "Check GitHub access and the server Copilot runtime.",
    );
  return {
    open: open && valid,
    account: user?.name,
    show,
    provider,
    session,
    inline: !!scope,
    enable(value) {
      const grant = value ? { scope: crypto.randomUUID(), nes: false } : null;
      setPermissions((old) => {
        const updated = new Map(old);
        if (grant) updated.set(project, grant);
        else updated.delete(project);
        return updated;
      });
    },
    nes,
    next(value) {
      setPermissions((old) => {
        const grant = old.get(project);
        if (!grant || grant.nes === value) return old;
        return new Map(old).set(project, { ...grant, nes: value });
      });
    },
    client,
    message,
    reconnect,
    setReconnect(value) {
      retry.current = value;
      setReconnect(value);
      if (!value && session.retrying) {
        reset();
        setSession({ error: 502 });
      }
    },
    close() {
      if (!session.ready) reset();
      show(false);
    },
    toggle() {
      reset();
      if (!client && owner) connect(crypto.randomUUID());
    },
  };
}

export function CopilotSuggestions({ control, t, signedIn }) {
  const { session, show, message } = control;
  return (
    <section className="copilot-usage stack">
      <div className="flex items-center gap-2">
        <img width="16" height="16" src="/icons/github.svg" alt="" />
        <b>GitHub Copilot · Inline &amp; NES</b>
      </div>
      {session.error && <p role="alert">{message}</p>}
      {!signedIn ? (
        <small>{t("Masuk ke Ares terlebih dahulu.", "Sign in to Ares first.")}</small>
      ) : (
        <>
          {session.ready && (
            <>
              <small role="status">
                {session.retrying
                  ? t("Menghubungkan ulang…", "Reconnecting…")
                  : t("Terhubung di tab ini", "Connected in this tab")}
              </small>
              <div className="cp-info">
                <SuggestionSwitches control={control} />
              </div>
              <p>
                {t(
                  "Saran diatur per proyek, tanpa model chat. Saat aktif, Ares mengirim isi berkas aktif, termasuk perubahan yang belum disimpan, ke GitHub Copilot.",
                  "Suggestions are per project. No chat model needed. When enabled, Ares sends the active file, including unsaved edits, to GitHub Copilot.",
                )}
              </p>
            </>
          )}
          <button type="button" className="btn" onClick={() => show(true)}>
            {session.ready
              ? t("Informasi Copilot", "Copilot details")
              : t("Hubungkan Copilot", "Connect Copilot")}
          </button>
        </>
      )}
    </section>
  );
}
