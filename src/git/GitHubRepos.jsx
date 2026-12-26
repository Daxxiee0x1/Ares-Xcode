import { useState, useRef, useEffect } from "react";
import { GitBranch, LockKeyhole, RefreshCw } from "lucide-react";
import { api } from "../projects/workspace";
import { githubLogin } from "../projects/Login";

export default function GitHubRepos({ t, create, user, dashboard, cancelled }) {
  const [repos, setRepos] = useState([]);
  const [query, search] = useState("");
  const [next, setNext] = useState(1);
  const [busy, setBusy] = useState("");
  const [error, fail] = useState("");
  const [link, needsLink] = useState(!user);
  const [configured, setConfigured] = useState(null);
  const controller = useRef();
  useEffect(() => {
    if (!link || !dashboard) return;
    const ctl = new AbortController();
    api("providers", null, AbortSignal.any([ctl.signal, AbortSignal.timeout(10000)]))
      .then((providers) => setConfigured(providers.includes("github")))
      .catch(() => setConfigured(false));
    return () => ctl.abort();
  }, [link, dashboard]);

  async function run(key, task) {
    const current = new AbortController();
    controller.current = current;
    setBusy(key);
    fail("");
    try {
      await task(AbortSignal.any([current.signal, AbortSignal.timeout(95000)]));
    } catch (err) {
      if (current.signal.aborted) return;
      if (err.status === 422) {
        fail(
          t(
            "Repositori kosong. Tambahkan commit awal di GitHub lalu impor ulang.",
            "Empty repository. Add a first commit on GitHub, then retry import.",
          ),
        );
      } else if (err.status === 409 || err.status === 401 || err.status === 403) {
        setRepos([]);
        needsLink(true);
        fail(
          t(
            "Hubungkan kembali GitHub atau periksa izin repositori.",
            "Reconnect GitHub or check repository permissions.",
          ),
        );
      } else
        fail(
          err.status === 429
            ? t(
                "Batas permintaan tercapai. Coba lagi nanti.",
                "Rate limit reached. Try again later.",
              )
            : t(
                "Permintaan gagal. Periksa koneksi, izin GitHub dan batas impor.",
                "Request failed. Check connection, GitHub access and import limits.",
              ),
        );
    } finally {
      if (!current.signal.aborted) setBusy("");
    }
  }
  function sync(page) {
    run("sync", async (signal) => {
      const { items, more } = await api("github/repos?page=" + page, null, signal);
      signal.throwIfAborted();
      setRepos((old) => [
        ...new Map([...(page === 1 ? [] : old), ...items].map((r) => [r.id, r])).values(),
      ]);
      setNext(more ? page + 1 : null);
    });
  }
  useEffect(() => {
    if (user) sync(1);
    return () => controller.current?.abort();
  }, []);
  const rows = repos.filter((repo) => repo.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="stack git-form">
      {cancelled && link && (
        <p role="alert">{t("GitHub belum terhubung.", "GitHub was not connected.")}</p>
      )}
      <p>
        {t(
          "Hanya metadata repositori yang bisa diakses. Clone menyalin snapshot cabang default ke proyek lokal baru (200 berkas / 5 MB).",
          "Only metadata for accessible repositories is listed. Clone copies a default-branch snapshot into a new local project (200 files / 5 MB).",
        )}
      </p>
      {link && dashboard && configured === false ? (
        <p role="status">
          {t(
            "Login GitHub tidak tersedia. Gunakan URL / Token.",
            "GitHub login is unavailable. Use URL / Token.",
          )}
        </p>
      ) : link ? (
        dashboard ? (
          <button
            className="btn primary"
            disabled={!!busy || !configured}
            onClick={() => run("link", () => githubLogin(!!user))}
          >
            <img width="18" src="/icons/github.svg" alt="" />
            {user
              ? t("Hubungkan GitHub", "Connect GitHub")
              : t("Masuk dengan GitHub", "Sign in with GitHub")}
          </button>
        ) : (
          <p>{t("Hubungkan GitHub dari dasbor.", "Connect GitHub from the dashboard.")}</p>
        )
      ) : (
        <>
          <div className="flex items-center gap-2">
            <input
              className="min-w-0 grow"
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder={t("Cari di daftar…", "Search loaded repositories…")}
              aria-label={t("Cari repositori", "Search repositories")}
            />
            <button className="btn" disabled={!!busy} onClick={() => sync(1)}>
              <RefreshCw /> {t("Segarkan", "Refresh")}
            </button>
          </div>
          <ul className="overflow-y-auto max-h-[38vh]">
            {rows.map((repo) => (
              <li
                key={repo.id}
                className="flex items-center gap-3 py-3 border-b border-[var(--border)]"
              >
                <div className="grow min-w-0">
                  <b className="break-all">{repo.name}</b>
                  <small className="flex items-center flex-wrap gap-1 break-all">
                    {repo.private && <LockKeyhole />}
                    {repo.private ? t("Privat", "Private") : t("Publik", "Public")}
                    <GitBranch />
                    {repo.branch}
                    {repo.language && ` · ${repo.language}`}
                    {repo.archived && t(" · Arsip", " · Archived")}
                  </small>
                </div>
                <button
                  className="btn"
                  aria-label={`Clone ${repo.name}`}
                  disabled={!!busy}
                  onClick={() =>
                    run(repo.name, async (signal) => {
                      const git = await api("github/clone", { repo: repo.name }, signal);
                      signal.throwIfAborted();
                      await create(git.repo.split("/")[1], git.base, git);
                    })
                  }
                >
                  {busy === repo.name ? "…" : "Clone"}
                </button>
              </li>
            ))}
          </ul>
          {busy === "sync" ? (
            <p role="status">{t("Memuat repositori…", "Loading repositories…")}</p>
          ) : (
            !error &&
            !rows.length && (
              <p>{t("Tidak ada repositori dalam daftar ini.", "No repositories in this list.")}</p>
            )
          )}
          {next > 1 && (
            <button className="btn" disabled={!!busy} onClick={() => sync(next)}>
              {t("Muat lagi", "Load more")} · {repos.length}
            </button>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
