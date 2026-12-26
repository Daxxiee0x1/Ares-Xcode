// Gateways exchange one JSON-RPC or Debug Adapter Protocol message per WebSocket frame.
export function gateway(raw) {
  const url = new URL(raw);
  if (
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    !(
      url.protocol === "wss:" ||
      (url.protocol === "ws:" && ["localhost", "127.0.0.1"].includes(url.hostname))
    )
  )
    throw Error("WSS / localhost");
  return url.href;
}
export function channel(url, debug, notify, closed) {
  const ws = new WebSocket(gateway(url)),
    pending = new Map();
  let sequence = 0;
  const ready = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(Error("WebSocket error"));
  });
  const send = (data) => ws.send(JSON.stringify(data));
  function request(method, params = {}) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error(`${method}: timeout`));
      }, 15000);
      pending.set(id, (error, body) => {
        clearTimeout(timer);
        if (error) reject(Error(error));
        else resolve(body);
      });
      send(
        debug
          ? { seq: id, type: "request", command: method, arguments: params }
          : { jsonrpc: "2.0", id, method, params },
      );
    });
  }
  ws.onmessage = (e) => {
    let data;
    try {
      data = JSON.parse(e.data);
    } catch {
      ws.close();
      return;
    }
    if (debug && data.type === "request")
      return send({
        seq: ++sequence,
        type: "response",
        command: data.command,
        request_seq: data.seq,
        success: false,
        message: "Unsupported",
      });
    if (!debug && data.method && data.id != null)
      return send({ jsonrpc: "2.0", id: data.id, error: { code: -32601, message: "Unsupported" } });
    if (debug ? data.type === "event" : !!data.method) {
      notify(data.event || data.method, data.body || data.params || {});
      return;
    }
    const key = debug ? data.request_seq : data.id;
    pending.get(key)?.(
      data.error?.message || (data.success === false && (data.message || "Failed")),
      debug ? data.body : data.result,
    );
    pending.delete(key);
  };
  ws.onclose = () => {
    for (const finish of pending.values()) finish("Disconnected");
    pending.clear();
    closed();
  };
  return {
    request,
    ready,
    send: (method, params) => send({ jsonrpc: "2.0", method, params }),
    close: () => ws.close(),
  };
}
export const coordinates = ({ lineNumber, column }) => ({
  line: lineNumber - 1,
  character: column - 1,
});
export const fromRange = (range) => ({
  startLineNumber: range.start.line + 1,
  startColumn: range.start.character + 1,
  endLineNumber: range.end.line + 1,
  endColumn: range.end.character + 1,
});

