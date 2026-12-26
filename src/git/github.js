import { strFromU8 } from "fflate";
import { image, valid } from "../projects/files.js";
import { diff3Merge } from "node-diff3";

export const gitKey = (id) => `ares:git:${id}`;
export const emptyGit = () => ({ base: {}, pending: [], history: [] });
export function repository(input) {
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:)?([\w-]+)\/([\w.-]+?)\/?$/i.exec(
    input.trim(),
  );
  const name = match?.[2].replace(/\.git$/i, "");
  if (!name || /^\.+$/.test(name)) throw Error("https://github.com/owner/repo.git");
  return `${match[1]}/${name}`;
}
const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");
export const eligible = (path) =>
  valid(path) &&
  !/(^|\/)(?:node_modules|\.git|\.env(?:\..*)?|\.npmrc|\.netrc|\.pypirc|\.ssh|\.aws|\.git-credentials|id_(?:rsa|ed25519|ecdsa|dsa)|credentials\.json|[^/]+\.(?:pem|p12|pfx|key))(\/|$)/i.test(
    path,
  );

function github(repo, token, signal) {
  const url = "https://api.github.com/repos/" + repository(repo);
  return async (path, body, method = "POST") => {
    const res = await fetch(url + path, {
      signal,
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      headers: {
        Accept: "application/vnd.github+json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { method, body: JSON.stringify(body) } : {}),
    });
    if (
      res.status === 429 ||
      (res.status === 403 && res.headers?.get("x-ratelimit-remaining") === "0")
    )
      throw Error("GitHub 429: rate limit");
    const data = await res.json();
    if (!res.ok) throw Error(`GitHub ${res.status}: ${data.message || res.statusText}`);
    return data;
  };
}

function validateBranch(branch) {
  if (
    !branch ||
    branch === "HEAD" ||
    branch.startsWith("-") ||
    branch.endsWith(".") ||
    branch.includes("..") ||
    branch.includes("@{") ||
    /[\x00-\x20\x7f~^:?*\[\\]/.test(branch) ||
    branch.split("/").some((s) => !s || s.startsWith(".") || s.endsWith(".lock"))
  )
    throw Error("Invalid Git branch");
}
async function head(api, branch) {
  validateBranch(branch);
  const ref = await api("/git/ref/heads/" + encodePath(branch));
  const commit = await api("/git/commits/" + ref.object.sha);
  return { sha: commit.sha, tree: commit.tree.sha };
}
async function fetchTree(api, sha, t) {
  const tree = await api("/git/trees/" + sha + "?recursive=1");
  if (tree.truncated) throw Error(t("Daftar berkas terlalu besar.", "File list is too large."));
  return tree.tree.filter((item) => item.type !== "tree");
}
export async function importGitHub({
  url,
  branch,
  token,
  signal,
  progress = () => {},
  t,
  revision,
}) {
  const repo = repository(url);
  const api = github(repo, token, signal);
  const info = await api("");
  branch = branch.trim() || info.default_branch;
  let remote = revision;
  if (!remote) {
    try {
      remote = await head(api, branch);
    } catch (error) {
      if (/^GitHub 409:.*empty/i.test(error.message)) {
        const empty = Error(
          t(
            "Repositori kosong. Tambahkan commit awal di GitHub lalu impor ulang.",
            "Empty repository. Add a first commit on GitHub, then retry import.",
          ),
        );
        empty.code = "EMPTY_REPOSITORY";
        throw empty;
      }
      throw error;
    }
  }
  const entries = await fetchTree(api, remote.tree, t);
  const blobs = entries.filter(
    (e) => e.type === "blob" && ["100644", "100755"].includes(e.mode) && eligible(e.path),
  );
  if (blobs.length > 200 || blobs.reduce((sum, e) => sum + e.size, 0) > 5_000_000)
    throw Error(t("Batas impor 200 berkas / 5 MB.", "Import limit: 200 files / 5 MB."));
  const base = Object.create(null),
    modes = Object.create(null);
  let count = 0;
  async function read(entry) {
    let bytes;
    if (info.private || token) {
      const blob = await api("/git/blobs/" + entry.sha);
      bytes = Uint8Array.from(atob(blob.content), (c) => c.charCodeAt(0));
    } else {
      const res = await fetch(
        `https://raw.githubusercontent.com/${repo}/${remote.sha}/${encodePath(entry.path)}`,
        { credentials: "omit", signal, redirect: "error", referrerPolicy: "no-referrer" },
      );
      if (!res.ok) throw Error(`GitHub ${res.status}: ${entry.path}`);
      bytes = new Uint8Array(await res.arrayBuffer());
    }
    if (bytes.length !== entry.size)
      throw Error(t("Ukuran tidak cocok: ", "Size mismatch: ") + entry.path);
    progress(++count, blobs.length);
    if (image(entry.path)) {
      const type = entry.path
        .split(".")
        .pop()
        .toLowerCase()
        .replace("jpg", "jpeg")
        .replace("ico", "x-icon");
      base[entry.path] = `data:image/${type};base64,` + btoa(strFromU8(bytes, true));
    } else {
      if (bytes.includes(0)) return;
      try {
        base[entry.path] = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      } catch {
        return;
      }
    }
    modes[entry.path] = entry.mode;
  }
  for (let i = 0; i < blobs.length; i += 5) await Promise.all(blobs.slice(i, i + 5).map(read));
  if (!Object.keys(base).length && !revision)
    throw Error(t("Tidak ada berkas yang didukung.", "No supported files."));
  return {
    ...emptyGit(),
    repo,
    branch,
    ...remote,
    base,
    modes,
    skipped: entries.filter((e) => !Object.hasOwn(base, e.path)).map((e) => e.path),
  };
}

export function changes(git, files) {
  const paths = new Set([...Object.keys(git.base), ...Object.keys(files)]);
  return [...paths]
    .filter(
      (p) =>
        eligible(p) &&
        (!p.endsWith("/.keep") || Object.hasOwn(git.base, p)) &&
        !git.skipped?.includes(p) &&
        at(files, p) !== at(git.base, p),
    )
    .sort()
    .map((path) => ({
      path,
      status: !Object.hasOwn(files, path) ? "D" : Object.hasOwn(git.base, path) ? "M" : "A",
    }));
}
export function commitFiles(git, files, selection, message) {
  const delta = changes(git, files).filter((change) => selection.includes(change.path));
  if (!message.trim() || !delta.length) throw Error("Empty commit");
  const base = { ...git.base };
  const entries = delta.map(({ path, status }) => {
    if (status === "D") delete base[path];
    else base[path] = files[path];
    return { path, value: at(base, path) };
  });
  return {
    ...git,
    upstream: git.upstream ?? (git.pending.length ? undefined : git.base),
    base,
    pending: [...git.pending, { message: message.trim(), entries }],
  };
}
async function treeEntry(api, { path, value }, modes) {
  const item = { path, type: "blob", mode: modes?.[path] === "100755" ? "100755" : "100644" };
  if (value === null) return { ...item, sha: null };
  let content = value;
  if (image(path)) {
    if (value === "/orbit.webp") {
      const image = await fetch("/orbit.webp");
      if (!image.ok) throw Error("orbit.webp");
      content = btoa(strFromU8(new Uint8Array(await image.arrayBuffer()), true));
    } else content = value.slice(value.indexOf(",") + 1);
    const blob = await api("/git/blobs", { encoding: "base64", content });
    return { ...item, sha: blob.sha };
  }
  return { ...item, content };
}

// Upload only reviewed commits. Nothing changes on the branch until the final fast-forward.
export async function pushGitHub(git, { token, url, branch, t }) {
  if (!token.trim() || !git.pending.length) throw Error("Missing credentials or commit");
  if (git.partial)
    throw Error(t("Lakukan Pull sebelum push berikutnya.", "Pull before the next push."));
  if (git.pending.some((commit) => commit.entries.some((entry) => !eligible(entry.path))))
    throw Error(
      t("Periksa berkas sensitif dalam antrean.", "Check sensitive files in queued commits."),
    );
  const repo = git.repo || repository(url);
  const api = github(repo, token.trim());
  branch = git.branch || branch.trim() || (await api("")).default_branch;
  let { sha, tree } = await head(api, branch);
  if (git.sha && sha !== git.sha)
    throw Error(
      t("Cabang berubah. Lakukan Pull sebelum push.", "Branch changed. Pull before pushing."),
    );
  let partial = git.partial;
  if (!git.repo) {
    const entries = await fetchTree(api, tree, t);
    partial = entries.length > 0;
    const collision = entries.find((e) =>
      git.pending.some((c) =>
        c.entries.some(
          ({ path }) =>
            e.path === path || path.startsWith(e.path + "/") || e.path.startsWith(path + "/"),
        ),
      ),
    );
    if (collision)
      throw Error(
        t(
          "Berkas sudah ada. Impor repo terlebih dahulu: ",
          "File already exists. Import the repo first: ",
        ) + collision.path,
      );
  }
  const history = [];
  for (const commit of git.pending) {
    const updates = [];
    for (const entry of commit.entries) updates.push(await treeEntry(api, entry, git.modes));
    if (updates.length) tree = (await api("/git/trees", { base_tree: tree, tree: updates })).sha;
    sha = (
      await api("/git/commits", {
        message: commit.message,
        tree,
        parents: commit.mergeParent ? [sha, commit.mergeParent] : [sha],
      })
    ).sha;
    history.unshift({ sha, message: commit.message });
  }
  await api("/git/refs/heads/" + encodePath(branch), { sha, force: false }, "PATCH");
  return {
    ...git,
    partial,
    repo,
    branch,
    sha,
    tree,
    upstream: undefined,
    pending: [],
    history: [...history, ...git.history].slice(0, 30),
  };
}

export async function listBranches(git, token, signal) {
  const api = github(git.repo, token, signal);
  const result = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await api(`/branches?per_page=100&page=${page}`);
    result.push(...batch.map((b) => b.name));
    if (batch.length < 100) break;
  }
  return result;
}
export async function createBranch(git, name, token) {
  const branch = name.trim();
  validateBranch(branch);
  if (!git.repo || !git.sha || !token?.trim()) throw Error("Missing remote, revision or token");
  await github(git.repo, token)("/git/refs", { ref: `refs/heads/${branch}`, sha: git.sha });
  return { ...git, branch };
}
const at = (files, path) => (Object.hasOwn(files, path) ? files[path] : null);
export function delta(a, b) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .sort()
    .filter((p) => at(a, p) !== at(b, p))
    .map((path) => ({ path, value: at(b, path) }));
}
function mergeFile(path, base, local, remote) {
  if (local === remote || base === remote) return { value: local };
  if (local === base) return { value: remote };
  if (
    base !== null &&
    local !== null &&
    remote !== null &&
    !image(path) &&
    Math.max(base.length, local.length, remote.length) < 150000
  ) {
    const lines = (s) => s.split(/(?<=\n)/);
    if ([local, base, remote].some((text) => lines(text).length > 4000)) return { draft: local };
    const result = diff3Merge(lines(local), lines(base), lines(remote));
    if (result.every((item) => item.ok))
      return { value: result.flatMap((item) => item.ok).join("") };
    return {
      draft: result
        .map(({ ok, conflict }) =>
          ok
            ? ok.join("")
            : `<<<<<<< LOCAL\n${conflict.a.join("")}\n=======\n${conflict.b.join("")}\n>>>>>>> INCOMING\n`,
        )
        .join(""),
    };
  }
  return { draft: local ?? remote ?? "" };
}
export function mergeFiles(base, local, remote, answers = {}, stage = 0) {
  const files = { ...remote },
    conflicts = [];
  for (const { path, value } of delta(base, local)) {
    const id = `${stage}:${path}`;
    const incoming = at(remote, path);
    const result = mergeFile(path, at(base, path), value, incoming);
    const resolved = Object.hasOwn(answers, id) ? answers[id] : result.value;
    if (resolved === undefined)
      conflicts.push({ id, path, local: value, incoming, draft: result.draft });
    else if (resolved === null) delete files[path];
    else files[path] = resolved;
  }
  if (!conflicts.length)
    for (const path of Object.keys(files)) {
      const parts = path.split("/");
      while (parts.length > 1) {
        parts.pop();
        if (Object.hasOwn(files, parts.join("/")))
          throw Error("File / directory conflict: " + path);
      }
    }
  return { files, conflicts };
}

