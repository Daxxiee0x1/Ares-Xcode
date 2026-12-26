import { CopilotSuggestions } from "./Copilot";
import { useRef, useState, useEffect, useMemo } from "react";
import { Settings2, Plus, ArrowUp, RefreshCw, KeyRound, Eye, EyeOff, X } from "lucide-react";
import { Icon } from "../ui/Controls";
import {
  appendMessage,
  conversations,
  reviewData,
  reviewSnapshot,
  applyEdits,
  editHunks,
  inlineLabel,
  messagesFor,
  proposals,
  sendable,
  modes,
} from "./agent";
import { get, set as persist, del } from "idb-keyval";
import { downloadJSON } from "../editor/EditorSettings";
import Mcp from "./Mcp";

import {
  providers,
  formats,
  defaultFormat,
  relayAvailable,
  endpoint,
  modelIds,
  request,
} from "./provider";
import { api, cloud } from "../projects/workspace";
import { copilotId, profileName } from "./profiles";

function ReviewStorage({ storageKey, t, map, proposal, resume, busy }) {
  const [saved, setSaved] = useState(null);
  const [working, wait] = useState(true);
  const [error, fail] = useState("");
  const failure = t("Penyimpanan tinjauan tidak tersedia.", "Review storage is unavailable.");
  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => get(storageKey))
      .then((value) => {
        if (active) setSaved(value);
      })
      .catch(() => {
        if (active) fail(failure);
      })
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
    };
  }, [storageKey]);
  async function change(remove) {
    if (
      !confirm(
        remove
          ? t(
              "Hapus tinjauan tersimpan dari browser ini?",
              "Delete the saved review from this browser?",
            )
          : t(
              "Simpan kode asli dan usulan di browser ini sebagai teks biasa? Tinjauan sebelumnya akan diganti.",
              "Save original and proposed code as plain text in this browser? This replaces the previous review.",
            ),
      )
    )
      return;
    wait(true);
    fail("");
    try {
      if (remove) {
        await del(storageKey);
        setSaved(null);
      } else {
        const clean = reviewSnapshot(map, proposal);
        await persist(storageKey, clean);
        setSaved(clean);
      }
    } catch {
      fail(
        t(
          "Gagal menyimpan atau menghapus tinjauan. Periksa berkas dan penyimpanan browser.",
          "Could not save or delete the review. Check the files and browser storage.",
        ),
      );
    } finally {
      wait(false);
    }
  }
  if (!saved && !proposal.length && !error) return null;
  return (
    <div className="stack">
      {saved && (
        <small>
          {t(
            "Tinjauan lokal untuk proyek dan penyedia ini, terpisah dari chat.",
            "Local review for this project and provider, separate from chat.",
          )}
        </small>
      )}
      <div className="panel-actions">
        {!!proposal.length && (
          <button className="btn" disabled={busy || working} onClick={() => change(false)}>
            {t("Simpan tinjauan lokal", "Save review locally")}
          </button>
        )}
        {saved && !proposal.length && (
          <button
            className="btn"
            disabled={busy || working}
            onClick={() => {
              try {
                resume(reviewSnapshot(map, saved));
                fail("");
              } catch {
                fail(
                  t(
                    "Berkas berubah atau tinjauan tidak valid. Tidak ada edit yang diterapkan.",
                    "Files changed or the review is invalid. No edits were applied.",
                  ),
                );
              }
            }}
          >
            {t("Lanjutkan tinjauan", "Resume review")}
          </button>
        )}
        {saved && (
          <button
            className="btn"
            disabled={busy || working}
            onClick={() => {
              try {
                downloadJSON("ares-review", reviewData(saved));
              } catch {
                fail(t("Tinjauan tidak dapat diekspor.", "Could not export the review."));
              }
            }}
          >
            {t("Ekspor tinjauan", "Export review")}
          </button>
        )}
        {saved && (
          <button className="btn" disabled={busy || working} onClick={() => change(true)}>
            {t("Hapus tinjauan tersimpan", "Delete saved review")}
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Hunks({ edit, apply, t }) {
  const chunks = useMemo(() => editHunks(edit), [edit]);
  if (!chunks.length) return null;
  return (
    <details>
      <summary>
        {t("Tinjau perubahan", "Review changes")} ({chunks.length})
      </summary>
      {chunks.map((chunk) => (
        <section key={chunk.line}>
          <pre className="overflow-auto max-h-48">{`− ${chunk.removed}\n+ ${chunk.added}`}</pre>
          <button className="btn" onClick={() => apply(chunk.replacement)}>
            {t("Terapkan di baris", "Apply at line")} {chunk.line}
          </button>
        </section>
      ))}
    </details>
  );
}

function Answer({ text }) {
  return text.split("```").map((block, i) =>
    i % 2 ? (
      <pre key={i} className="overflow-auto">
        <code>{block}</code>
      </pre>
    ) : (
      block
        .split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g)
        .map((part, j) =>
          j % 2 ? (
            part.startsWith("`") ? (
              <code key={j}>{part.slice(1, -1)}</code>
            ) : (
              <strong key={j}>{part.slice(2, -2)}</strong>
            )
          ) : (
            part
          ),
        )
    ),
  );
}

function CopilotUsage({ t, config, refresh, busy }) {
  const data = config.quota;
  const labels = {
    completions: t("Saran inline", "Inline suggestions"),
    chat: "Chat",
    premium_interactions: t("Permintaan premium", "Premium requests"),
  };
  return (
    <section className="copilot-usage">
      <div className="flex items-center justify-between">
        <b>{t("Kuota Copilot", "Copilot usage")}</b>
        <button type="button" className="btn" disabled={busy} onClick={refresh}>
          <RefreshCw />
          {data ? t("Segarkan", "Refresh") : t("Cek kuota", "Check quota")}
        </button>
      </div>
      {data && (
        <>
          {Object.entries(labels).map(([key, label]) => {
            const item = data.buckets[key];
            if (!item && key === "premium_interactions") return null;
            const used =
              item?.limit > 0 && item.used != null
                ? Math.min(100, (100 * item.used) / item.limit)
                : item?.limit !== 0 && item?.remaining != null
                  ? Math.max(0, 100 - item.remaining)
                  : null;
            return (
              <div key={key}>
                <div className="flex flex-wrap justify-between gap-1">
                  <span>{label}</span>
                  <b>
                    {item?.unlimited
                      ? t("Tanpa batas", "Unlimited")
                      : item?.limit != null && item.used != null
                        ? `${item.used} / ${item.limit}`
                        : used != null
                          ? `${Math.round(used)}%`
                          : t("Tidak dilaporkan", "Not reported")}
                  </b>
                </div>
                {used != null && <progress max="100" value={used} aria-label={label} />}
                {item?.reset && (
                  <small className="block">
                    {t("Reset", "Resets")}{" "}
                    {new Date(item.reset).toLocaleDateString(undefined, {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </small>
                )}
                {(item?.paidOverage || item?.overage > 0) && (
                  <small>
                    {t(
                      "Pemakaian ekstra bisa dikenai biaya.",
                      "Additional usage may incur charges.",
                    )}
                  </small>
                )}
              </div>
            );
          })}
          <small>
            {t("Diperiksa", "Checked")} {new Date(data.checkedAt).toLocaleTimeString()} · GitHub
          </small>
          {data.buckets.completions && (
            <small>
              {t(
                "Saran inline memakai kuota completions GitHub, bukan hitungan lokal Ares.",
                "Inline suggestions use GitHub’s completions quota, not a local Ares count.",
              )}
            </small>
          )}
        </>
      )}
      <a
        href="https://github.com/settings/copilot"
        className="purple"
        target="_blank"
        rel="noopener noreferrer"
      >
        {t("Kelola di GitHub", "Manage on GitHub")}
      </a>
    </section>
  );
}
export default function Assistant({
  t,
  signedIn,
  map,
  path,
  config,
  profiles,
  relayPolicy,
  save,
  review,
  record,
  pause,
  chat,
  update,
  remember,
  rememberChat,
  chatStorageError,
  localProject,
  inlineStatus,
  copilotControl,
}) {
  let host;
  const copilot = config.url === copilotId;
  let base = "";
  try {
    if (!copilot) base = endpoint(config.url);
    host = copilot ? "GitHub Copilot" : new URL(base).host;
  } catch {
    host = "";
  }
  const [settings, setup] = useState(!config.ready || !config.model || !host),
    [revealKey, reveal] = useState(false),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [mode, choose] = useState("Ask");
  const [proposal, propose] = useState([]),
    [undo, checkpoint] = useState([]),
    [extra, select] = useState([]),
    [prompt, ask] = useState("");
  const controller = useRef(null);
  const [tasks, track] = useState([]);
  const applying = useRef(false);
  const [saving, setSaving] = useState(false);
  const [search, filter] = useState(""),
    [partial, stream] = useState(""),
    [scope, narrow] = useState("");
  const [offerRelay, offer] = useState(false);
  const agent =
    mode === "Agent" && config.agentProfile
      ? profiles.items.find((p) => p.id === config.agentProfile)
      : null;
  const target = agent || config;
  const destination = agent?.ready
    ? agent.url === copilotId
      ? "GitHub Copilot"
      : new URL(agent.url).host
    : host;
  const conversation = target.id === "default" ? target.url : `${target.id}:${target.url}`;
  const threads = useMemo(() => conversations(chat, conversation), [chat, conversation]);
  const [currentThread, setThread] = useState(null);
  const thread =
    currentThread ?? chat.findLast((item) => item.provider === conversation)?.thread ?? "legacy";
  const history = threads.get(thread) || [];
  const reviewKey = localProject && `ares:review:${localProject}:${conversation}`;
  const active = sendable(path) ? path : null;
  const paths = [...map.keys()].filter(sendable);
  const selected = [
    ...new Set([mode === "Edit" ? active : null, ...extra].filter((p) => p && paths.includes(p))),
  ];
  useEffect(() => () => controller.current?.abort(), []);
  const set = (patch) => save((old) => ({ ...old, ...patch }));
  function changeThread(id) {
    setThread(id);
    select([]);
    filter("");
    narrow("");
    checkpoint([]);
    track([]);
    propose([]);
    ask("");
    fail("");
  }
  const origin = base ? new URL(base).origin : "";
  const needsApproval = !!(origin && config.key && config.keyOrigin !== origin);
  function switchProvider(url, editing = false) {
    reveal(false);
    // Keep the key during partial edits, but never carry it to a new host silently.
    const keep = editing || !url || (url !== copilotId && new URL(url).origin === config.keyOrigin);
    save({
      url,
      ...(editing && { route: config.route, format: config.format }),
      key: keep ? config.key : "",
      keyOrigin: keep ? config.keyOrigin : undefined,
      model: "",
      models: [],
      inline: false,
    });
    offer(false);
    changeThread(null);
  }
  useEffect(() => {
    if (!revealKey) return;
    const mask = () => reveal(false);
    window.addEventListener("blur", mask);
    return () => window.removeEventListener("blur", mask);
  }, [revealKey]);
  const canRelay = signedIn && relayAvailable(base, relayPolicy);
  const route = config.route || "auto";
  const format = config.format || defaultFormat(base);
  const invalidRoute = route === "relay" && (!canRelay || !config.key);
  const agentOptions = profiles.items.filter((p) => p.id !== config.id);
  function setRoute(route) {
    set({ route, inline: false });
    offer(false);
    fail("");
  }
  function changeProfile(action) {
    if (
      prompt.trim() &&
      !confirm(t("Buang draf pesan dan ganti profil?", "Discard the draft and switch profiles?"))
    )
      return;
    action();
  }
  function connectionError(err) {
    if (err.name === "TimeoutError")
      return t("Koneksi ke penyedia habis waktu.", "Provider timed out.");
    if (err instanceof TypeError) {
      if (canRelay && route === "auto" && !agent && config.key) {
        offer(true);
        return t("Koneksi langsung gagal.", "Direct connection failed.");
      }
      if (target.route === "relay")
        return t("Tidak dapat menjangkau server Ares.", "Cannot reach the Ares server.");
      return t(
        "Koneksi gagal. Periksa jaringan, Base URL, TOOL_ORIGINS dan izin CORS.",
        "Connection failed. Check your network, Base URL, TOOL_ORIGINS and CORS permissions.",
      );
    }
    if (err.message === "HTTP 401" || err.message === "HTTP 403")
      return t(
        "Akses ditolak. Periksa API key dan sesi masuk.",
        "Access denied. Check your API key and sign-in session.",
      );
    return err.message;
  }
  function resume(edits) {
    propose(edits);
    track(edits.map(({ path }) => ({ path, state: "pending" })));
  }
  const usage = history.reduce((sum, item) => sum + (item.usage || 0), 0);
  async function send(path, body, signal, selectedProfile = config) {
    if (selectedProfile.url !== copilotId)
      return request(selectedProfile, path, body, signal, stream);
    try {
      return await api(
        "github/copilot/" + (path === "quota" ? "quota" : body ? "chat" : "models"),
        body ?? {},
        signal,
      );
    } catch (err) {
      if (signal.aborted) throw err;
      if (err.status === 503)
        throw Error(
          t(
            "Copilot Chat tidak tersedia di server.",
            "Copilot Chat is unavailable on this server.",
          ),
        );
      if ([401, 409].includes(err.status))
        throw Error(
          t(
            "Hubungkan GitHub dari dasbor terlebih dahulu.",
            "Connect GitHub from the dashboard first.",
          ),
        );
      if (err.status === 429)
        throw Error(t("Copilot sibuk. Coba lagi nanti.", "Copilot is busy. Try again later."));
      throw Error(
        t(
          "Periksa akses Copilot, kebijakan organisasi, kuota dan runtime server.",
          "Check Copilot access, organization policy, quota and the server runtime.",
        ),
      );
    }
  }
  async function refreshQuota() {
    if (busy || !copilot) return;
    setBusy(true);
    fail("");
    controller.current = new AbortController();
    try {
      const quota = await send(
        "quota",
        undefined,
        AbortSignal.any([controller.current.signal, AbortSignal.timeout(85000)]),
      );
      set({ quota });
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  }
  const quotaPanel = copilot && <CopilotUsage {...{ t, config, busy }} refresh={refreshQuota} />;
  async function connect(e, selectedProfile = config) {
    e.preventDefault();
    if (needsApproval || invalidRoute || busy) return;
    offer(false);
    reveal(false);
    if (!copilot && !base)
      return fail(t("Gunakan HTTPS atau localhost.", "Use HTTPS or localhost."));
    fail("");
    setBusy(true);
    try {
      controller.current = new AbortController();
      const data = await send(
        "/models",
        undefined,
        AbortSignal.any([controller.current.signal, AbortSignal.timeout(copilot ? 85000 : 15000)]),
        selectedProfile,
      );
      const models = modelIds(data);
      if (copilot && !models.length)
        throw Error(
          t(
            "GitHub tidak mengembalikan model chat. Saran inline tidak memerlukan model chat.",
            "GitHub returned no chat models. Inline suggestions do not require a chat model.",
          ),
        );
      if (!models?.length) throw Error(t("Daftar model kosong", "No models returned"));
      set({
        url: copilot ? config.url : base,
        models,
        model: models.includes(config.model) ? config.model : models[0],
        ready: true,
      });
      setup(false);
    } catch (err) {
      if (copilot) fail(err.message);
      else
        fail(
          connectionError(err) +
            " " +
            t(
              "Jika daftar model tidak tersedia, isi ID model lalu pilih Gunakan model.",
              "If model listing is unavailable, enter a Model ID and select Use model.",
            ),
        );
    } finally {
      setBusy(false);
    }
  }
  async function submit(e) {
    e.preventDefault();
    if (mode === "Agent" && config.agentProfile && !agent?.ready)
      return fail(t("Siapkan profil Agent terlebih dahulu.", "Configure the Agent profile first."));
    offer(false);
    if (!prompt.trim() || busy || proposal.length || (mode === "Edit" && !active)) return;
    const pathsAtRequest = [...map.keys()];
    const context = Object.fromEntries(selected.map((p) => [p, map.get(p).toString()]));
    controller.current = new AbortController();
    setBusy(true);
    fail("");
    propose([]);
    const user = { role: "user", content: prompt, provider: conversation, thread };
    try {
      const data = await send(
        "/chat/completions",
        {
          model: mode === "Agent" ? target.agentModel || target.model : target.model,
          messages: messagesFor(
            mode,
            prompt,
            context,
            selected.includes(active) ? active : null,
            history,
            target.custom,
          ),
        },
        AbortSignal.any([controller.current.signal, AbortSignal.timeout(90000)]),
        target,
      );
      controller.current.signal.throwIfAborted();
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim())
        throw Error(t("Respons kosong", "Empty response"));
      const usage =
        Number.isSafeInteger(data.usage?.total_tokens) && data.usage.total_tokens >= 0
          ? data.usage.total_tokens
          : 0;
      if (["Agent", "Edit"].includes(mode)) {
        const edits = proposals(content, mode, path, context, pathsAtRequest);
        resume(edits);
        update((old) => appendMessage(old, { ...user, usage }));
      } else
        update((old) =>
          appendMessage(appendMessage(old, user), {
            role: "assistant",
            content,
            provider: conversation,
            thread,
            usage,
          }),
        );
      ask("");
    } catch (err) {
      fail(controller.current.signal.aborted ? t("Dihentikan", "Stopped") : connectionError(err));
    } finally {
      stream("");
      setBusy(false);
    }
  }
  function mark(edits, state) {
    track((old) =>
      old.map((task) =>
        edits.some((item) => item.path === task.path) ? { ...task, state } : task,
      ),
    );
  }
  async function apply(edits, restore = false, partialEdit = null) {
    if (applying.current || busy) return;
    applying.current = true;
    setSaving(true);
    try {
      if (!(await record()))
        throw Error(t("Checkpoint gagal. Edit dibatalkan.", "Checkpoint failed. Edit cancelled."));
      if (!applying.current) return;
      pause();
      const inverse = applyEdits(map, edits);
      checkpoint((old) => (restore ? old.slice(1) : [inverse, ...old].slice(0, 10)));
      mark(edits, restore ? "undone" : partialEdit ? "partial" : "applied");
      propose((items) =>
        items
          .filter((item) => !edits.includes(item))
          .map((item) => {
            if (item === partialEdit) return { ...item, original: edits[0].text };
            const restored = restore && edits.find((edit) => edit.path === item.path);
            return restored ? { ...item, original: restored.text } : item;
          }),
      );
      fail("");
    } catch (err) {
      fail(err.message);
    } finally {
      applying.current = false;
      setSaving(false);
    }
  }
  useEffect(
    () => () => {
      applying.current = false;
    },
    [],
  );
  return (
    <div className="assistant px-4 overflow-auto grow">
      <div className="ai-profiles">
        <div className="flex items-center justify-between">
          <b>{t("Profil AI", "AI profiles")}</b>
          <button
            className="ai-add"
            type="button"
            disabled={busy || saving || !!proposal.length}
            onClick={() => changeProfile(profiles.add)}
          >
            <Plus />
            {t("Tambah profil", "Add profile")}
          </button>
        </div>
        <select
          aria-label={t("Profil aktif", "Active profile")}
          disabled={busy || saving || !!proposal.length}
          value={config.id}
          onChange={(e) => changeProfile(() => profiles.select(e.target.value))}
        >
          {profiles.items.map((p, index) => (
            <option key={p.id} value={p.id}>
              {index + 1}. {profileName(p, t)}
            </option>
          ))}
        </select>
        {settings && (
          <>
            <input
              type="text"
              disabled={busy}
              value={config.name}
              maxLength={60}
              onChange={(e) => set({ name: e.target.value })}
              aria-label={t("Nama profil", "Profile name")}
              placeholder={t("Beri nama profil ini", "Name this profile")}
            />
            <small>
              {signedIn && !profiles.storageError
                ? t(
                    "Pengaturan tersimpan di browser ini. API key hanya di tab ini.",
                    "Settings saved in this browser. API keys stay in memory for this tab.",
                  )
                : t(
                    "Profil hanya tersedia di tab ini.",
                    "Profiles are available in this tab only.",
                  )}
            </small>
          </>
        )}
        {profiles.inline && profiles.inline.id !== config.id && (
          <small>
            Inline: {profileName(profiles.inline, t)} ·{" "}
            {profiles.inline.inlineModel || profiles.inline.model}
          </small>
        )}
      </div>
      {settings ? (
        <form className="stack" onSubmit={connect} aria-busy={busy}>
          <h3>
            <KeyRound /> {t("Penyedia AI", "AI provider")}
          </h3>
          {copilot && (
            <p>
              {t(
                "Chat dan berkas pilihan dikirim melalui Ares ke Copilot. Kuota akun berlaku.",
                "Chat and selected files go through Ares to Copilot. Account quota applies.",
              )}
            </p>
          )}
          <label>
            {t("Penyedia", "Provider")}
            <select
              disabled={busy}
              value={copilot || Object.values(providers).includes(config.url) ? config.url : ""}
              onChange={(e) => switchProvider(e.target.value)}
            >
              <option value="">Custom</option>
              <option value={copilotId} disabled={!cloud}>
                GitHub Copilot{!cloud && t(" · perlu server", " · server required")}
              </option>
              {Object.entries(providers).map(([name, url]) => (
                <option key={url} value={url}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {cloud &&
            (copilot || copilotControl.client || copilotControl.session.error ? (
              <CopilotSuggestions control={copilotControl} t={t} signedIn={signedIn} />
            ) : (
              <details>
                <summary>GitHub Copilot · Inline &amp; NES</summary>
                <CopilotSuggestions control={copilotControl} t={t} signedIn={signedIn} />
              </details>
            ))}
          {quotaPanel}
          {copilot ? (
            <button className="primary btn" disabled={busy}>
              <RefreshCw />
              {busy ? "…" : t("Ambil model chat Copilot", "Fetch Copilot chat models")}
            </button>
          ) : (
            <>
              <label>
                Base URL
                <input
                  type="url"
                  required
                  disabled={busy}
                  value={config.url}
                  placeholder="https://api.example.com/v1"
                  onBlur={() => {
                    if (base && base !== config.url) set({ url: base });
                  }}
                  onChange={(e) => switchProvider(e.target.value, true)}
                />
              </label>
              <label>
                {t("Format API", "API format")}
                <select
                  value={format}
                  disabled={busy}
                  onChange={(e) =>
                    set({
                      format: e.target.value,
                      models: [],
                      model: "",
                      inline: false,
                      ready: false,
                      agentModel: "",
                      inlineModel: "",
                    })
                  }
                >
                  {Object.entries(formats).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="ai-connection">
                <b>{t("Koneksi", "Connection")}</b>
                <div role="group" aria-label={t("Koneksi", "Connection")}>
                  {["auto", "direct", "relay"].map((id, i) => (
                    <button
                      key={id}
                      type="button"
                      disabled={busy || (id === "relay" && !canRelay)}
                      aria-pressed={route === id}
                      onClick={() => setRoute(id)}
                    >
                      {["Auto", "Direct", "Via Ares"][i]}
                    </button>
                  ))}
                </div>
                <small>
                  {!canRelay
                    ? !signedIn
                      ? t("Masuk ke Ares untuk memakai relay.", "Sign in to use the Ares relay.")
                      : t(
                          "Relay tidak tersedia untuk alamat ini. Gunakan Direct atau periksa pengaturan server.",
                          "Relay unavailable for this address. Use Direct or check server settings.",
                        )
                    : route === "relay"
                      ? t(
                          "API key dan permintaan melewati server Ares. API key wajib diisi dan tidak disimpan di server.",
                          "Your key and requests pass through Ares. A key is required and is not saved on the server.",
                        )
                      : route === "auto"
                        ? t(
                            "Coba langsung. Jika gagal, Ares akan meminta izin sebelum memakai relay.",
                            "Try direct first. Ares asks before using the relay.",
                          )
                        : t(
                            "Kirim dari browser langsung ke penyedia.",
                            "Send directly from the browser to the provider.",
                          )}
                </small>
              </div>
              <div>
                <label htmlFor="provider-key">API Key</label>
                <div className="provider-secret">
                  <input
                    id="provider-key"
                    type={revealKey ? "text" : "password"}
                    disabled={busy}
                    autoComplete="off"
                    autoCapitalize="none"
                    value={config.key}
                    spellCheck={false}
                    onChange={(e) => {
                      const key = e.target.value.trim();
                      if (!key) reveal(false);
                      set({
                        key,
                        keyOrigin: config.key ? config.keyOrigin : origin,
                        ready: false,
                        model: config.ready ? "" : config.model,
                        models: [],
                        inline: false,
                      });
                      fail("");
                    }}
                  />
                  <Icon
                    icon={revealKey ? EyeOff : Eye}
                    title={
                      revealKey
                        ? t("Sembunyikan API key", "Hide API key")
                        : t("Tampilkan API key", "Show API key")
                    }
                    aria-pressed={revealKey}
                    disabled={busy || !config.key}
                    onClick={() => reveal(!revealKey)}
                  />
                </div>
              </div>
              {needsApproval && (
                <div className="provider-confirm">
                  <p>
                    {t("Gunakan API key ini untuk", "Use this API key for")}{" "}
                    <strong>{origin}</strong>?
                  </p>
                  <button className="btn" type="button" onClick={() => set({ keyOrigin: origin })}>
                    {t("Izinkan tujuan ini", "Allow this destination")}
                  </button>
                </div>
              )}
              <button disabled={busy || needsApproval || invalidRoute} className="primary btn">
                <RefreshCw />
                {busy ? "..." : t("Simpan & ambil model", "Save & fetch models")}
              </button>
              <label>
                Model ID
                <input
                  disabled={busy}
                  value={config.model}
                  onChange={(e) => {
                    set({ model: e.target.value, ready: false, inline: false });
                    fail("");
                  }}
                />
              </label>
              {config.model && (
                <>
                  <label>
                    {t("Instruksi tambahan", "Custom instructions")}
                    <textarea
                      value={config.custom || ""}
                      onChange={(e) => set({ custom: e.target.value })}
                    />
                  </label>
                  {["agentModel", "inlineModel"].map((key) => (
                    <label key={key}>
                      {key === "agentModel" ? "Agent" : "Inline"}
                      <select
                        disabled={busy}
                        value={config[key] || ""}
                        onChange={(e) => set({ [key]: e.target.value })}
                      >
                        <option value="">{t("Model utama", "Default model")}</option>
                        {[...new Set([config[key], ...config.models])].filter(Boolean).map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <label className="checkrow">
                    <input
                      type="checkbox"
                      checked={!!config.stream}
                      onChange={(e) => set({ stream: e.target.checked })}
                    />
                    {t("Streaming respons (SSE)", "Stream replies (SSE)")}
                  </label>
                  <label className="checkrow">
                    <input
                      type="checkbox"
                      disabled={!!copilotControl.provider || invalidRoute || !base || needsApproval}
                      checked={!!config.inline && !copilotControl.provider}
                      onChange={(e) => set({ inline: e.target.checked })}
                    />
                    Inline autocomplete
                  </label>
                  <p>
                    {t(
                      "Saat aktif, kode di sekitar kursor otomatis dikirim ke penyedia ini. Alt+\\ untuk meminta saran, Tab untuk menerima.",
                      "When enabled, nearby code is sent to this provider as you type. Alt+\\ requests a suggestion, Tab accepts it.",
                    )}
                  </p>
                  {config.inline && !copilotControl.provider && (
                    <small role="status">
                      {inlineLabel(inlineStatus, t)} · {config.inlineModel || config.model}
                    </small>
                  )}
                </>
              )}
              {config.model.trim() && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy || needsApproval || invalidRoute}
                  onClick={() => {
                    try {
                      reveal(false);
                      set({ url: endpoint(config.url), model: config.model.trim(), ready: true });
                      setup(false);
                      fail("");
                    } catch {
                      fail(t("Alamat tidak valid", "Invalid URL"));
                    }
                  }}
                >
                  {t("Gunakan model", "Use model")}
                </button>
              )}
            </>
          )}
          {!!agentOptions.length && (
            <label>
              {t("Profil untuk Agent", "Agent profile")}
              <select
                value={config.agentProfile || ""}
                disabled={busy}
                onChange={(e) => set({ agentProfile: e.target.value })}
              >
                <option value="">{t("Ikuti profil chat", "Same as chat")}</option>
                {agentOptions.map((p) => (
                  <option key={p.id} value={p.id} disabled={!p.ready}>
                    {profileName(p, t)} ·{" "}
                    {p.ready ? p.agentModel || p.model : t("Belum siap", "Not ready")}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => {
              if (
                !confirm(
                  t(
                    "Hapus profil ini dan chat terkait di proyek ini?",
                    "Delete this profile and its chats in this project?",
                  ),
                )
              )
                return;
              reveal(false);
              if (copilot && copilotControl.client) copilotControl.toggle();
              profiles.remove();
              changeThread(null);
              update((old) =>
                old.filter((item) =>
                  config.id === "default"
                    ? item.provider !== config.url
                    : !item.provider.startsWith(config.id + ":"),
                ),
              );
            }}
          >
            {t("Hapus profil", "Delete profile")}
          </button>
        </form>
      ) : (
        <div className="column gap-3 min-h-full pb-4" inert={saving} aria-busy={saving}>
          <div className="flex items-center">
            <select
              aria-label="Model"
              disabled={busy}
              value={config.model}
              onChange={(e) => set({ model: e.target.value })}
            >
              {[...new Set([config.model, ...config.models])].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <Icon
              disabled={busy || !!proposal.length}
              title={t("Penyedia", "Provider")}
              icon={Settings2}
              onClick={() => {
                choose("Ask");
                offer(false);
                setup(true);
                propose([]);
              }}
            />
          </div>
          <small>
            {host} {route === "relay" && !copilot && " · Via Ares "}{" "}
            {!copilot && `· ${usage.toLocaleString()} tokens `}
          </small>
          {copilotControl.client && (
            <CopilotSuggestions control={copilotControl} t={t} signedIn={signedIn} />
          )}
          {quotaPanel}
          <div className="panel-actions">
            <select
              aria-label={t("Percakapan", "Conversation")}
              className="min-w-0 flex-1"
              value={thread}
              disabled={busy || !!proposal.length}
              onChange={(e) => changeThread(e.target.value)}
            >
              {!threads.has(thread) && (
                <option value={thread}>{t("Percakapan kosong", "Empty chat")}</option>
              )}
              {[...threads]
                .filter(
                  ([id, rows]) =>
                    id === thread ||
                    rows.some((row) =>
                      row.content.toLowerCase().includes(search.trim().toLowerCase()),
                    ),
                )
                .map(([id, rows]) => (
                  <option key={id} value={id}>
                    {(rows.find((row) => row.role === "user") || rows[0]).content.slice(0, 64)}
                  </option>
                ))}
            </select>
            <button
              className="btn"
              disabled={busy || !history.length || !!proposal.length}
              onClick={() => changeThread(crypto.randomUUID())}
            >
              {t("Chat baru", "New chat")}
            </button>
          </div>
          {rememberChat && (
            <label className="checkrow">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => rememberChat(e.target.checked)}
              />
              {t(
                "Simpan chat di browser ini (teks biasa)",
                "Keep chat in this browser (plain text)",
              )}
            </label>
          )}
          {chatStorageError && (
            <p role="alert">
              {t(
                "Riwayat browser gagal diperbarui. Ekspor percakapan sebelum keluar.",
                "Browser history could not be updated. Export your chat before leaving.",
              )}
            </p>
          )}
          <Mcp
            key={JSON.stringify([conversation, thread])}
            t={t}
            attach={(value) => ask((old) => old + "\nMCP:\n" + value)}
          />
          {!!history.length && (
            <>
              <input
                type="search"
                aria-label={t("Cari percakapan", "Search chat")}
                placeholder={t("Cari percakapan…", "Search chat…")}
                value={search}
                onChange={(e) => filter(e.target.value)}
              />
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  downloadJSON(
                    "ares-chat",
                    history.map(({ role, content, usage }) => ({ role, content, usage })),
                  )
                }
              >
                {t("Ekspor percakapan", "Export chat")}
              </button>
              <button
                disabled={busy || !!proposal.length}
                className="purple text-left"
                onClick={() => {
                  if (!confirm(t("Hapus percakapan ini?", "Clear this conversation?"))) return;
                  update((old) =>
                    old.filter(
                      (item) =>
                        item.provider !== conversation || (item.thread ?? "legacy") !== thread,
                    ),
                  );
                  changeThread(null);
                }}
              >
                {t("Hapus percakapan", "Clear chat")}
              </button>
            </>
          )}
          {history
            .filter((msg) => msg.content.toLowerCase().includes(search.trim().toLowerCase()))
            .map((msg, i) => (
              <section key={i} className="message">
                <b>
                  {msg.role === "user" ? t("Kamu", "You") : "Ares AI"}{" "}
                  {msg.usage ? ` · ${msg.usage} tokens` : ""}
                </b>
                {msg.role === "assistant" ? <Answer text={msg.content} /> : msg.content}
              </section>
            ))}
          {busy && (
            <section role="status" className="message">
              {partial || t("Menunggu respons…", "Waiting for response…")}
            </section>
          )}
          {reviewKey && (
            <ReviewStorage
              key={reviewKey}
              storageKey={reviewKey}
              {...{ t, map, proposal, resume, busy }}
            />
          )}
          {!!tasks.length && (
            <details open>
              <summary>
                {t("Tugas terakhir", "Latest tasks")} ·{" "}
                {tasks.filter((x) => x.state === "applied").length}/{tasks.length}
              </summary>
              <ul aria-live="polite">
                {tasks.map(({ path, state }) => (
                  <li className="break-all" key={path}>
                    {path} ·{" "}
                    {
                      {
                        pending: t("Tinjau", "Review"),
                        partial: t("Sebagian", "Partial"),
                        applied: t("Diterapkan", "Applied"),
                        rejected: t("Ditolak", "Rejected"),
                        undone: t("Diurungkan", "Undone"),
                      }[state]
                    }
                  </li>
                ))}
              </ul>
            </details>
          )}
          {proposal.map((item) => (
            <div className="proposal" key={item.path}>
              <button className="listbutton" onClick={() => review(item)}>
                Diff · {item.path}
              </button>
              <Hunks edit={item} t={t} apply={(replacement) => apply([replacement], false, item)} />
              <div className="panel-actions">
                <button className="btn" onClick={() => apply([item])}>
                  {t("Terapkan", "Apply")}
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    mark([item], "rejected");
                    propose((items) => items.filter((x) => x !== item));
                  }}
                >
                  {t("Tolak", "Reject")}
                </button>
              </div>
            </div>
          ))}
          {proposal.length > 1 && (
            <div className="panel-actions">
              <button className="btn primary" onClick={() => apply(proposal)}>
                {t("Terapkan semua", "Apply all")}
              </button>
              <button
                className="btn"
                onClick={() => {
                  mark(proposal, "rejected");
                  propose([]);
                }}
              >
                {t("Tolak semua", "Reject all")}
              </button>
            </div>
          )}
          {!!undo.length && (
            <button className="btn" disabled={busy} onClick={() => apply(undo[0], true)}>
              {t("Urungkan edit AI", "Undo AI edit")} ({undo.length})
            </button>
          )}
          <form className="stack mt-auto" onSubmit={submit}>
            <details>
              <summary>
                {t("Konteks", "Context")} ({selected.length})
              </summary>
              <input
                type="search"
                aria-label={t("Cari berkas konteks", "Search context files")}
                placeholder={t("Cari berkas…", "Search files…")}
                value={scope}
                onChange={(e) => narrow(e.target.value)}
              />
              <div className="context-list">
                {paths
                  .filter((p) => p.toLowerCase().includes(scope.toLowerCase()))
                  .map((p) => (
                    <label key={p} className="checkrow">
                      <input
                        type="checkbox"
                        disabled={(p === active && mode === "Edit") || busy}
                        checked={selected.includes(p)}
                        onChange={(e) => {
                          select(e.target.checked ? [...extra, p] : extra.filter((x) => x !== p));
                        }}
                      />
                      {p}
                    </label>
                  ))}
              </div>
            </details>
            <p>
              {t(
                "Kirim percakapan dan berkas terpilih ke",
                "Send recent chat and selected files to",
              )}{" "}
              {destination}{" "}
              {agent?.ready && ` (${profileName(agent, t)} · ${agent.agentModel || agent.model})`}:{" "}
              <b>{selected.join(", ") || t("Tanpa berkas", "No files")}</b>
            </p>
            <textarea
              required
              disabled={busy}
              aria-label="Prompt"
              placeholder={t("Tanya Ares AI", "Ask Ares AI")}
              rows={4}
              value={prompt}
              onChange={(e) => ask(e.target.value)}
            />
            <div className="flex gap-2">
              <select
                aria-label="Mode"
                disabled={busy}
                value={mode}
                onChange={(e) => {
                  choose(e.target.value);
                  setThread(null);
                  offer(false);
                  fail("");
                }}
              >
                {modes.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              {busy ? (
                <Icon title="Stop" icon={X} onClick={() => controller.current?.abort()} />
              ) : (
                <button
                  className="btn primary"
                  aria-label={t("Kirim", "Send")}
                  disabled={!!proposal.length || (mode === "Edit" && !active) || !prompt.trim()}
                >
                  <ArrowUp />
                </button>
              )}
            </div>
          </form>
        </div>
      )}
      {canRelay &&
        config.key &&
        route === "auto" &&
        (offerRelay || (config.inline && inlineStatus === "network")) && (
          <div className="provider-confirm" role="status">
            <p>
              {t(
                "Teruskan API key dan permintaan melalui Ares ke",
                "Send the API key and requests through Ares to",
              )}{" "}
              <strong>{host}</strong>?{" "}
              {t(
                "Pesan tidak dikirim ulang otomatis.",
                "Messages are never retried automatically.",
              )}
            </p>
            <button
              disabled={busy || needsApproval}
              className="btn"
              type="button"
              onClick={(e) => {
                setRoute("relay");
                if (settings) connect(e, { ...config, route: "relay" });
              }}
            >
              {settings
                ? t("Izinkan & ambil model", "Allow & fetch models")
                : t("Gunakan Via Ares", "Use Via Ares")}
            </button>
          </div>
        )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
