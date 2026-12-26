export const providers = {
  Sybil: "https://api.hub.sybil.com/v1",
  OpenAI: "https://api.openai.com/v1",
  Anthropic: "https://api.anthropic.com/v1",
  Gemini: "https://generativelanguage.googleapis.com/v1beta",
  OpenRouter: "https://openrouter.ai/api/v1",
  Groq: "https://api.groq.com/openai/v1",
  DeepSeek: "https://api.deepseek.com/v1",
  Mistral: "https://api.mistral.ai/v1",
  "Together AI": "https://api.together.xyz/v1",
  Ollama: "http://localhost:11434/v1",
  "LM Studio": "http://localhost:1234/v1",
};

export const formats = {
  openai: "OpenAI Chat Completions",
  responses: "OpenAI Responses",
  anthropic: "Anthropic Messages",
  gemini: "Gemini GenerateContent",
};

export function endpoint(raw) {
  const url = new URL(raw);
  if (
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error("HTTPS / localhost");
  return url.href
    .replace(/\/+$/, "")
    .replace(/\/(?:chat\/completions|models|messages|responses)$/, "");
}

export function defaultFormat(base) {
  if (base === providers.Gemini) return "gemini";
  return base === providers.Anthropic ? "anthropic" : "openai";
}

export function relayAvailable(base, policy) {
  if (!base.startsWith("https://")) return false;
  if (policy === "custom") {
    const url = new URL(base);
    return (
      !url.port &&
      /\.[a-z][a-z0-9-]+$/i.test(url.hostname) &&
      !/\.(localhost|local|internal|home|lan|arpa|onion)$/.test(url.hostname)
    );
  }
  if (policy === "builtins") return Object.values(providers).includes(base);
  return policy === "sybil" && base === providers.Sybil;
}

export function modelIds(result) {
  const rows = result?.data ?? result?.models ?? result;
  if (!Array.isArray(rows)) return [];
  const ids = rows.map((row) =>
    typeof row === "string" ? row : (row?.id ?? row?.name?.replace?.(/^models\//, "")),
  );
  return [...new Set(ids.filter((id) => typeof id === "string" && id.trim()))].sort();
}

// Direct and server requests use the same fixed, provider-specific operations.
export function wireRequest(format, key, chat) {
  const headers = {};
  if (format === "anthropic") {
    headers["anthropic-version"] = "2023-06-01";
    if (key) headers["x-api-key"] = key;
  } else if (format === "gemini") {
    if (key) headers["x-goog-api-key"] = key;
  } else if (key) headers.authorization = `Bearer ${key}`;
  if (!chat) return { path: "/models", headers };
  headers["content-type"] = "application/json";
  const { model, messages, stream, max_tokens } = chat;
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n");
  const turns = messages.filter((m) => m.role !== "system");
  switch (format) {
    case "anthropic":
      return {
        headers,
        path: "/messages",
        body: { model, system, messages: turns, max_tokens: max_tokens ?? 4096, stream },
      };
    case "responses":
      return {
        headers,
        path: "/responses",
        body: { model, input: messages, store: false, max_output_tokens: max_tokens, stream },
      };
    case "gemini": {
      const id = model.replace(/^models\//, "");
      if (!/^[a-zA-Z0-9][\w.-]{0,149}$/.test(id)) throw Error("Invalid Gemini model");
      return {
        headers,
        path: `/models/${id}:` + (stream ? "streamGenerateContent?alt=sse" : "generateContent"),
        body: {
          systemInstruction: system ? { parts: [{ text: system }] } : undefined,
          contents: turns.map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          })),
          generationConfig: max_tokens ? { maxOutputTokens: max_tokens } : undefined,
        },
      };
    }
    case "openai":
      return { headers, path: "/chat/completions", body: chat };
    default:
      throw Error("Unsupported API format");
  }
}

function reply(content, usage) {
  return { choices: [{ message: { content } }], usage };
}
const partsText = (parts) =>
  parts
    ?.filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("") || "";
export function normalizeReply(format, result) {
  if (format === "anthropic")
    return reply(partsText(result.content), {
      total_tokens: (result.usage?.input_tokens || 0) + (result.usage?.output_tokens || 0),
    });
  if (format === "gemini")
    return reply(partsText(result.candidates?.[0]?.content?.parts), {
      total_tokens: result.usageMetadata?.totalTokenCount,
    });
  if (format === "responses")
    return reply(
      result.output_text ??
        result.output
          ?.filter((o) => o.type === "message")
          .map((o) => partsText(o.content))
          .join(""),
      result.usage,
    );
  return result;
}

export async function streamChat(stream, onText, format = "openai", signal) {
  let pending = "",
    content = "",
    received = 0,
    usage,
    inputTokens = 0,
    finished = false;
  signal?.throwIfAborted();
  for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
    signal?.throwIfAborted();
    received += chunk.length;
    if (received > 4_000_000) throw Error("Response too large");
    const lines = (pending + chunk).split(/\r?\n/);
    pending = lines.pop();
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      if (payload === "[DONE]") return reply(content, usage);
      const data = JSON.parse(payload);
      if (data.error || ["error", "response.failed", "response.incomplete"].includes(data.type))
        throw Error("Provider error");
      let text;
      if (format === "anthropic") {
        if (data.type === "message_start") inputTokens = data.message?.usage?.input_tokens || 0;
        if (data.type === "message_delta")
          usage = { total_tokens: inputTokens + (data.usage?.output_tokens || 0) };
        if (data.type === "message_stop") return reply(content, usage);
        if (data.delta?.type === "text_delta") text = data.delta.text;
      } else if (format === "responses") {
        if (data.type === "response.completed")
          return reply(
            content || normalizeReply(format, data.response).choices[0].message.content,
            data.response?.usage,
          );
        if (data.type === "response.output_text.delta") text = data.delta;
      } else if (format === "gemini") {
        const candidate = data.candidates?.[0];
        text = partsText(candidate?.content?.parts);
        if (data.usageMetadata) usage = { total_tokens: data.usageMetadata.totalTokenCount };
        if (candidate?.finishReason) finished = true;
      } else {
        if (data.usage) usage = data.usage;
        text = data.choices?.[0]?.delta?.content;
      }
      if (typeof text === "string" && text) {
        content += text;
        if (content.length > 200000) throw Error("Response too large");
        onText(content);
      }
    }
  }
  if (finished) return reply(content, usage);
  throw Error("Incomplete stream");
}

