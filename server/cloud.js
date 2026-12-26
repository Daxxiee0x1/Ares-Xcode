import { workspaceBridge } from "./workspaces.js";
import "dotenv/config";
import http from "node:http";
import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { migrate, ready } from "./database.js";
import { copyProject, lifecycle, storageQuota } from "./projects.js";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { emailOTP } from "better-auth/plugins";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { transactionalMail, notifyInvitation } from "./mail.js";
import { otpEmail } from "./emailTemplates.js";
import pg from "pg";
import { z } from "zod";
import { readDatabaseEnv, publicOrigin } from "./env.js";
import { createRateLimiter } from "./http.js";
import { registerRunner, interactive } from "./runner.js";
import { registerGitHub } from "./github.js";
import { registerSuggestions } from "./copilot/suggestions.js";
import { subscribe } from "./sync.js";
import { registerMembership, roleSql, canWrite } from "./membership.js";
import { registerAccount } from "./account.js";
import { registerRelay, relayPolicy } from "./aiRelay.js";
import { providers } from "../src/ai/provider.js";

const config = readDatabaseEnv();
const pool = new pg.Pool(config);
pool.on("error", () => console.error("Database connection interrupted"));
const env = process.env;
const origin = publicOrigin("APP_URL");
const baseURL = publicOrigin("BETTER_AUTH_URL");
const secret = z.string().min(32).parse(env.BETTER_AUTH_SECRET);
const socialProviders = {};
for (const name of ["github", "google"]) {
  const clientId = env[name.toUpperCase() + "_CLIENT_ID"],
    clientSecret = env[name.toUpperCase() + "_CLIENT_SECRET"];
  if (clientId && clientSecret) socialProviders[name] = { clientId, clientSecret };
}
const mail = transactionalMail(pool, env);
const cooldowns = new Set();
const auth = betterAuth({
  appName: "Ares Xcode",
  database: pool,
  baseURL,
  secret,
  trustedOrigins: [origin],
  socialProviders,
  account: { encryptOAuthTokens: true },
  user: {
    additionalFields: {
      avatarTone: { type: "number", required: false },
      username: { type: "string", required: false, input: false },
    },
    deleteUser: { enabled: true },
  },
  session: {
    additionalFields: { otpLogin: { type: "boolean", required: false, input: false } },
  },
  databaseHooks: {
    session: {
      create: {
        async before(session, ctx) {
          return { data: { ...session, otpLogin: ctx?.path === "/sign-in/email-otp" } };
        },
      },
    },
  },
  disabledPaths: [
    "/get-access-token",
    "/refresh-token",
    "/list-sessions",
    "/delete-user",
    "/delete-user/callback",
  ],
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (
        ctx.path === "/update-user" &&
        ctx.body?.avatarTone !== undefined &&
        !z.int().min(0).max(5).safeParse(ctx.body.avatarTone).success
      )
        throw new APIError("BAD_REQUEST", { message: "Invalid avatar color" });
      if (ctx.path === "/update-user" && ctx.body?.name !== undefined) {
        const name = z.string().trim().min(1).max(60).safeParse(ctx.body.name);
        if (!name.success) throw new APIError("BAD_REQUEST", { message: "Invalid display name" });
        ctx.body.name = name.data;
      }
      if (!mail || ctx.path !== "/email-otp/send-verification-otp") return;
      const parsed = z.email().max(254).safeParse(ctx.body?.email);
      if (!parsed.success) return;
      const address = parsed.data.toLowerCase();
      if (cooldowns.has(address))
        throw new APIError("TOO_MANY_REQUESTS", {
          message: "Wait before requesting another code.",
        });
      cooldowns.add(address);
      setTimeout(() => cooldowns.delete(address), 30000).unref();
    }),
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    customRules: { "/email-otp/send-verification-otp": { window: 60, max: 3 } },
  },
  plugins: mail
    ? [
        emailOTP({
          otpLength: 6,
          expiresIn: 300,
          allowedAttempts: 5,
          storeOTP: "hashed",
          async sendVerificationOTP({ email, otp }) {
            try {
              await mail(email, otpEmail(origin, otp));
            } catch {
              throw new APIError("SERVICE_UNAVAILABLE", {
                message: "Email unavailable. Try again later.",
              });
            }
          },
        }),
      ]
    : [],
});

