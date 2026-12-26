import { repoActivity, createPullRequest, pullFiles, createIssue } from "./github";
import { useEffect, useRef, useState } from "react";
import { get, update } from "idb-keyval";
import {
  ArrowUp,
  Check,
  GitBranch,
  GitCommitHorizontal,
  History,
  LoaderCircle,
  ExternalLink,
  ArrowDown,
  FileDiff,
  GitMerge,
} from "lucide-react";
import { changes, commitFiles, emptyGit, gitKey, importGitHub, pushGitHub } from "./github";
import { FileIcon } from "../ui/Controls";
import { cloud } from "../projects/workspace";
import GitHubRepos from "./GitHubRepos";

export function useGitIndex(id, t) {
  const [git, index] = useState(null),
    [error, fail] = useState(""),
    [busy, setBusy] = useState(false);
  const [message, draft] = useState(""),
    [ignored, exclude] = useState([]);
  const key = gitKey(id);
  useEffect(() => {
    let alive = true;
    get(key)
      .then((value) => {
        if (alive) index(value || emptyGit());
      })
      .catch(() => fail(t("Git memerlukan IndexedDB.", "Git requires IndexedDB.")));
    return () => {
      alive = false;
    };
  }, [key]);
  async function save(work) {
    setBusy(true);
    fail("");
    try {
      const next = { ...(await work()), revision: crypto.randomUUID() };
      await update(key, (old) => {
        if (old?.revision !== git.revision)
          throw Error(
            t(
              "Proyek berubah di tab lain. Muat ulang.",
              "Project changed in another tab. Reload first.",
            ),
          );
        return next;
      });
      index(next);
      return true;
    } catch (err) {
      fail(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { git, error, fail, save, busy, message, draft, ignored, exclude };
}

export function TokenField({ t, required = false, inputRef }) {
  return (
    <label>
      {required ? "GitHub token" : t("Token GitHub (opsional)", "GitHub token (optional)")}
      <input
        ref={inputRef}
        type="password"
        name="token"
        autoComplete="off"
        required={required}
        placeholder="github_pat_…"
      />
      <small>
        {required
          ? t("Perlu izin Contents: Read and write.", "Requires Contents: Read and write.")
          : t(
              "Untuk repo privat, gunakan izin Contents: Read.",
              "Use Contents: Read for private repositories.",
            )}{" "}
        {t("Token tidak disimpan.", "Token is not saved.")}
      </small>
    </label>
  );
}
function RemoteFields({ t }) {
  return (
    <>
      <label>
        {t("URL repositori GitHub", "GitHub repository URL")}
        <input
          autoFocus
          required
          name="url"
          placeholder="https://github.com/owner/repo.git"
          autoComplete="off"
        />
      </label>
      <label>
        {t("Cabang (opsional)", "Branch (optional)")}
        <input name="branch" placeholder={t("Cabang default", "Default branch")} />
      </label>
    </>
  );
}
export function GitImport({ t, create, user, dashboard, cancelled }) {
  const [manual, choose] = useState(false);
  return (
    <div className="stack">
      {cloud && (dashboard || user) && (
        <>
          <div className="appearance-switch">
            <button type="button" aria-pressed={!manual} onClick={() => choose(false)}>
              {t("Repositori saya", "My repositories")}
            </button>
            <button type="button" aria-pressed={manual} onClick={() => choose(true)}>
              URL / Token
            </button>
          </div>
          {!manual && <GitHubRepos key={user?.id} {...{ t, create, user, dashboard, cancelled }} />}
        </>
      )}
      {(!cloud || (!dashboard && !user) || manual) && <ManualImport {...{ t, create }} />}
    </div>
  );
}
function ManualImport({ t, create }) {
  const [busy, setBusy] = useState(false),
    [status, progress] = useState(""),
    [error, fail] = useState("");
  const abort = useRef(null);
  useEffect(() => () => abort.current?.abort(), []);
  async function submit(e) {
    e.preventDefault();
    fail("");
    setBusy(true);
    progress("");
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const controller = new AbortController();
    abort.current = controller;
    try {
      const git = await importGitHub({
        ...data,
        signal: controller.signal,
        progress: (done, total) => progress(`${done}/${total}`),
        t,
      });
      if (!controller.signal.aborted) await create(git.repo.split("/")[1], git.base, git);
    } catch (err) {
      if (!controller.signal.aborted) fail(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="stack git-form">
      <p>
        {t(
          "Impor ke proyek lokal baru. Maksimal 200 berkas dan 5 MB.",
          "Import into a new local project. Up to 200 files and 5 MB.",
        )}
      </p>
      <fieldset className="stack" disabled={busy}>
        <RemoteFields t={t} />
        <TokenField t={t} />
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="btn primary" disabled={busy}>
        {busy ? <LoaderCircle className="animate-spin" /> : <GitBranch />}
        {busy
          ? `${t("Mengimpor", "Importing")} ${status}`
          : t("Impor repositori", "Import repository")}
      </button>
    </form>
  );
}
export function PushDialog({ t, source, close }) {
  const { git, save, error, busy } = source;
  async function submit(e) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    if (await save(() => pushGitHub(git, { t, ...fields }))) close();
  }
  return (
    <form className="stack git-form" onSubmit={submit}>
      {git.repo ? (
        <div>
          <strong>{git.repo}</strong>
          <p>
            <GitBranch /> {git.branch}
          </p>
        </div>
      ) : (
        <>
          <p>
            {t(
              "Gunakan repo GitHub dengan cabang yang sudah ada. Nama berkas yang bentrok tidak akan ditimpa.",
              "Use an initialized GitHub branch. Existing files with matching names will not be overwritten.",
            )}
          </p>
          <RemoteFields t={t} />
        </>
      )}
      <div className="git-review">
        <h4>{git.pending.length} commit</h4>
        {git.pending.map((c, i) => (
          <details key={i}>
            <summary>
              {c.message} ({c.entries.length})
            </summary>
            {c.entries.map((entry) => (
              <p key={entry.path}>
                {entry.value === null ? "− " : "+ "}
                {entry.path}
              </p>
            ))}
          </details>
        ))}
      </div>
      <TokenField t={t} required />
      <p>
        {t(
          "Periksa berkas sebelum mengirim. Push memperbarui cabang tanpa force.",
          "Review the files before sending. Push updates the branch without force.",
        )}
      </p>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="btn primary" disabled={busy}>
        {busy ? <LoaderCircle className="animate-spin" /> : <ArrowUp />}{" "}
        {t("Push ke GitHub", "Push to GitHub")}
      </button>
    </form>
  );
}
export function SourceControl({ source, files, t, open, action }) {
  const { git, save, error, busy, message, draft, ignored, exclude } = source;
  if (!git) return <p className="px-4">{error || "…"}</p>;
  const dirty = changes(git, files);
  const selected = dirty.map((c) => c.path).filter((p) => !ignored.includes(p));
  async function commit(e) {
    e.preventDefault();
    if (await save(() => commitFiles(git, files, selected, message))) {
      draft("");
      exclude([]);
    }
  }
  return (
    <section className="source-control overflow-auto pb-4">
      <div className="stack px-3">
        {git.repo ? (
          <>
            <a
              className="git-link"
              href={`https://github.com/${git.repo}`}
              target="_blank"
              rel="noreferrer"
            >
              {git.repo} <ExternalLink />
            </a>
            <div className="git-link">
              <GitBranch />
              {git.branch}
            </div>
            <Activity key={git.repo} repo={git.repo} branch={git.branch} t={t} />
            {git.partial && (
              <p>
                {t(
                  "Lakukan Pull untuk memuat berkas lain di cabang ini sebelum push berikutnya.",
                  "Pull the remaining branch files before your next push.",
                )}
              </p>
            )}
            <div className="git-actions">
              <button disabled={busy} className="btn" onClick={() => action("sync", "pull")}>
                <ArrowDown /> Pull
              </button>
              <button disabled={busy} className="btn" onClick={() => action("sync", "switch")}>
                <GitMerge />
                {t("Cabang", "Branches")}
              </button>
            </div>
          </>
        ) : (
          <p>
            {t(
              "Commit disimpan di browser hingga kamu melakukan push.",
              "Commits stay in this browser until you push.",
            )}
          </p>
        )}
        <button className="btn" onClick={() => action("importGit")}>
          <GitBranch />
          {t("Impor dari GitHub", "Import from GitHub")}
        </button>
        {!!git.skipped?.length && (
          <details>
            <summary>
              {git.skipped.length} {t("berkas dilewati", "files skipped")}
            </summary>
            {git.skipped.map((path) => (
              <p key={path}>{path}</p>
            ))}
          </details>
        )}
        <form className="stack" onSubmit={commit}>
          <label>
            {t("Pesan commit", "Commit message")}
            <textarea
              rows={3}
              value={message}
              onChange={(e) => draft(e.target.value)}
              required
              maxLength={1024}
              placeholder={t("Jelaskan perubahanmu…", "Describe your changes…")}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey))
                  e.currentTarget.form.requestSubmit();
              }}
            />
          </label>
          <div className="git-actions">
            <button className="btn primary" disabled={busy || !message.trim() || !selected.length}>
              <Check />
              Commit
            </button>
            <button
              type="button"
              className="btn"
              disabled={!git.pending.length || busy}
              onClick={() => {
                source.fail("");
                action("push");
              }}
            >
              <ArrowUp />
              Push{git.pending.length ? ` (${git.pending.length})` : ""}
            </button>
          </div>
        </form>
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="git-heading">
        <h4>
          {t("Perubahan", "Changes")} ({dirty.length})
        </h4>
        {dirty.length > 0 && (
          <button
            onClick={() =>
              exclude(selected.length === dirty.length ? dirty.map((x) => x.path) : [])
            }
          >
            {selected.length === dirty.length
              ? t("Batal pilih", "Clear")
              : t("Pilih semua", "Select all")}
          </button>
        )}
      </div>
      {!dirty.length && (
        <p className="px-3">{t("Tidak ada perubahan baru.", "No uncommitted changes.")}</p>
      )}
      {dirty.map(({ path, status }) => (
        <div className="git-file" key={path}>
          <input
            type="checkbox"
            aria-label={path}
            checked={selected.includes(path)}
            onChange={(e) =>
              exclude(e.target.checked ? ignored.filter((p) => p !== path) : [...ignored, path])
            }
          />
          <button
            className="truncate"
            onClick={() => open(path)}
            title={path}
            disabled={status === "D"}
          >
            <FileIcon path={path} />
            {path}
          </button>
          <button
            className="icon"
            title={`Diff: ${path}`}
            aria-label={`Diff: ${path}`}
            onClick={() => action("diff", path)}
          >
            <FileDiff />
          </button>
          <b className={status === "D" ? "danger" : status === "A" ? "mint" : "blue"}>{status}</b>
        </div>
      ))}
      <div className="git-heading">
        <h4>{t("Riwayat commit", "Commit history")}</h4>
      </div>
      {[...git.pending].reverse().map((c, i) => (
        <div key={i} className="git-row">
          <GitCommitHorizontal />
          <span>
            {c.message}
            <small>{t("Belum di-push", "Not pushed")}</small>
          </span>
        </div>
      ))}
      {git.history.map((c) => (
        <a
          className="git-row"
          key={c.sha}
          href={`https://github.com/${git.repo}/commit/${c.sha}`}
          target="_blank"
          rel="noreferrer"
        >
          <GitCommitHorizontal />
          <span>
            {c.message}
            <small>{c.sha.slice(0, 7)} · GitHub</small>
          </span>
        </a>
      ))}
      {!git.history.length && !git.pending.length && (
        <p className="px-3">
          {git.sha ? `GitHub · ${git.sha.slice(0, 7)}` : t("Belum ada commit.", "No commits yet.")}
        </p>
      )}
      <button className="listbutton mt-4" onClick={() => action("history")}>
        <History />
        {t("Riwayat lokal", "Local checkpoints")}
      </button>
    </section>
  );
}

