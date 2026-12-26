import { useState, useRef, useEffect, useMemo, lazy, Suspense } from "react";
import { GitBranch, ArrowDown, GitMerge, LoaderCircle } from "lucide-react";
import { TokenField } from "./SourceControl";
import { integrate, planSync, delta, createBranch, listBranches } from "./github";
import { snapshot, write } from "../collaboration/documents";
import { image } from "../projects/files";
const Diff = lazy(() => import("../editor/Diff"));

function Conflict({ item, resolve, t }) {
  const [draft, set] = useState(item.draft);
  return (
    <section className="stack">
      <h3>{item.path}</h3>
      <div className="resolution-grid">
        {[item.local, item.incoming].map((value, i) => (
          <div key={i}>
            <button className="btn" onClick={() => resolve(value)}>
              {i ? t("Pilih masuk", "Use incoming") : t("Pilih lokal", "Keep local")}
              {value === null ? " · " + t("hapus", "delete") : ""}
            </button>
            {!image(item.path) && <pre>{value}</pre>}
          </div>
        ))}
      </div>
      {!image(item.path) && (
        <>
          <label>
            {t("Hasil gabungan", "Merged result")}
            <textarea
              spellCheck={false}
              rows={7}
              value={draft}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <button
            className="btn primary"
            disabled={/^<<<<<<< LOCAL|^>>>>>>> INCOMING/m.test(draft)}
            onClick={() => resolve(draft)}
          >
            {t("Gunakan hasil gabungan", "Use merged result")}
          </button>
        </>
      )}
    </section>
  );
}
export default function SyncDialog({ mode: initial, source, files, map, close, t, onApply }) {
  const { git, save, error, fail, busy } = source;
  const [mode, choose] = useState(initial),
    [branches, list] = useState([]),
    [branch, setBranch] = useState("");
  const [loading, load] = useState(false),
    [msg, notify] = useState(""),
    [plan, review] = useState(null),
    [answers, set] = useState({}),
    [selected, select] = useState(null);
  const token = useRef(),
    abort = useRef();
  useEffect(() => () => abort.current?.abort(), []);
  const labels = {
    pull: "Pull",
    switch: t("Pindah cabang", "Switch branch"),
    create: t("Buat cabang", "Create branch"),
    merge: "Merge",
  };
  async function request(operation) {
    const controller = new AbortController();
    abort.current = controller;
    load(true);
    fail("");
    notify("");
    try {
      const key = token.current.value.trim();
      if (operation === "list") {
        list(await listBranches(git, key, controller.signal));
        return;
      }
      if (mode === "create") {
        if (await save(() => createBranch(git, branch, key))) close();
        return;
      }
      const next = await planSync(git, files, {
        mode,
        branch: branch.trim(),
        token: key,
        t,
        signal: controller.signal,
        progress: (n, total) => notify(`${n}/${total}`),
      });
      if (!next) {
        notify(t("Sudah terbaru.", "Already up to date."));
        return;
      }
      review(next);
      notify("");
      set({});
      select(null);
    } catch (err) {
      if (!controller.signal.aborted) fail(err.message);
    } finally {
      load(false);
    }
  }
  const { result, problem } = useMemo(() => {
    if (!plan) return {};
    try {
      return { result: integrate(plan, answers) };
    } catch (err) {
      return { problem: err.message };
    }
  }, [plan, answers]);
  const conflict = result?.conflicts[0];
  const changed = result ? delta(plan.files, result.files) : [];
  async function apply() {
    if (delta(plan.files, snapshot(map)).length)
      return fail(t("Berkas berubah. Ulangi operasi.", "Files changed. Restart this operation."));
    const applied = await save(() => result.git);
    if (!applied) return;
    const current = snapshot(map);
    const safe = changed.filter(({ path }) => current[path] === plan.files[path]);
    onApply();
    map.doc.transact(() => {
      for (const { path, value } of safe) {
        if (value === null) map.delete(path);
        else write(map, { [path]: value });
      }
    });
    if (safe.length !== changed.length)
      fail(
        t(
          "Edit bersamaan dipertahankan sebagai perubahan lokal.",
          "Concurrent edits kept as local changes.",
        ),
      );
    source.exclude([]);
    close();
  }
  return (
    <div className="stack git-form sync-view">
      <div className="git-link">
        <GitBranch />
        {git.repo} / {git.branch}
      </div>
      {!plan ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            request("sync");
          }}
        >
          <fieldset className="stack" disabled={loading || busy}>
            <label>
              {t("Operasi", "Operation")}
              <select
                value={mode}
                onChange={(e) => {
                  choose(e.target.value);
                  fail("");
                  notify("");
                }}
              >
                {Object.entries(labels).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {mode !== "pull" && (
              <label>
                {t("Nama cabang", "Branch name")}
                <input
                  required
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  list="git-branches"
                  placeholder="feature/home"
                />
                <datalist id="git-branches">
                  {branches.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </label>
            )}
            <TokenField t={t} inputRef={token} required={mode === "create"} />
            {mode === "create" ? (
              <p>
                {t(
                  "Buat cabang GitHub dari commit remote terakhir dan pindah ke sana.",
                  "Create a GitHub branch from the last remote commit and switch to it.",
                )}
              </p>
            ) : (
              mode !== "pull" && (
                <>
                  <button type="button" className="btn" onClick={() => request("list")}>
                    {t("Lihat cabang", "List branches")}
                  </button>
                  {!!branches.length && (
                    <div className="branch-list">
                      {branches.map((b) => (
                        <button
                          key={b}
                          type="button"
                          disabled={b === git.branch}
                          className="listbutton"
                          onClick={() => setBranch(b)}
                        >
                          <GitBranch />
                          {b}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )
            )}
            <button
              className="btn primary"
              disabled={mode !== "pull" && (!branch.trim() || branch.trim() === git.branch)}
            >
              {loading ? (
                <LoaderCircle className="animate-spin" />
              ) : mode === "pull" ? (
                <ArrowDown />
              ) : (
                <GitMerge />
              )}
              {labels[mode]}
            </button>
          </fieldset>
        </form>
      ) : (
        <>
          <p>
            {labels[mode]} · {plan.remote.branch} · {plan.remote.sha.slice(0, 7)}
          </p>
          {conflict ? (
            <Conflict
              key={conflict.id}
              item={conflict}
              resolve={(value) => set({ ...answers, [conflict.id]: value })}
              t={t}
            />
          ) : (
            result && (
              <>
                <p>
                  {changed.length}{" "}
                  {t(
                    "berkas berubah. Klik untuk membandingkan.",
                    "changed files. Select to compare.",
                  )}
                </p>
                <div className="branch-list">
                  {changed.map(({ path }) => (
                    <button key={path} className="listbutton" onClick={() => select(path)}>
                      {path}
                    </button>
                  ))}
                </div>
                {selected && (
                  <Suspense fallback="…">
                    <Diff
                      path={selected}
                      before={plan.files[selected]}
                      after={result.files[selected]}
                    />
                  </Suspense>
                )}
                <button className="btn primary" disabled={busy} onClick={apply}>
                  {t("Terapkan", "Apply")} {labels[mode]}
                </button>
              </>
            )
          )}
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              review(null);
              fail("");
            }}
          >
            {t("Kembali", "Back")}
          </button>
        </>
      )}
      {msg && <p role="status">{msg}</p>}
      {(error || problem) && <p role="alert">{error || problem}</p>}
    </div>
  );
}