const access =
  "(p.owner=$1 OR EXISTS(SELECT 1 FROM editors e WHERE e.project=p.id AND e.member=$1))";
const session = (req) => auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
const changing = new Set();
async function authorize(req, id, generation) {
  if (changing.has(id)) return false;
  const account = await session(req);
  if (!account) return false;
  const { rows } = await pool.query(
    `SELECT ${roleSql} AS role FROM projects p WHERE p.id=$2 AND p.state='active'
    AND ($3::integer IS NULL OR p.generation=$3) AND ${access}`,
    [account.user.id, id, generation],
  );
  if (changing.has(id) || !rows[0]?.role) return null;
  const scope = JSON.stringify([
    "ares-draft-v1",
    origin,
    account.user.id,
    account.session.id,
    id,
    generation,
  ]);
  return {
    id: account.user.id,
    role: rows[0].role,
    session: account.session.id,
    draftKey: createHmac("sha256", secret).update(scope).digest("base64"),
  };
}
export function createCloudServer() {
  const reserve = storageQuota(pool);
  const app = express();
  if (env.TRUST_PROXY === "1") app.set("trust proxy", 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          connectSrc: [
            "'self'",
            "https://api.github.com",
            "https://raw.githubusercontent.com",
            "https://open-vsx.org",
            "https://openvsx.eclipsecontent.org",
            ...Object.values(providers).map((url) => new URL(url).origin),
            ...(env.TOOL_ORIGINS || "")
              .split(",")
              .filter(Boolean)
              .map((value) => {
                const url = new URL(value.trim());
                if (!["https:", "wss:"].includes(url.protocol))
                  throw Error("TOOL_ORIGINS requires https or wss");
                return url.origin;
              }),
            new URL(baseURL).origin.replace(/^http/, "ws"),
          ],
          imgSrc: ["'self'", "data:", "blob:", "https://open-vsx.org", "https://openvsx.eclipsecontent.org"],
          mediaSrc: ["'self'", "blob:"],
        },
      },
    }),
    cors({ origin, credentials: true }),
  );
  app.get("/healthz", (_req, res) => res.json({ ok: true }));
  app.get("/readyz", async (_req, res) => {
    const ok = await ready(pool).catch(() => false);
    res
      .set("Cache-Control", "no-store")
      .status(ok ? 200 : 503)
      .json({ ok });
  });
  // Frequent typing and feedback must not exhaust the quota for saves and login.
  const standardLimit = createRateLimiter();
  const suggestionLimit = createRateLimiter({ max: 960 });
  app.use(
    "/api",
    (_req, res, next) => {
      res.set("Cache-Control", "private, no-store");
      next();
    },
    (req, res, next) =>
      (req.path.startsWith("/copilot/") ? suggestionLimit : standardLimit)(req, res, next),
  );
  const relay = relayPolicy(env);
  const suggestionsEnabled = env.COPILOT_SUGGESTIONS === "1";
  app.get("/api/providers", (req, res) => {
    const methods = [...Object.keys(socialProviders), ...(mail ? ["email"] : [])];
    res.json(req.query.features === "1" ? { methods, suggestionsEnabled, relay } : methods);
  });
  app.post(["/api/auth/sign-out", "/api/auth/revoke-other-sessions"], async (req, res, next) => {
    const login = await session(req);
    const others = req.path.endsWith("revoke-other-sessions");
    if (login)
      res.once("finish", () => {
        if (res.statusCode < 300)
          disconnectEditor.session(login.user.id, (id) =>
            others ? id !== login.session.id : id === login.session.id,
          );
      });
    next();
  });
  app.all("/api/auth/*splat", toNodeHandler(auth));
  app.use(
    "/api",
    async (req, res, next) => {
      if (req.method !== "GET" && req.headers.origin !== origin) return res.sendStatus(403);
      const account = await session(req);
      if (!account) return res.status(401).json({ message: "Sign in required" });
      req.account = account.user;
      req.loginSession = account.session;
      next();
    },
    express.json({ limit: "8mb" }),
  );
  const suggestions = registerSuggestions(app, suggestionsEnabled);
  registerRunner(app, env.PISTON_URL);
  registerRelay(app, relay, origin, env);
  registerGitHub(app, {
    copilot: process.argv.includes("--copilot"),
    async accessToken(req) {
      const headers = fromNodeHeaders(req.headers);
      const accounts = await auth.api.listUserAccounts({ headers });
      const github = accounts.find((a) => a.providerId === "github" && a.userId === req.account.id);
      if (!github) return null;
      const result = await auth.api.getAccessToken({ headers, body: { accountId: github.id } });
      return result.accessToken;
    },
  });
  app.get("/api/workspace", (_req, res) =>
    res.json({ enabled: !!(env.WORKSPACE_URL && env.WORKSPACE_TOKEN) }),
  );
  app.get("/api/projects", async (req, res) => {
    const state = z
      .enum(["active", "archived", "trashed"])
      .default("active")
      .parse(req.query.state);
    const { rows } = await pool.query(
      `SELECT p.id,p.name,p.owner,p.generation,p.state,${roleSql} AS role,f.favorite,f.description,
        f.opened_at AS "openedAt",f.read_ids AS "readIds"
        FROM projects p LEFT JOIN project_preferences f ON f.project=p.id AND f.member=$1 WHERE state=$2 AND
        ${state === "active" ? access : "p.owner=$1"} ORDER BY updated_at DESC`,
      [req.account.id, state],
    );
    res.set("Cache-Control", "no-store").json(rows);
  });
  app.post("/api/projects", async (req, res) => {
    const { status, data } = await copyProject(pool, req.account.id, req.body, reserve);
    res.status(status).json(data);
  });
  app.post("/api/projects/:id/preferences", async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { generation, favorite, description, opened, readIds } = z
      .strictObject({
        generation: z.int().min(0).max(2147483647),
        favorite: z.boolean().optional(),
        description: z
          .string()
          .trim()
          .max(280)
          .regex(/^[^\0]*$/)
          .optional(),
        opened: z.literal(true).optional(),
        readIds: z.array(z.uuid()).min(1).max(200).optional(),
      })
      .parse(req.body);
    if ([favorite, description, opened, readIds].every((v) => v === undefined))
      return res.status(400).json({ message: "Missing preference" });
    const { rows } = await pool.query(
      `INSERT INTO project_preferences AS f (member,project,favorite,description,opened_at,read_ids)
       SELECT $1,p.id,$4,$5,CASE WHEN $6 THEN now() END,COALESCE($7::uuid[],'{}')
       FROM projects p WHERE p.id=$2 AND p.generation=$3 AND p.state='active' AND ${access}
       ON CONFLICT (member,project) DO UPDATE SET
         favorite=COALESCE(EXCLUDED.favorite,f.favorite),
         description=COALESCE(EXCLUDED.description,f.description),
         opened_at=COALESCE(EXCLUDED.opened_at,f.opened_at),
         read_ids=CASE WHEN $7::uuid[] IS NULL THEN f.read_ids ELSE ARRAY(
           SELECT mid FROM unnest(EXCLUDED.read_ids || f.read_ids) WITH ORDINALITY AS m(mid,seq)
           GROUP BY mid ORDER BY min(seq) LIMIT 200
         ) END
       RETURNING favorite,description,opened_at AS "openedAt",read_ids AS "readIds"`,
      [
        req.account.id,
        id,
        generation,
        favorite,
        description,
        opened,
        readIds ? [...new Set(readIds)] : null,
      ],
    );
    if (!rows.length) return res.status(404).json({ message: "Project not found" });
    res.set("Cache-Control", "no-store").json(rows[0]);
  });
  app.get("/api/projects/:id/participants", async (req, res) => {
    const { rows } = await pool.query(
      `SELECT u.id,u.name FROM projects p JOIN "user" u
       ON u.id=p.owner OR EXISTS(SELECT 1 FROM editors e WHERE e.project=p.id AND e.member=u.id)
       WHERE p.id=$2 AND p.state='active' AND ${access} ORDER BY u.name,u.id`,
      [req.account.id, z.uuid().parse(req.params.id)],
    );
    if (!rows.length) return res.status(404).json({ message: "Project not found" });
    res.set("Cache-Control", "no-store").json(rows);
  });
  app.post("/api/projects/:id/rename", async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { name, generation } = z
      .strictObject({
        name: z.string().trim().min(1).max(100),
        generation: z.int().min(0).max(2147483647),
      })
      .parse(req.body);
    const result = await pool.query(
      "UPDATE projects SET name=$1, updated_at=CASE WHEN name=$1 THEN updated_at ELSE now() END WHERE id=$2 AND owner=$3 AND state='active' AND generation=$4 RETURNING id,name,owner,generation",
      [name, id, req.account.id, generation],
    );
    if (!result.rowCount) return res.status(404).json({ message: "Project not found" });
    res.json(result.rows[0]);
  });
  const server = http.createServer(app);
  const disconnectWorkspace = workspaceBridge(server, {
    url: env.WORKSPACE_URL,
    token: env.WORKSPACE_TOKEN,
    origin,
    authorize: async (...args) => {
      const grant = await authorize(...args);
      return canWrite(grant?.role) ? grant.id : null;
    },
  });
  const disconnectEditor = subscribe(server, { pool, origin, authorize, reserve });
  const revokeSession = disconnectEditor.session;
  disconnectEditor.session = (user, match) => {
    suggestions.revoke(user, match);
    return revokeSession(user, match);
  };
  registerMembership(app, {
    pool,
    disconnectEditor,
    disconnectWorkspace,
    changing,
    reserve,
    notify:
      mail && (env.INVITE_MAIL ?? "1") === "1"
        ? (id) => notifyInvitation(pool, mail, origin, id)
        : undefined,
  });
  registerAccount(app, { pool, auth, disconnectEditor, disconnectWorkspace });
  app.post(
    "/api/projects/:id/lifecycle",
    lifecycle(pool, disconnectEditor, disconnectWorkspace, changing, reserve),
  );
  app.use("/api", (_req, res) => res.status(404).json({ message: "Not found" }));
  app.use((_err, req, res, next) => {
    if (res.headersSent) return next(_err);
    if (_err.status === 413) return res.status(413).json({ message: "Project too large" });
    const bad = _err instanceof z.ZodError || _err.status === 400;
    res.status(bad ? 400 : 500).json({ message: bad ? "Invalid project data" : "Request failed" });
  });
  const preview = fileURLToPath(new URL("../dist/preview.html", import.meta.url));
  app.use(
    express.static(fileURLToPath(new URL("../dist/", import.meta.url)), {
      setHeaders(res, path) {
        // The preview has an opaque origin. Keep the IDE's own script policy unchanged.
        if (path === preview)
          res.setHeader(
            "Content-Security-Policy",
            `sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: ${origin}/orbit.webp; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`,
          );
      },
    }),
  );
  app.get("/{*splat}", (_req, res) =>
    res.sendFile(fileURLToPath(new URL("../dist/index.html", import.meta.url))),
  );
  interactive(server, { origin, session, base: env.PISTON_URL });
  const upgraded = new Set();
  server.on("upgrade", (_, socket) => {
    upgraded.add(socket);
    socket.once("close", () => upgraded.delete(socket));
  });
  async function shutdown() {
    const closed = new Promise((resolve) => server.close(resolve));
    await Promise.all([disconnectEditor.drain(), suggestions.drain()]);
    for (const socket of upgraded) socket.destroy();
    await closed;
    await pool.end();
  }
  return { server, pool, shutdown };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "migrate") {
    try {
      await migrate(config, auth.options);
      if (!(await ready(pool))) throw Error("Database not ready");
      console.log("Ares schema ready");
    } catch {
      console.error(
        "Migration failed. Check database connectivity, permissions and schema history.",
      );
      process.exitCode = 1;
    } finally {
      await pool.end();
    }
  } else {
    const { server, shutdown } = createCloudServer();
    server.listen(Number(env.PORT || 3001), env.HOST || "127.0.0.1");
    const stop = () => {
      process.off("SIGTERM", stop);
      process.off("SIGINT", stop);
      shutdown().catch(() => {
        console.error("Cloud shutdown incomplete: check database availability");
        process.exitCode = 1;
      });
    };
    process.on("SIGTERM", stop);
    process.on("SIGINT", stop);
  }
}