export async function request(config, path, body, signal, onText) {
  signal ??= AbortSignal.timeout(15000);
  const base = endpoint(config.url);
  if (config.key && config.keyOrigin !== new URL(base).origin)
    throw Error("Confirm the API key destination in provider settings.");
  const format = config.format || defaultFormat(base);
  const stream = !!onText && !!config.stream && path === "/chat/completions";
  if (stream) body = { ...body, stream: true };
  const relay = config.route === "relay";
  const wire = wireRequest(format, config.key, body);
  if (format === "anthropic" && !relay)
    wire.headers["anthropic-dangerous-direct-browser-access"] = "true";
  const res = await fetch(relay ? "/api/ai/relay" : base + wire.path, {
    headers: relay
      ? {
          "content-type": "application/json",
          ...(config.key && { "x-ares-provider-key": config.key }),
        }
      : wire.headers,
    ...(relay || body
      ? { method: "POST", body: JSON.stringify(relay ? { base, format, chat: body } : wire.body) }
      : {}),
    credentials: relay ? "same-origin" : "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal,
  });
  if (!res.ok) {
    if (relay && res.headers.get("x-ares-relay") === "blocked")
      throw Error("Relay requires an approved public HTTPS endpoint on port 443.");
    throw Error(`HTTP ${res.status}`);
  }
  if (stream && res.headers.get("content-type")?.includes("text/event-stream"))
    return streamChat(res.body, onText, format, signal);
  if (res.headers.get("content-type")?.includes("text/html"))
    throw Error("Expected a JSON API response, got HTML.");
  const result = await res.json();
  signal.throwIfAborted();
  return body ? normalizeReply(format, result) : result;
}
