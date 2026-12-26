import { fromNodeHeaders } from "better-auth/node";
import { z } from "zod";
import * as Y from "yjs";
import { snapshot } from "../src/collaboration/documents.js";
import { createRateLimiter } from "./http.js";
import { roleSql } from "./membership.js";

function device(agent = "") {
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Firefox/.test(agent)
      ? "Firefox"
      : /Chrome/.test(agent)
        ? "Chrome"
        : /Safari/.test(agent)
          ? "Safari"
          : "Browser";
  const system = /Android|iPhone|iPad|Windows|Macintosh|Linux/.exec(agent)?.[0];
  return system ? `${browser} · ${system}` : browser;
}

export function registerAccount(app, { pool, auth, disconnectEditor, disconnectWorkspace }) {
  app.use("/api/account", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/api/account", async (req, res) => {
    const id = req.account.id;
    const { rows } = await pool.query(
      `SELECT id,"createdAt","userAgent" FROM session WHERE "userId"=$1 AND "expiresAt">now() ORDER BY "createdAt" DESC`,
      [id],
    );
    const linked = await auth.api.listUserAccounts({ headers: fromNodeHeaders(req.headers) });
    res.json({
      providers: linked.filter((item) => item.userId === id).map((item) => item.providerId),
      sessions: rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt,
        device: device(row.userAgent),
        current: row.id === req.loginSession.id,
      })),
    });
  });
  app.post("/api/account/profile", createRateLimiter({ max: 15, byAccount: true }), async (req, res) => {
    if (!req.account.emailVerified || !req.loginSession.otpLogin) return res.sendStatus(403);
    const profile = z.strictObject({
      username: z.string().trim().regex(/^[a-zA-Z0-9_]{3,24}$/).toLowerCase(),
      name: z.string().trim().min(1).max(60),
      avatarTone: z.int().min(0).max(5),
    }).safeParse(req.body);
    if (!profile.success) return res.status(400).json({ message: "Invalid profile" });
    const { username, name, avatarTone } = profile.data;
    try {
      const { rowCount } = await pool.query(
        `UPDATE "user" SET username=$2, name=$3, "avatarTone"=$4, "updatedAt"=now()
         WHERE id=$1 AND username IS NULL`,
        [req.account.id, username, name, avatarTone],
      );
      // Another tab may already have finished onboarding for this account.
      res.json({ saved: rowCount === 1 });
    } catch (err) {
      if (err.code === "23505" && err.constraint === "ares_username_unique")
        return res.status(409).json({ message: "Username taken" });
      throw err;
    }
  });
  app.post("/api/account/revoke", async (req, res) => {
    const { id } = z.strictObject({ id: z.string().min(1).max(256) }).parse(req.body);
    const { rowCount } = await pool.query(
      `DELETE FROM session WHERE "userId"=$1 AND id=$2 AND id<>$3`,
      [req.account.id, id, req.loginSession.id],
    );
    if (rowCount) disconnectEditor.session(req.account.id, (session) => session === id);
    res.status(rowCount ? 200 : 404).json({ ok: !!rowCount });
  });
  app.get(
    "/api/account/export",
    createRateLimiter({ max: 5, byAccount: true }),
    async (req, res) => {
      const { id, email, username, name, avatarTone, createdAt } = req.account;
      const { rows: projects } = await pool.query(
        `SELECT p.id,p.name,p.state,${roleSql} AS role,f.description,f.favorite,f.opened_at,f.read_ids
       FROM projects p LEFT JOIN project_preferences f ON f.project=p.id AND f.member=$1
       WHERE p.owner=$1 OR (p.state='active' AND EXISTS(
         SELECT 1 FROM editors e WHERE e.project=p.id AND e.member=$1))`,
        [id],
      );
      const { rows } = await pool.query(`SELECT "providerId" FROM account WHERE "userId"=$1`, [id]);
      res.json({
        profile: { email, username, name, avatarTone, createdAt },
        providers: rows.map((a) => a.providerId),
        projects,
      });
    },
  );
  // Read one durable snapshot at a time, including archived and trashed projects.
  app.get("/api/account/export/:id", async (req, res) => {
    const {
      rows: [project],
    } = await pool.query("SELECT snapshot FROM projects WHERE owner=$1 AND id=$2", [
      req.account.id,
      z.uuid().parse(req.params.id),
    ]);
    if (!project) return res.status(404).json({ message: "Project unavailable" });
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, project.snapshot);
      res.json({
        files: snapshot(doc.getMap("files")),
        discussion: doc.getArray("discussion").toArray(),
        resolved: doc.getMap("resolved").toJSON(),
      });
    } finally {
      doc.destroy();
    }
  });
  app.post(
    "/api/account/delete",
    createRateLimiter({ max: 4, byAccount: true }),
    async (req, res) => {
      const { confirmEmail } = z.strictObject({ confirmEmail: z.email() }).parse(req.body);
      if (
        !req.account.emailVerified ||
        confirmEmail !== req.account.email ||
        Date.now() - new Date(req.loginSession.createdAt).getTime() > 600000
      )
        return res.status(403).json({ message: "Confirm email and sign in again" });
      const id = req.account.id;
      if ((await pool.query("SELECT 1 FROM projects WHERE owner=$1 LIMIT 1", [id])).rowCount)
        return res.status(409).json({ message: "Transfer or remove owned projects first" });
      const { rows } = await pool.query("SELECT project FROM editors WHERE member=$1", [id]);
      await auth.api.deleteUser({ headers: fromNodeHeaders(req.headers), body: {} });
      for (const { project } of rows) {
        disconnectWorkspace(project, id);
        await disconnectEditor(project, id);
      }
      res.json({ ok: true });
    },
  );
}
