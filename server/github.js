import { z } from "zod";
import { importGitHub, repository } from "../src/git/github.js";
import { copilotRequest } from "./copilot/index.js";

const pageNumber = z.coerce.number().int().min(1).max(100000);
const clone = z.strictObject({
  repo: z
    .string()
    .max(160)
    .regex(/^[\w-]+\/[\w.-]+$/)
    .refine((name) => !/\/\.+$/.test(name)),
});
const chat = z
  .strictObject({
    model: z.string().min(1).max(150),
    messages: z
      .array(
        z.strictObject({
          role: z.enum(["system", "user", "assistant"]),
          content: z.string().max(150000),
        }),
      )
      .min(1)
      .max(8),
  })
  .refine((data) => JSON.stringify(data).length <= 200000);

export async function repositoryPage(token, page, signal) {
  const url = new URL("https://api.github.com/user/repos");
  url.search = new URLSearchParams({
    visibility: "all",
    affiliation: "owner,collaborator,organization_member",
    sort: "full_name",
    direction: "asc",
    per_page: "100",
    page: String(pageNumber.parse(page)),
  });
  const response = await fetch(url, {
    signal,
    redirect: "error",
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
  });
  if (response.status === 403 && response.headers?.get("x-ratelimit-remaining") === "0")
    throw Error("GitHub 429");
  if (!response.ok) throw Error(`GitHub ${response.status}`);
  const rows = await response.json();
  return {
    more: /rel="next"/.test(response.headers.get("link") || ""),
    items: rows.map((row) => ({
      id: row.id,
      name: row.full_name,
      private: row.private,
      branch: row.default_branch,
      language: row.language,
      updated: row.pushed_at,
      archived: row.archived,
    })),
  };
}

export function registerGitHub(app, { accessToken, copilot }) {
  const running = new Set();
  app.use("/api/github", async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      const token = await accessToken(req);
      if (!token) return res.status(409).json({ message: "GitHub account required" });
      res.locals.github = token;
    } catch {
      return res.status(403).json({ message: "Reconnect GitHub" });
    }
    next();
  });
  function operation(task, timeout) {
    return async (req, res) => {
      const controller = new AbortController();
      res.on("close", () => controller.abort());
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]);
      try {
        const data = await task(req, res.locals.github, signal);
        if (!res.destroyed) res.json(data);
      } catch (error) {
        if (res.destroyed) return;
        if (error.code === "EMPTY_REPOSITORY")
          return res.status(422).json({ message: "Empty repository" });
        const code = /^GitHub (401|403|404|429)\b/.exec(error.message)?.[1];
        const status =
          error instanceof z.ZodError ? 400 : signal.aborted ? 504 : Number(code) || 502;
        res.status(status).json({ message: "GitHub request failed" });
      } finally {
        controller.abort();
      }
    };
  }
  app.get(
    "/api/github/repos",
    operation((req, token, signal) => repositoryPage(token, req.query.page ?? 1, signal), 15000),
  );
  app.post(
    "/api/github/clone",
    operation(
      (req, token, signal) =>
        importGitHub({
          url: repository(clone.parse(req.body).repo),
          branch: "",
          token,
          signal,
          t: (_, en) => en,
        }),
      90000,
    ),
  );
  app.post("/api/github/copilot/:action", async (req, res) => {
    const action = req.params.action;
    if (!copilot || !["models", "chat", "quota"].includes(action))
      return res.status(503).json({ message: "Copilot unavailable" });
    const id = req.account.id;
    if (running.has(id) || running.size >= 4)
      return res.status(429).json({ message: "Copilot busy" });
    running.add(id);
    try {
      await operation(
        (req, token, signal) =>
          copilotRequest(
            token,
            action === "chat" ? chat.parse(req.body) : action === "quota" ? "quota" : null,
            signal,
          ),
        80000,
      )(req, res);
    } finally {
      running.delete(id);
    }
  });
}
