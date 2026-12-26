import { createHash, randomUUID } from "node:crypto";
import * as Y from "yjs";
import { z } from "zod";
import { valid } from "../src/projects/files.js";

const project = z.object({
  name: z.string().trim().min(1).max(100),
  copyId: z.uuid().optional(),
  files: z.record(z.string().refine(valid), z.string()).refine((f) => Object.keys(f).length <= 200),
});

async function insertProject(pool, reserve, owner, name, snapshot, copyId, digest, source) {
  const budget = await reserve(owner);
  try {
    const fits = budget.accept(snapshot.length);
    if (fits) {
      const result = await pool.query(
        `INSERT INTO projects(id,name,owner,snapshot,copy_id,copy_hash)
         SELECT $1,$2,$3,$4,$5,$6
         WHERE $7::uuid IS NULL OR EXISTS (
           SELECT 1 FROM projects WHERE id=$7 AND owner=$3 AND generation=$8 AND state='active'
         )
         ON CONFLICT(owner,copy_id) DO NOTHING RETURNING id,name,owner,generation`,
        [randomUUID(), name, owner, snapshot, copyId, digest, source?.id, source?.generation],
      );
      if (result.rowCount) return { status: 201, data: result.rows[0] };
      budget.committed(0);
    }
    // A retry of a successful copy consumes no additional bytes, even at the limit.
    if (copyId) {
      const { rows } = await pool.query(
        "SELECT id,name,owner,generation,copy_hash,state FROM projects WHERE owner=$1 AND copy_id=$2",
        [owner, copyId],
      );
      if (rows.length) {
        const { copy_hash, state, ...data } = rows[0];
        if (state === "active" && copy_hash === digest) return { status: 200, data };
        return { status: 409, data: { message: "Copy request changed" } };
      }
    }
    return fits
      ? { status: 409, data: { message: "Project changed. Refresh the dashboard." } }
      : { status: 507, data: { message: "Cloud storage quota exceeded" } };
  } finally {
    budget.release();
  }
}

export async function copyProject(pool, owner, body, reserve) {
  const { name, files, copyId } = project.parse(body);
  const entries = Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const digest = copyId
    ? createHash("sha256")
        .update(JSON.stringify([name, entries]))
        .digest("hex")
    : null;
  const doc = new Y.Doc();
  let snapshot;
  try {
    const list = doc.getMap("files");
    doc.transact(() => {
      for (const [path, text] of entries) list.set(path, new Y.Text(text));
    });
    snapshot = Buffer.from(Y.encodeStateAsUpdate(doc));
  } finally {
    doc.destroy();
  }
  return insertProject(pool, reserve, owner, name, snapshot, copyId, digest);
}

const change = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["archive", "trash", "restore"]), generation: z.int().nonnegative() }),
  z.object({
    action: z.literal("delete"),
    generation: z.int().nonnegative(),
    confirmName: z.string(),
  }),
  z.object({
    action: z.literal("duplicate"),
    generation: z.int().nonnegative(),
    name: project.shape.name,
    copyId: z.uuid(),
  }),
]);

export function lifecycle(pool, disconnect, disconnectWorkspace, changing, reserve) {
  return async (req, res) => {
    const id = z.uuid().parse(req.params.id).toLowerCase();
    const owner = req.account.id;
    const { action, generation, confirmName, name, copyId } = change.parse(req.body);
    const conflict = () =>
      res.status(409).json({ message: "Project changed. Refresh the dashboard." });
    const result = await pool.query(
      "SELECT name,state,generation FROM projects WHERE id=$1 AND owner=$2",
      [id, owner],
    );
    const current = result.rows[0];
    if (!current) return res.status(404).json({ message: "Project not found" });
    if (changing.has(id)) return conflict();
    const next = { archive: "archived", trash: "trashed", restore: "active" }[action];
    if (next && current.state === next && current.generation === generation + 1)
      return res.json({ id, owner, ...current });
    if (current.generation !== generation) return conflict();
    if (action === "duplicate") {
      if (current.state !== "active") return conflict();
      const hash = createHash("sha256")
        .update(JSON.stringify(["duplicate", id, generation, name]))
        .digest("hex");
      const snapshot =
        (await disconnect.snapshot(id)) ??
        (
          await pool.query(
            "SELECT snapshot FROM projects WHERE id=$1 AND owner=$2 AND generation=$3 AND state='active'",
            [id, owner, generation],
          )
        ).rows[0]?.snapshot;
      if (!snapshot) return conflict();
      const { status, data } = await insertProject(
        pool,
        reserve,
        owner,
        name,
        snapshot,
        copyId,
        hash,
        { id, generation },
      );
      return res.status(status).json(data);
    }
    if (action === "delete") {
      const budget = await reserve(owner);
      try {
        const removed = await pool.query(
          "DELETE FROM projects WHERE id=$1 AND owner=$2 AND generation=$3 AND state='trashed' AND name=$4 RETURNING octet_length(snapshot) AS bytes",
          [id, owner, generation, confirmName],
        );
        if (!removed.rowCount) return conflict();
        budget.removed(removed.rows[0].bytes);
        return res.json({ id, deleted: true });
      } finally {
        budget.release();
      }
    }
    if (current.state === next || (action === "archive" && current.state !== "active"))
      return conflict();
    changing.add(id);
    try {
      if (current.state === "active") {
        disconnectWorkspace(id);
        await disconnect(id);
      }
      const updated = await pool.query(
        `UPDATE projects SET state=$4,generation=generation+1,updated_at=now()
         WHERE id=$1 AND owner=$2 AND generation=$3 RETURNING id,name,owner,state,generation`,
        [id, owner, generation, next],
      );
      return updated.rowCount ? res.json(updated.rows[0]) : conflict();
    } finally {
      changing.delete(id);
    }
  };
}

// One API process. Rooms and HTTP copies share the same reservation until the
// last writer finishes. An editor always spends the project owner's budget.
export function storageQuota(pool, env = process.env) {
  const bytes = z.coerce.number().int().positive();
  const projectLimit = bytes
    .max(8 * 1024 ** 2)
    .default(8 * 1024 ** 2)
    .parse(env.PROJECT_MAX_BYTES);
  const ownerLimit = bytes.default(100 * 1024 ** 2).parse(env.ACCOUNT_MAX_BYTES);
  const accounts = new Map();

  return async function reserve(owner, initial = 0) {
    let account = accounts.get(owner);
    if (!account) {
      account = { writers: 0, used: 0 };
      account.ready = pool
        .query(
          "SELECT COALESCE(sum(octet_length(snapshot)),0) AS used FROM projects WHERE owner=$1",
          [owner],
        )
        .then(({ rows }) => {
          account.used = Number(rows[0].used);
          if (!Number.isSafeInteger(account.used)) throw Error("Invalid storage usage");
        });
      accounts.set(owner, account);
    }
    account.writers++;
    function release() {
      if (!--account.writers) accounts.delete(owner);
    }
    try {
      await account.ready;
    } catch (error) {
      release();
      throw error;
    }
    let allocated = initial;
    return {
      // Do not spend freed bytes until the smaller snapshot is durable.
      accept(size) {
        if (size <= allocated) return true;
        if (size > projectLimit || account.used + size - allocated > ownerLimit) return false;
        account.used += size - allocated;
        allocated = size;
        return true;
      },
      committed(size) {
        account.used += size - allocated;
        allocated = size;
      },
      removed(size) {
        account.used -= size;
      },
      release,
    };
  };
}
