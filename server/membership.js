import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createRateLimiter } from "./http.js";

export const roleSql = `CASE WHEN p.owner=$1 THEN 'owner' ELSE
  (SELECT e.role FROM editors e WHERE e.project=p.id AND e.member=$1) END`;
export const canWrite = (role) => ["owner", "admin", "editor"].includes(role);
const role = z.enum(["admin", "editor", "commenter", "viewer"]);
const member = z.string().min(1).max(256);
const schemas = {
  invite: z.strictObject({ email: z.email().max(254).toLowerCase(), role: role.default("editor") }),
  revoke: z.strictObject({ member }),
  role: z.strictObject({ member, role }),
  transfer: z.strictObject({ member, confirmName: z.string().min(1) }),
  cancel: z.strictObject({ invitation: z.uuid() }),
  resend: z.strictObject({ invitation: z.uuid() }),
  respond: z.strictObject({ invitation: z.uuid(), accept: z.boolean() }),
};
const missing = (res) => res.status(404).json({ message: "Access or invitation unavailable" });
const conflict = (res) =>
  res.status(409).json({ message: "Project changed. Refresh and try again." });

export function registerMembership(
  app,
  { pool, disconnectEditor, disconnectWorkspace, changing, reserve, notify },
) {
  const limit = createRateLimiter({ max: 40, byAccount: true });
  const recentlySent = new Set();
  function announce(res, invitation) {
    // Only report server configuration, never whether the email belongs to an account.
    recentlySent.add(invitation.id);
    setTimeout(() => recentlySent.delete(invitation.id), 60000).unref();
    void notify?.(invitation.id);
    return res.json({ ...invitation, mailEnabled: !!notify });
  }
  const generation = z.int().nonnegative().max(2147483647);
  app.post("/api/projects/:id/comment", async (req, res) => {
    const id = z.uuid().parse(req.params.id).toLowerCase();
    const body = z
      .strictObject({
        generation: z.int().nonnegative().max(2147483647),
        message: z.string().trim().min(1).max(1000),
        replyTo: z.uuid().optional(),
        path: z.string().max(180).optional(),
        lineNumber: z.int().positive().optional(),
        mentionId: member.optional(),
      })
      .parse(req.body);
    const {
      rows: [grant],
    } = await pool.query(
      `SELECT u.id,u.name FROM projects p LEFT JOIN "user" u ON u.id=$4 AND
        (u.id=p.owner OR EXISTS(SELECT 1 FROM editors m WHERE m.project=p.id AND m.member=u.id))
       WHERE p.id=$2 AND p.state='active' AND p.generation=$3 AND ${roleSql}='commenter'`,
      [req.account.id, id, body.generation, body.mentionId],
    );
    if (!grant || (body.mentionId && !grant.id)) return missing(res);
    if (changing.has(id)) return conflict(res);
    const status = await disconnectEditor.comment(id, req.account, body, grant.id ? grant : null);
    res.status(status).json(status === 201 ? { ok: true } : { message: "Comment not confirmed" });
  });
  app.get("/api/invitations", async (req, res) => {
    const { rows } = await pool.query(
      `SELECT i.id,i.project,i.role,i.generation,i.expires_at AS "expiresAt",p.name,u.name AS sender
       FROM project_invitations i JOIN projects p ON p.id=i.project
       JOIN "user" u ON u.id=i.sender JOIN "user" r ON r.id=i.recipient
       WHERE i.recipient=$1 AND r."emailVerified" AND lower(r.email)=i.address AND i.generation=p.generation
         AND p.state='active' AND i.expires_at>now() ORDER BY i.expires_at`,
      [req.account.id],
    );
    res.set("Cache-Control", "no-store").json(rows);
  });
  app.get("/api/projects/:id/editors", async (req, res) => {
    const { rows } = await pool.query(
      `WITH managed AS (SELECT p.id,p.generation,${roleSql} AS mine FROM projects p WHERE p.id=$2 AND p.state='active')
       SELECT u.email,e.member,e.role,null::uuid AS invitation,null::timestamptz AS "expiresAt"
       FROM managed p JOIN editors e ON p.id=e.project JOIN "user" u ON u.id=e.member
       WHERE p.mine IN ('owner','admin')
       UNION ALL
       SELECT i.address,CASE WHEN i.role='owner' THEN i.recipient END,i.role,i.id,i.expires_at
       FROM managed p JOIN project_invitations i ON i.project=p.id AND i.generation=p.generation
       WHERE i.expires_at>now()
       AND (p.mine='owner' OR (p.mine='admin' AND i.role NOT IN ('admin','owner')))`,
      [req.account.id, z.uuid().parse(req.params.id)],
    );
    res.set("Cache-Control", "no-store").json(rows);
  });

  for (const [action, schema] of Object.entries(schemas)) {
    app.post("/api/projects/:id/" + action, limit, async (req, res) => {
      const id = z.uuid().parse(req.params.id).toLowerCase(),
        actor = req.account.id;
      const body = schema.extend({ generation: generation.default(0) }).parse(req.body);
      // Single writer, same project barrier as archive/restore. Do not hold a
      // PostgreSQL connection during a Yjs drain (DB_POOL_MAX may be one).
      if (changing.has(id)) return conflict(res);
      let locked = false;
      try {
        const {
          rows: [project],
        } = await pool.query(
          `SELECT p.owner,p.name,p.generation,${roleSql} AS role FROM projects p WHERE p.id=$2 AND p.state='active'
           AND ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM project_invitations i WHERE i.id=$3 AND i.project=p.id AND i.recipient=$1))`,
          [actor, id, action === "respond" ? body.invitation : null],
        );
        if (!project || (action !== "respond" && !["owner", "admin"].includes(project.role)))
          return missing(res);
        if (changing.has(id) || project.generation !== body.generation) return conflict(res);
        changing.add(id);
        locked = true;
        const owner = actor === project.owner;
        if (action === "respond") {
          const args = [id, body.invitation, actor, project.generation];
          const condition = `project=$1 AND id=$2 AND recipient=$3 AND generation=$4 AND expires_at>now()
            AND EXISTS(SELECT 1 FROM "user" WHERE id=$3 AND "emailVerified" AND lower(email)=project_invitations.address)`;
          if (!body.accept) {
            const declined = await pool.query(
              `DELETE FROM project_invitations WHERE ${condition}`,
              args,
            );
            return declined.rowCount ? res.json({ ok: true }) : missing(res);
          }
          const {
            rows: [invitation],
          } = await pool.query(`SELECT role FROM project_invitations WHERE ${condition}`, args);
          if (!invitation) return missing(res);
          if (invitation.role === "owner") {
            return await transfer(id, actor, project, body.invitation, res);
          }
          const grant = await pool.query(
            `WITH accepted AS (DELETE FROM project_invitations WHERE ${condition} AND role<>'owner'
             RETURNING project,recipient,role)
             INSERT INTO editors(project,member,role) SELECT project,recipient,role FROM accepted
             ON CONFLICT DO NOTHING`,
            args,
          );
          return grant.rowCount ? res.json({ ok: true }) : missing(res);
        }
        if (action === "resend") {
          // A sender can explicitly reissue a pending invitation after registration.
          // Never reassign an invitation already bound to a different account.
          const {
            rows: [pending],
          } = await pool.query(
            `SELECT id FROM project_invitations WHERE project=$1 AND id=$2 AND generation=$3
             AND expires_at>now() AND ($4 OR role NOT IN ('admin','owner'))`,
            [id, body.invitation, project.generation, owner],
          );
          if (!pending) return missing(res);
          if (recentlySent.has(pending.id))
            return res.status(429).json({ message: "Wait before resending" });
          await pool.query(
            `UPDATE project_invitations i SET recipient=u.id FROM "user" u
             WHERE i.id=$1 AND i.recipient IS NULL AND i.role<>'owner'
             AND u."emailVerified" AND lower(u.email)=i.address
             AND u.id<>i.sender AND u.id<>$2 AND u.id<>$3
             AND NOT EXISTS (SELECT 1 FROM editors e WHERE e.project=i.project AND e.member=u.id)`,
            [pending.id, project.owner, actor],
          );
          return announce(res, pending);
        }
        if (action === "cancel") {
          const cancelled = await pool.query(
            `DELETE FROM project_invitations WHERE project=$1 AND id=$2
             AND ($3 OR role NOT IN ('owner','admin'))`,
            [id, body.invitation, owner],
          );
          return cancelled.rowCount ? res.json({ ok: true }) : missing(res);
        }
        if (action === "invite" || action === "transfer") {
          const transferRequest = action === "transfer";
          if (transferRequest && (!owner || body.confirmName !== project.name))
            return conflict(res);
          if (body.role === "admin" && !owner) return missing(res);
          // Keep the submitted address pending even if there is no eligible
          // account. Only an already verified, bound user can ever accept.
          await pool.query("DELETE FROM project_invitations WHERE expires_at<=now()");
          const invited = await pool.query(
            `INSERT INTO project_invitations(id,project,sender,recipient,role,generation,address)
             SELECT $1,$2,$3,u.id,$4,$5,${transferRequest ? "lower(u.email)" : "$6"} FROM (VALUES (1)) AS target(n)
             LEFT JOIN "user" u ON u."emailVerified" AND ${transferRequest ? "u.id=$6" : "lower(u.email)=$6"}
             LEFT JOIN editors e ON e.project=$2 AND e.member=u.id
             WHERE u.id IS DISTINCT FROM $3 AND u.id IS DISTINCT FROM $7
             AND ${transferRequest ? "e.role IN ('admin','editor')" : "e.member IS NULL"}
             ON CONFLICT(project,address) DO UPDATE SET id=excluded.id,sender=excluded.sender,recipient=excluded.recipient,
             role=excluded.role,generation=excluded.generation,expires_at=excluded.expires_at
             WHERE project_invitations.expires_at<=now() OR project_invitations.generation<>excluded.generation
             RETURNING id,expires_at AS "expiresAt"`,
            [
              randomUUID(),
              id,
              actor,
              transferRequest ? "owner" : body.role,
              project.generation,
              transferRequest ? body.member : body.email,
              project.owner,
            ],
          );
          if (!invited.rowCount)
            return res.status(400).json({
              message: "Check the verified account, current access and pending invitations.",
            });
          return announce(res, invited.rows[0]);
        }
        if (body.member === actor || (!owner && body.role === "admin")) return missing(res);
        const change = action === "role" ? "UPDATE editors SET role=$4" : "DELETE FROM editors";
        const args = [id, body.member, owner];
        if (action === "role") args.push(body.role);
        const result = await pool.query(
          `WITH changed AS (${change} WHERE project=$1 AND member=$2 AND ($3 OR role<>'admin') RETURNING member),
           cleared AS (DELETE FROM project_invitations WHERE project=$1 AND
            (sender IN (SELECT member FROM changed) OR recipient IN (SELECT member FROM changed)))
           SELECT member FROM changed`,
          args,
        );
        if (!result.rowCount) return missing(res);
        disconnectWorkspace(id, body.member);
        await disconnectEditor(id, body.member);
        res.json({ ok: true });
      } finally {
        if (locked) changing.delete(id);
      }
    });
  }

  async function transfer(id, recipient, project, invitation, res) {
    disconnectWorkspace(id);
    await disconnectEditor(id);
    const {
      rows: [row],
    } = await pool.query("SELECT octet_length(snapshot) AS bytes FROM projects WHERE id=$1", [id]);
    const incoming = await reserve(recipient);
    try {
      const outgoing = await reserve(project.owner);
      try {
        if (!incoming.accept(row.bytes))
          return res.status(507).json({ message: "Cloud storage quota exceeded" });
        const moved = await pool.query(
          `WITH moved AS (
             UPDATE projects SET owner=$2,generation=generation+1,copy_id=NULL,copy_hash=NULL,updated_at=now()
             WHERE id=$1 AND owner=$3 AND generation=$4 AND state='active'
             AND EXISTS(SELECT 1 FROM editors WHERE project=$1 AND member=$2 AND role IN ('admin','editor'))
             AND EXISTS(SELECT 1 FROM project_invitations i JOIN "user" u ON u.id=i.recipient
               WHERE i.id=$5 AND i.sender=$3 AND i.recipient=$2 AND i.project=$1 AND i.generation=$4
               AND i.role='owner' AND i.expires_at>now() AND u."emailVerified" AND lower(u.email)=i.address)
             RETURNING id
           ), former AS (INSERT INTO editors(project,member,role) SELECT id,$3,'editor' FROM moved),
           cleared AS (DELETE FROM project_invitations WHERE project IN (SELECT id FROM moved))
           DELETE FROM editors WHERE project IN (SELECT id FROM moved) AND member=$2`,
          [id, recipient, project.owner, project.generation, invitation],
        );
        if (!moved.rowCount) {
          incoming.committed(0);
          return conflict(res);
        }
        outgoing.removed(row.bytes);
        return res.json({ ok: true });
      } finally {
        outgoing.release();
      }
    } finally {
      incoming.release();
    }
  }
}