// Reapply each queued commit separately, then reapply uncommitted work last.
export function integrate(plan, answers = {}) {
  const { git, files, remote, mode, ancestor, t } = plan;
  if (mode === "switch") return { git: remote, files: remote.base, conflicts: [] };
  if (mode === "merge") {
    const result = mergeFiles(ancestor, git.base, remote.base, answers);
    const commit = {
      message: `Merge ${remote.branch} into ${git.branch}`,
      mergeParent: remote.sha,
      entries: delta(git.base, result.files),
    };
    return {
      ...result,
      git: {
        ...git,
        upstream: git.base,
        base: result.files,
        modes: { ...remote.modes, ...git.modes },
        pending: [commit],
      },
    };
  }
  let before = ancestor,
    after = remote.base;
  const pending = [];
  for (const [i, commit] of git.pending.entries()) {
    const original = { ...before };
    for (const { path, value } of commit.entries) {
      if (value === null) delete original[path];
      else original[path] = value;
    }
    const result = mergeFiles(before, original, after, answers, i);
    if (result.conflicts.length) return result;
    const entries = delta(after, result.files);
    if (entries.length || commit.mergeParent) pending.push({ ...commit, entries });
    before = original;
    after = result.files;
  }
  const result = mergeFiles(git.base, files, after, answers, git.pending.length);
  const paths = new Set([
    ...Object.keys(result.files),
    ...pending.flatMap((commit) => commit.entries.map((e) => e.path)),
  ]);
  for (const path of remote.skipped || []) {
    for (const p of paths)
      if (path === p || path.startsWith(p + "/") || p.startsWith(path + "/"))
        throw Error(t("Berkas tidak didukung: ", "Unsupported file: ") + path);
  }
  return {
    ...result,
    git: { ...remote, history: git.history, upstream: remote.base, base: after, pending },
  };
}
export async function planSync(git, files, { mode, branch, token, signal, t, progress }) {
  if (!git.repo || !git.sha || !["pull", "switch", "merge"].includes(mode))
    throw Error("Invalid Git operation");
  if (mode !== "pull") {
    if (git.pending.length || changes(git, files).length)
      throw Error(
        t(
          "Commit dan push perubahan sebelum beralih atau merge.",
          "Commit and push your changes before switching or merging.",
        ),
      );
    if (delta(git.base, files).length)
      throw Error(
        t(
          "Cadangkan dan pindahkan berkas lokal yang tidak terlacak dahulu.",
          "Back up and move untracked local files first.",
        ),
      );
    if (git.partial && mode === "merge")
      throw Error(t("Lakukan Pull sebelum merge.", "Pull before merging."));
  }
  const api = github(git.repo, token, signal);
  const load = (branch, revision) =>
    importGitHub({ url: git.repo, token, branch, signal, t, progress, revision });
  const target = mode === "pull" ? git.branch : branch;
  const revision = await head(api, target);
  if (mode !== "switch" && !git.partial && git.sha === revision.sha) return null;
  let ancestor = git.upstream || git.base;
  if (mode === "merge") {
    const { merge_base_commit: common } = await api(`/compare/${git.sha}...${revision.sha}`);
    if (common.sha === revision.sha) return null;
    if (common.sha !== git.sha)
      ancestor = (await load(git.branch, { sha: common.sha, tree: common.commit.tree.sha })).base;
  } else if (mode === "pull" && git.pending.length && !git.upstream) {
    ancestor = (await load(git.branch, { sha: git.sha, tree: git.tree })).base;
  }
  const remote = await load(target, revision);
  if (mode === "merge" && (remote.skipped.length || git.skipped?.length))
    throw Error(
      t(
        "Merge dibatalkan: cabang memuat berkas yang tidak didukung.",
        "Merge blocked: unsupported files on one or both branches.",
      ),
    );
  return { git, files, mode, remote, ancestor, t };
}