function Activity({ repo, branch, t }) {
  const [review, inspect] = useState(null);
  const [result, set] = useState(null),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [kind, choose] = useState("commits");
  const issue=kind==="issue";
  const writing=issue || kind==="new";
  const token = useRef(),
    ctl = useRef();
  useEffect(() => () => ctl.current?.abort(), [repo]);
  async function run(page, form, pr) {
    fail("");
    inspect(null);
    wait(true);
    ctl.current = new AbortController();
    const signal = AbortSignal.any([ctl.current.signal, AbortSignal.timeout(20000)]);
    try {
      if (pr) {
        inspect(await pullFiles(repo, pr, page, token.current.value, signal));
        return;
      }
      if (writing) {
        const request = Object.fromEntries(new FormData(form));
        if (!confirm(issue ? `${t("Buat isu di","Create issue in")} ${repo}: ${request.title}?` : `${repo}: ${request.head} → ${request.base}?`)) return;
        const pr = await (issue ? createIssue : createPullRequest)(repo, token.current.value, request, signal);
        set({
          items: [
            {
              name: `#${pr.number} · ${pr.title}`,
              url: `https://github.com/${repo}/${issue?"issues":"pull"}/${pr.number}`,
            },
          ],
        });
        form.reset();
      } else set({ ...(await repoActivity(repo, kind, page, token.current.value, signal)), page });
    } catch (err) {
      fail(err.message);
    } finally {
      wait(false);
    }
  }
  return (
    <details>
      <summary>GitHub · Issues / PR</summary>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          run(1, e.currentTarget);
        }}
      >
        <fieldset className="stack" disabled={busy}>
          <select
            aria-label="GitHub"
            value={kind}
            onChange={(e) => {
              choose(e.target.value);
              inspect(null);
              set(null);
              fail("");
            }}
          >
            {["commits", "issues", "pulls", "tags"].map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
            <option value="new">{t("Buat pull request", "New pull request")}</option>
            <option value="issue">{t("Buat isu", "New issue")}</option>
          </select>
          <label>
            GitHub token
            <input ref={token} autoComplete="off" type="password" required={writing} />
          </label>
          {writing && (
            <>
              <small>{issue?"Issues":"Pull requests"}: {t("Baca dan tulis","Read and write")}</small>
              {(issue?["title"]:["title", "head", "base"]).map((k) => (
                <label key={k}>
                  {k==="title"?t("Judul","Title"):k}
                  <input required name={k} maxLength={256} defaultValue={k === "head" ? branch : ""} />
                </label>
              ))}
              <label>
                {t("Deskripsi", "Description")}
                <textarea name="body" maxLength={16000} />
              </label>
            </>
          )}
          <button className="btn">
            {busy ? "…" : issue?t("Buat isu","Create issue"):kind === "new" ? t("Buat PR", "Create PR") : t("Muat", "Load")}
          </button>
        </fieldset>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          {!result.items.length && <p>{t("Tidak ada hasil", "No results")}</p>}
          {result.items.map((item) => (
            <div key={item.url}>
              <a
                className="block my-2 purple truncate"
                target="_blank"
                rel="noreferrer"
                href={item.url}
              >
                {item.name}
              </a>
              {item.description && (
                <details>
                  <summary>{t("Deskripsi", "Description")}</summary>
                  <p className="whitespace-pre-wrap break-words">{item.description}</p>
                </details>
              )}
              {item.pr && (
                <button className="btn" disabled={busy} onClick={() => run(1, null, item.pr)}>
                  {t("Tinjau berkas", "Review files")} #{item.pr}
                </button>
              )}
              {review && review.number === item.pr && (
                <section>
                  <small>
                    {t(
                      "Gambaran perubahan. Periksa diff lengkap di GitHub.",
                      "Patch previews. Check complete diffs on GitHub.",
                    )}
                  </small>
                  {review.files.map((file) => (
                    <details key={file.filename}>
                      <summary className="break-all">
                        {file.filename} +{file.additions} −{file.deletions}
                      </summary>
                      <pre className="max-h-60 overflow-auto">
                        {file.patch ?? t("Diff tidak tersedia", "No patch available")}
                        {file.truncated ? "…" : ""}
                      </pre>
                    </details>
                  ))}
                  {review.page > 1 && (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => run(review.page - 1, null, item.pr)}
                    >
                      {t("Berkas sebelumnya", "Previous files")}
                    </button>
                  )}
                  {review.more && (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => run(review.page + 1, null, item.pr)}
                    >
                      {t("Berkas berikutnya", "Next files")}
                    </button>
                  )}
                </section>
              )}
            </div>
          ))}
          <div className="flex gap-2">
            {result.page > 1 && (
              <button disabled={busy} onClick={() => run(result.page - 1)}>
                {t("Sebelumnya", "Previous")}
              </button>
            )}
            {result.more && (
              <button disabled={busy} onClick={() => run(result.page + 1)}>
                {t("Berikutnya", "Next")}
              </button>
            )}
          </div>
        </>
      )}
    </details>
  );
}
