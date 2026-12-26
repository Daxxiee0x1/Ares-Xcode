import { spawn } from "node:child_process";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { incrementalChange } from "../../src/tools/protocols.js";
import { eligible } from "../../src/git/github.js";
import { createRateLimiter } from "../http.js";

const point = z.object({ line: z.int().min(0).max(200000), character: z.int().min(0).max(200000) });
const query = z.object({
  scope: z.uuid().optional(),
  path: z
    .string()
    .min(1)
    .refine((p) => eligible(p) && !p.includes("%")),
  language: z.string().max(80),
  text: z.string().max(200000),
  position: point,
  tabSize: z.int().min(1).max(16),
  insertSpaces: z.boolean(),
  nes: z.boolean(),
  reason: z.enum(["manual", "typing", "caretMove", "postAccept"]),
  sequence: z.int().positive(),
});
const edit = z.object({
  text: z.string().max(50000),
  range: z.object({ start: point, end: point }),
});

// Only this module speaks JSON-RPC. Neither file URIs nor commands come from the browser.
async function launch(slot) {
  const {
    createMessageConnection,
    StreamMessageReader,
    StreamMessageWriter,
    CancellationTokenSource,
  } = await import("vscode-jsonrpc/node");
  if (slot.closed) return;
  const dir = await mkdtemp(join(tmpdir(), "ares-cls-"));
  if (slot.closed) return rm(dir, { recursive: true, force: true });
  slot.dir = dir;
  const workspace = join(dir, "workspace");
  await mkdir(workspace);
  if (slot.closed) return rm(dir, { recursive: true, force: true });
  const entry = fileURLToPath(
    new URL(
      "./node_modules/@github/copilot-language-server/dist/language-server.js",
      import.meta.url,
    ),
  );
  const child = spawn(process.execPath, ["--max-old-space-size=384", entry, "--stdio"], {
    cwd: workspace,
    stdio: ["pipe", "pipe", "ignore"],
    env: {
      HOME: dir,
      TMPDIR: dir,
      XDG_CONFIG_HOME: join(dir, "config"),
      XDG_CACHE_HOME: join(dir, "cache"),
      PATH: "/usr/bin:/bin",
    },
  });
  const rpc = createMessageConnection(
    new StreamMessageReader(child.stdout),
    new StreamMessageWriter(child.stdin),
  );
  child.stdin.on("error", () => slot.close());
  child.once("error", () => slot.close());
  child.once("exit", () => slot.close());
  slot.stop = async () => {
    if (child.exitCode === null && !child.signalCode) {
      if (slot.ready)
        await Promise.race([
          rpc.sendRequest("signOut", {}).catch(() => {}),
          new Promise((r) => setTimeout(r, 800)),
        ]);
      child.kill("SIGKILL");
    }
    rpc.dispose();
  };
  if (slot.closed) return;
  rpc.onRequest("window/showDocument", ({ uri }) => ({
    success: /^https:\/\/github\.com\/login\/device\/?$/.test(uri),
  }));
  rpc.onNotification("didChangeStatus", ({ kind }) => {
    if (kind === "Normal" && slot.code) slot.ready = true;
    if (kind === "Error" && slot.ready) slot.close();
  });
  rpc.listen();
  const rootUri = pathToFileURL(workspace).href;
  const editorInfo = { name: "Ares Xcode", version: "1.0.0" };
  await rpc.sendRequest("initialize", {
    processId: process.pid,
    rootUri,
    workspaceFolders: [{ uri: rootUri, name: "workspace" }],
    capabilities: {
      workspace: { workspaceFolders: true },
      window: { showDocument: { support: true } },
    },
    initializationOptions: { editorInfo, editorPluginInfo: editorInfo },
  });
  await rpc.sendNotification("initialized", {});
  await rpc.sendNotification("workspace/didChangeConfiguration", {
    settings: { telemetry: { telemetryLevel: "off" } },
  });
  const auth = await rpc.sendRequest("signIn", {});
  if (
    !/^[A-Z0-9-]{6,20}$/.test(auth?.userCode || "") ||
    auth.command?.command !== "github.copilot.finishDeviceFlow"
  )
    throw Error("Device sign-in unavailable");
  slot.code = auth.userCode;
  rpc.sendRequest("workspace/executeCommand", auth.command).catch(() => slot.close());
  let document,
    version = 0,
    active,
    sequence = 0;
  const pending = new Map();
  const notify = (name, p) =>
    rpc.sendNotification("textDocument/" + name, p).catch(() => slot.close());
  slot.release = (next) => {
    // A delayed cleanup must not close the next project's document.
    if (next <= sequence) return;
    sequence = next;
    active?.cancel();
    pending.clear();
    if (document) notify("didClose", { textDocument: { uri: document.uri } });
    document = undefined;
  };
  slot.suggest = async (input, res) => {
    const { path, text, language, position, reason, nes, tabSize, insertSpaces } = input;
    if (input.sequence <= sequence || (!nes && ["caretMove", "postAccept"].includes(reason)))
      return {};
    sequence = input.sequence;
    active?.cancel();
    const token = (active = new CancellationTokenSource());
    const uri = pathToFileURL(join(workspace, input.scope ?? "default", path)).href;
    if (!uri.startsWith(rootUri + "/")) throw Error("Invalid path");
    if (document?.uri !== uri) {
      pending.clear();
      if (document) notify("didClose", { textDocument: { uri: document.uri } });
      notify("didOpen", { textDocument: { uri, text, languageId: language, version: ++version } });
      notify("didFocus", { textDocument: { uri } });
    } else if (document.text !== text) {
      notify("didChange", {
        textDocument: { uri, version: ++version },
        contentChanges: [incrementalChange(document.text, text)],
      });
    }
    document = { uri, text };
    const textDocument = { uri, version };
    const timeout = setTimeout(() => {
      token.cancel();
      if (!res.destroyed) res.sendStatus(504);
    }, 15000);
    res.once("close", () => token.cancel());
    try {
      const { suggestion: s } = await rpc.sendRequest(
        "textDocument/copilotSuggest",
        {
          textDocument,
          position,
          reason,
          include: { completions: true, edits: nes },
          formattingOptions: { tabSize, insertSpaces },
        },
        token.token,
      );
      if (
        token.token.isCancellationRequested ||
        !s ||
        s.target?.uri !== uri ||
        s.target.version !== textDocument.version ||
        !["completion", "edit"].includes(s.kind) ||
        (!nes && s.kind === "edit") ||
        !["ghostText", "diff"].includes(s.presentation)
      )
        return {};
      const item = s.items[0];
      const result = edit.parse(item);
      const id = randomUUID();
      pending.set(id, {
        item: { ...item, textDocument, insertText: item.text },
        isEdit: s.kind === "edit",
        shown: false,
      });
      if (pending.size > 12) pending.delete(pending.keys().next().value);
      return { ...result, id, isEdit: s.kind === "edit", diff: s.presentation === "diff" };
    } finally {
      clearTimeout(timeout);
      if (active === token) active = null;
      token.dispose();
    }
  };
  slot.feedback = ({ id, event, length }) => {
    const record = pending.get(id);
    if (!record) return;
    const { item, isEdit } = record;
    if (event === "shown" && !record.shown) {
      record.shown = true;
      return rpc.sendNotification(
        isEdit ? "textDocument/didShowInlineEdit" : "textDocument/didShowCompletion",
        { item, ...(isEdit && { viewKind: "inlineDiff" }) },
      );
    }
    if (
      event === "partial" &&
      !isEdit &&
      Number.isSafeInteger(length) &&
      length > 0 &&
      length <= item.text.length
    )
      return rpc.sendNotification("textDocument/didPartiallyAcceptCompletion", {
        item,
        acceptedLength: length,
      });
    if (!["accept", "dismiss"].includes(event)) return;
    pending.delete(id);
    if (
      event === "accept" &&
      [
        "github.copilot.didAcceptCompletionItem",
        "github.copilot.didAcceptNextEditSuggestionItem",
      ].includes(item.command?.command)
    )
      return rpc.sendRequest("workspace/executeCommand", item.command);
    if (event === "dismiss" && isEdit && record.shown && item.command?.arguments?.[0])
      return rpc.sendRequest("workspace/executeCommand", {
        command: "github.copilot.didIgnoreNextEditSuggestionItem",
        arguments: [item.command.arguments[0]],
      });
  };
}