export async function repoActivity(repo, kind, page, token, signal) {
  if (!["commits", "issues", "pulls", "tags"].includes(kind) || !Number.isInteger(page) || page < 1)
    throw Error("Invalid activity");
  const api = github(repo, token, signal);
  const rows = await api(
    `/${kind}?per_page=20&page=${page}${kind === "pulls" || kind === "issues" ? "&state=open" : ""}`,
  );
  return {
    more: rows.length === 20,
    items: rows
      .filter((row) => kind !== "issues" || !row.pull_request)
      .map((row) => ({
        ...(kind === "pulls" && { pr: row.number }),
        ...(["issues", "pulls"].includes(kind) &&
          typeof row.body === "string" && { description: row.body.slice(0, 4000) }),
        name:
          kind === "commits"
            ? `${row.sha.slice(0, 7)} · ${row.commit.message.split("\n")[0]}`
            : kind === "tags"
              ? row.name
              : `#${row.number} · ${row.title}`,
        url:
          `https://github.com/${repository(repo)}/` +
          (kind === "commits"
            ? `commit/${encodeURIComponent(row.sha)}`
            : kind === "tags"
              ? `tree/${encodeURIComponent(row.name)}`
              : `${kind === "issues" ? "issues" : "pull"}/${Number(row.number)}`),
      })),
  };
}
export async function pullFiles(repo, number, page, token, signal) {
  if (
    !Number.isSafeInteger(number) ||
    number < 1 ||
    !Number.isInteger(page) ||
    page < 1 ||
    page > 150
  )
    throw Error("Invalid pull request");
  const rows = await github(repo, token, signal)(`/pulls/${number}/files?per_page=20&page=${page}`);
  return {
    number,
    page,
    more: rows.length === 20 && page < 150,
    files: rows.map((row) => ({
      filename: String(row.filename),
      additions: row.additions,
      deletions: row.deletions,
      patch: typeof row.patch === "string" ? row.patch.slice(0, 16000) : null,
      truncated: row.patch?.length > 16000,
    })),
  };
}
export function createPullRequest(repo, token, { title, head, base, body }, signal) {
  validateBranch(head);
  validateBranch(base);
  if (!title.trim() || !token || head === base) throw Error("Check title, token and branches");
  return github(repo, token, signal)("/pulls", { title: title.trim(), head, base, body });
}
export function createIssue(repo, token, { title, body }, signal) {
  if (
    !token?.trim() ||
    !title?.trim() ||
    title.length > 256 ||
    typeof body !== "string" ||
    body.length > 16000
  )
    throw Error("Check issue, token and size");
  return github(repo, token, signal)("/issues", { title: title.trim(), body });
}