// Preserve UTF-16 columns and CRLF boundaries when sending a coalesced edit.
export function incrementalChange(previous, text) {
  let start = 0,
    end = previous.length,
    next = text.length;
  const boundary = (offset) =>
    previous[offset - 1] === "\r" || /[\uD800-\uDBFF]/.test(previous[offset - 1]);
  while (start < end && start < next && previous[start] === text[start]) start++;
  if (start && boundary(start)) start--;
  while (end > start && next > start && previous[end - 1] === text[next - 1]) {
    end--;
    next--;
  }
  if (end < previous.length && boundary(end)) {
    end++;
    next++;
  }
  function point(index) {
    const lines = previous.slice(0, index).split("\n");
    return { line: lines.length - 1, character: lines.at(-1).length };
  }
  return { range: { start: point(start), end: point(end) }, text: text.slice(start, next) };
}
export function resource(path) {
  return "file:///workspace/" + path.split("/").map(encodeURIComponent).join("/");
}
export function syncDocuments(client, docs, incremental) {
  const opened = new Map();
  function flush() {
    for (const { uri, languageId, read } of docs) {
      const text = read(),
        previous = opened.get(uri);
      if (previous?.text === text) continue;
      const version = (previous?.version || 0) + 1;
      if (text === undefined) {
        client.send("textDocument/didClose", { textDocument: { uri } });
        opened.delete(uri);
      } else {
        if (!previous)
          client.send("textDocument/didOpen", { textDocument: { uri, languageId, text, version } });
        else
          client.send("textDocument/didChange", {
            textDocument: { uri, version },
            contentChanges: [incremental ? incrementalChange(previous.text, text) : { text }],
          });
        opened.set(uri, { text, version });
      }
    }
  }
  flush();
  return { flush, opened };
}
export async function languageClient({
  url,
  model,
  monaco,
  closed,
  markers,
  extra = [],
  map,
  navigate,
  ready,
}) {
  const path = model.uri.path.slice(1),
    uri = resource(path);
  const docs = [
    { uri, path, languageId: model.getLanguageId(), read: () => model.getValue() },
    ...extra.map((path) => ({
      uri: resource(path),
      path,
      languageId:
        monaco.languages
          .getLanguages()
          .find((l) => l.extensions?.includes("." + path.split(".").pop()))?.id || "plaintext",
      read: () => map.get(path)?.toString(),
    })),
  ];
  const issues = new Map();
  const resources = [];
  let timer,
    stopped = false;
  let sync;
  function dispose() {
    stopped = true;
    clearTimeout(timer);
    resources.splice(0).forEach((r) => r.dispose());
    if (!model.isDisposed()) monaco.editor.setModelMarkers(model, "remote", []);
  }
  const client = channel(
    url,
    false,
    (event, body) => {
      if (
        event !== "textDocument/publishDiagnostics" ||
        stopped ||
        !Array.isArray(body.diagnostics)
      )
        return;
      const current = sync?.opened.get(body.uri);
      if (!current || (body.version != null && body.version !== current.version)) return;
      const file = docs.find((doc) => doc.uri === body.uri);
      if (file.read() !== current.text) return;
      const diagnostics = body.diagnostics
        .filter((item) => item?.range?.start && item.range.end)
        .slice(0, 200)
        .map((item) => ({
          path: file.path,
          message: String(item.message).slice(0, 2000),
          severity: [8, 8, 4, 2, 1][item.severity] || 8,
          ...fromRange(item.range),
        }));
      issues.set(body.uri, diagnostics);
      markers([...issues.values()].flat().slice(0, 200));
      if (body.uri === uri) monaco.editor.setModelMarkers(model, "remote", diagnostics);
    },
    () => {
      dispose();
      closed();
    },
  );
  function stop() {
    dispose();
    client.close();
  }
  resources.push(model.onWillDispose(stop));
  try {
    await client.ready;
    const { capabilities } = await client.request("initialize", {
      processId: null,
      rootUri: "file:///workspace",
      capabilities: {
        textDocument: {
          hover: { contentFormat: ["plaintext"] },
          completion: { completionItem: { snippetSupport: false } },
        },
      },
    });
    client.send("initialized", {});
    const languageId = model.getLanguageId(),
      textDocument = { uri };
    sync = syncDocuments(
      client,
      docs,
      capabilities.textDocumentSync === 2 || capabilities.textDocumentSync?.change === 2,
    );
    const flush = sync.flush;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(flush, 200);
    };
    resources.push(model.onDidChangeContent(schedule));
    if (extra.length) {
      map.observeDeep(schedule);
      resources.push({ dispose: () => map.unobserveDeep(schedule) });
    }
    if (capabilities.definitionProvider)
      ready?.(async (pos) => {
        flush();
        const version = model.getVersionId();
        const result = await client.request("textDocument/definition", {
          textDocument,
          position: coordinates(pos),
        });
        if (stopped || version !== model.getVersionId()) return;
        for (const location of [result].flat()) {
          const target = docs.find((doc) => doc.uri === (location?.uri || location?.targetUri));
          const start = (location?.range || location?.targetSelectionRange)?.start;
          if (
            !target ||
            !sync.opened.has(target.uri) ||
            target.read() !== sync.opened.get(target.uri)?.text ||
            !Number.isSafeInteger(start?.line) ||
            !Number.isSafeInteger(start.character) ||
            start.line < 0 ||
            start.character < 0
          )
            continue;
          navigate(target.path, {
            path: target.path,
            lineNumber: start.line + 1,
            column: start.character + 1,
          });
          return true;
        }
        return false;
      });
    if (capabilities.completionProvider)
      resources.push(
        monaco.languages.registerCompletionItemProvider(languageId, {
          triggerCharacters: capabilities.completionProvider.triggerCharacters || [],
          async provideCompletionItems(target, pos) {
            if (target !== model) return;
            flush();
            const result = await client.request("textDocument/completion", {
              textDocument,
              position: coordinates(pos),
            });
            const word = model.getWordUntilPosition(pos);
            return {
              suggestions: (result?.items || result || []).slice(0, 200).map((item) => ({
                label: item.label,
                kind: monaco.languages.CompletionItemKind.Text,
                insertText: item.textEdit?.newText ?? item.insertText ?? item.label,
                range: item.textEdit?.range
                  ? fromRange(item.textEdit.range)
                  : new monaco.Range(pos.lineNumber, word.startColumn, pos.lineNumber, pos.column),
              })),
            };
          },
        }),
      );
    if (capabilities.hoverProvider)
      resources.push(
        monaco.languages.registerHoverProvider(languageId, {
          async provideHover(target, pos) {
            if (target !== model) return;
            flush();
            const result = await client.request("textDocument/hover", {
              textDocument,
              position: coordinates(pos),
            });
            if (result?.contents)
              return {
                contents: [result.contents].flat().map((item) => ({
                  value: typeof item === "string" ? item : item.value,
                  isTrusted: false,
                })),
              };
          },
        }),
      );
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}