export function registerSuggestions(app, enabled) {
  const slots = new Map();
  app.post(
    "/api/copilot/:action",
    createRateLimiter({ byAccount: true, max: 480 }),
    async (req, res) => {
      res.set("Cache-Control", "no-store");
      if (!enabled) return res.sendStatus(503);
      const { action } = req.params,
        user = req.account.id,
        session = req.loginSession.id;
      const client = req.body?.client;
      if (!z.uuid().safeParse(client).success) return res.sendStatus(400);
      let slot = slots.get(user);
      if (slot && (slot.session !== session || slot.client !== client)) return res.sendStatus(409);
      try {
        if (action === "start" && !slot) {
          if (slots.size >= 4) return res.sendStatus(429);
          slot = { session, client, ready: false };
          slots.set(user, slot);
          slot.close = () => {
            if (slot.closed) return slot.closed;
            clearTimeout(slot.idle);
            slot.closed = Promise.resolve().then(async () => {
              try {
                await slot.stop?.();
              } finally {
                if (slot.dir) await rm(slot.dir, { recursive: true, force: true }).catch(() => {});
                slots.delete(user);
              }
            });
            return slot.closed;
          };
          slot.idle = setTimeout(slot.close, 30000);
          res.once("close", () => {
            if (!res.writableEnded) slot.close();
          });
          await launch(slot);
          if (slot.closed) throw Error("Closed");
          const remaining = new Date(req.loginSession.expiresAt).getTime() - Date.now();
          slot.expires = Date.now() + Math.min(remaining, 8 * 3600000);
          clearTimeout(slot.idle);
          slot.idle = setTimeout(slot.close, Math.min(600000, remaining));
        }
        if (!slot || slot.closed) return res.sendStatus(410);
        if (action === "stop") {
          await slot.close();
          return res.json({});
        }
        if (!slot.code) return res.sendStatus(410);
        if (action === "start" || action === "status")
          return res.json({ ready: slot.ready, code: slot.ready ? undefined : slot.code });
        if (!slot.ready) return res.sendStatus(403);
        if (action === "release") {
          const sequence = req.body.sequence;
          if (!Number.isSafeInteger(sequence) || sequence < 1) return res.sendStatus(400);
          slot.release(sequence);
          return res.json({});
        }
        if (action === "feedback") {
          await slot.feedback(req.body);
          return res.json({});
        }
        if (action !== "suggest") return res.sendStatus(404);
        const parsed = query.safeParse(req.body);
        if (!parsed.success) return res.sendStatus(400);
        clearTimeout(slot.idle);
        slot.idle = setTimeout(slot.close, Math.min(600000, slot.expires - Date.now()));
        const result = await slot.suggest(parsed.data, res);
        if (!res.headersSent && !res.destroyed) res.json(result);
      } catch {
        if (action === "start") await slot?.close();
        if (!res.destroyed && !res.headersSent) res.sendStatus(502);
      }
    },
  );
  return {
    revoke(user, match) {
      const slot = slots.get(user);
      if (slot && match(slot.session)) slot.close();
    },
    drain() {
      return Promise.all([...slots.values()].map((s) => s.close()));
    },
  };
}
