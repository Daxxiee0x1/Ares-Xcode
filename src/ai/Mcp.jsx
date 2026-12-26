import { useState, useEffect, useRef } from "react";
import { endpoint } from "./provider";

// A tool can be invoked only by the user. No automatic model-to-tool dispatch.
export default function Mcp({ t, attach }) {
  const [servers, setServers] = useState([0]);
  const next = useRef(1);
  return (
    <details>
      <summary>MCP · Streamable HTTP</summary>
      {servers.map((id) => (
        <Connection
          key={id}
          {...{ t, attach }}
          number={id + 1}
          remove={() => setServers(servers.filter((v) => v !== id))}
        />
      ))}
      {servers.length < 4 && (
        <button className="btn" onClick={() => setServers([...servers, next.current++])}>
          {t("Tambah server", "Add server")}
        </button>
      )}
    </details>
  );
}
function Connection({ t, attach, number, remove }) {
  const [server, setServer] = useState(""),
    [history, record] = useState([]);
  const client = useRef(null);
  const [tools, list] = useState([]),
    [selected, choose] = useState(""),
    [args, edit] = useState("{}"),
    [result, output] = useState(""),
    [error, fail] = useState(""),
    [busy, load] = useState(false);
  const alive = useRef(true);
  const pending = useRef(null);
  function disconnect() {
    pending.current?.abort();
    pending.current = null;
    client.current?.close();
    client.current = null;
    list([]);
    output("");
    edit("{}");
    fail("");
  }
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      pending.current?.abort();
      client.current?.close();
    };
  }, []);
  async function run(fn) {
    fail("");
    load(true);
    try {
      await fn();
    } catch (err) {
      fail(err.message);
    } finally {
      load(false);
    }
  }
  async function connect(url) {
    setServer(endpoint(url));
    record([]);
    const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
      import("@modelcontextprotocol/sdk/client/index.js"),
      import("@modelcontextprotocol/sdk/client/streamableHttp.js"),
    ]);
    if (!alive.current) return;
    await client.current?.close();
    const next = new Client({ name: "Ares Xcode", version: "1.0.0" });
    client.current = next;
    await next.connect(
      new StreamableHTTPClientTransport(new URL(endpoint(url)), {
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            credentials: "omit",
            redirect: "error",
            cache: "no-store",
            referrerPolicy: "no-referrer",
          }),
      }),
    );
    const data = await next.listTools();
    list(data.tools);
    choose(data.tools[0]?.name || "");
    if (!data.tools.length) {
      await next.close();
      fail(t("Tidak ada alat", "No tools available"));
    }
  }
  return (
    <section className="stack py-3">
      <b>
        MCP {number} · {server}
      </b>
      {!tools.length ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const url = e.target.server.value;
            run(() => connect(url));
          }}
        >
          <label>
            Server URL
            <input required type="url" name="server" placeholder="https://…/mcp" />
          </label>
          <button className="btn" disabled={busy}>
            {t("Hubungkan", "Connect")}
          </button>
          <button type="button" className="btn" onClick={remove}>
            {t("Hapus server", "Remove server")}
          </button>
        </form>
      ) : (
        <div className="stack">
          <select
            disabled={busy}
            value={selected}
            onChange={(e) => {
              choose(e.target.value);
              output("");
              edit("{}");
            }}
            aria-label={t("Alat MCP", "MCP tool")}
          >
            {tools.map((item) => (
              <option key={item.name}>{item.name}</option>
            ))}
          </select>
          <p>{tools.find((tool) => tool.name === selected)?.description}</p>
          <label>
            {t("Argumen JSON", "JSON arguments")}
            <textarea
              disabled={busy}
              rows={3}
              value={args}
              onChange={(e) => {
                edit(e.target.value);
                output("");
              }}
            />
          </label>
          <p>{t("Jalankan hanya alat yang kamu percaya.", "Run only tools you trust.")}</p>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () => {
                let input;
                try {
                  input = toolArguments(
                    tools.find((item) => item.name === selected).inputSchema,
                    args,
                  );
                } catch {
                  throw Error(
                    t(
                      "Argumen tidak valid atau skema tidak didukung.",
                      "Invalid arguments or unsupported schema.",
                    ),
                  );
                }
                if (
                  !window.confirm(`${server}\n${selected}\n${t("Jalankan sekali?", "Run once?")}`)
                )
                  return;
                output("");
                record((old) => [selected, ...old].slice(0, 10));
                const call = new AbortController();
                pending.current = call;
                try {
                  const response = await client.current.callTool(
                    {
                      name: selected,
                      arguments: input,
                    },
                    undefined,
                    { signal: call.signal, timeout: 30000 },
                  );
                  if (!call.signal.aborted && alive.current)
                    output(JSON.stringify(response.content, null, 2).slice(0, 16000));
                } catch (error) {
                  if (!call.signal.aborted) throw error;
                } finally {
                  pending.current = null;
                }
              })
            }
          >
            {t("Jalankan alat", "Run tool")}
          </button>
          {result && (
            <>
              <pre>{result}</pre>
              <button className="btn" onClick={() => attach(result)}>
                {t("Lampirkan ke prompt", "Attach to prompt")}
              </button>
            </>
          )}
          <button className="btn" onClick={disconnect}>
            {t("Putuskan", "Disconnect")}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!!history.length && (
        <small>
          {t("Panggilan alat", "Tool calls")}: {history.join(", ")}
        </small>
      )}
    </section>
  );
}

// Fail closed for unsupported JSON Schema constructs. Never compile remote expressions.
const keys = new Set([
  "$schema",
  "title",
  "description",
  "default",
  "type",
  "enum",
  "properties",
  "required",
  "items",
  "additionalProperties",
  "minimum",
  "maximum",
  "minLength",
  "maxLength",
]);
function toolArguments(schema, raw) {
  function check(s, x, depth) {
    if (!s || depth > 8 || Object.keys(s).some((k) => !keys.has(k))) return false;
    if (s.enum && (!Array.isArray(s.enum) || !s.enum.includes(x))) return false;
    switch (s.type) {
      case "object": {
        const properties = s.properties ?? {};
        return (
          !!x &&
          typeof x === "object" &&
          !Array.isArray(x) &&
          (s.required ?? []).every((k) => Object.hasOwn(x, k)) &&
          Object.entries(x).every(
            ([k, v]) =>
              !["__proto__", "prototype", "constructor"].includes(k) &&
              Object.hasOwn(properties, k) &&
              check(properties[k], v, depth + 1),
          )
        );
      }
      case "array":
        return Array.isArray(x) && x.every((v) => check(s.items, v, depth + 1));
      case "integer":
      case "number":
        return (
          Number.isFinite(x) &&
          (s.type === "number" || Number.isSafeInteger(x)) &&
          x >= (s.minimum ?? -Infinity) &&
          x <= (s.maximum ?? Infinity)
        );
      case "string":
        return (
          typeof x === "string" &&
          [...x].length >= (s.minLength ?? 0) &&
          [...x].length <= (s.maxLength ?? Infinity)
        );
      case "boolean":
        return typeof x === "boolean";
      case "null":
        return x === null;
      default:
        return false;
    }
  }
  if (raw.length > 16000) throw Error("Max. 16,000 characters");
  const input = JSON.parse(raw);
  if (schema?.type !== "object" || !check(schema, input, 0))
    throw Error("Invalid arguments or unsupported schema");
  return input;
}
