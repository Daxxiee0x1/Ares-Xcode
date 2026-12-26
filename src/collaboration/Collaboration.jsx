import { useEffect, useMemo, useState, useRef } from "react";
import { ArrowUp, AtSign } from "lucide-react";
import { api, savePreferences } from "../projects/workspace";
import { appendDiscussion, discussionActivity, lineAnchor, linkedLine } from "./documents";
import { observeFields } from "./cursorPresence";

function DiscussionLink({ map, item, t, open }) {
  const lineNumber = linkedLine(map, item);
  if (!lineNumber)
    return (
      <small className="block break-all">
        {item.path} · {t("Tautan tidak tersedia", "Link unavailable")}
      </small>
    );
  return (
    <button
      className="purple break-all"
      onClick={() => open(item.path, { path: item.path, lineNumber, column: 1 })}
    >
      {item.path}:{lineNumber}
    </button>
  );
}

export function useDiscussion(doc, project, user) {
  const messages = doc.getArray("discussion");
  const [chat, set] = useState(() => messages.toArray());
  useEffect(() => {
    const refresh = () => set(messages.toArray());
    messages.observe(refresh);
    refresh();
    return () => messages.unobserve(refresh);
  }, [messages]);
  return useMemo(
    () => ({
      messages,
      chat,
      ...discussionActivity(chat, project.owner && user?.id, project.readIds),
    }),
    [messages, chat, project.owner, project.readIds, user?.id],
  );
}

export function Collaboration({
  t,
  map,
  awareness,
  user,
  project,
  open,
  path,
  pos,
  discussion,
  sync,
  memberRevision,
  restricted,
}) {
  const resolved = map.doc.getMap("resolved");
  const [following, follow] = useState(null);
  const jumpTo = useRef(open);
  useEffect(() => {
    jumpTo.current = open;
  }, [open]);
  useEffect(() => {
    if (following === null) return;
    let last = "";
    const jump = () => {
      if (!awareness.getStates().has(following)) {
        follow(null);
        return;
      }
      const loc = awareness.getStates().get(following)?.location;
      if (
        !loc ||
        typeof loc.path !== "string" ||
        !map.has(loc.path) ||
        !Number.isInteger(loc.lineNumber) ||
        !Number.isInteger(loc.column) ||
        document.querySelector("dialog[open]")
      )
        return;
      const next = JSON.stringify([loc.path, loc.lineNumber, loc.column]);
      if (last === next) return;
      last = next;
      jumpTo.current(loc.path, { path: loc.path, lineNumber: loc.lineNumber, column: loc.column });
    };
    jump();
    awareness.on("change", jump);
    return () => awareness.off("change", jump);
  }, [following, awareness]);
  const [thread, reply] = useState(null),
    [statuses, mark] = useState(resolved.toJSON());
  useEffect(() => {
    const render = () => mark(resolved.toJSON());
    resolved.observe(render);
    return () => resolved.unobserve(render);
  }, [resolved]);
  const { chat, unread, replies, mentions } = discussion;
  const [members, list] = useState([]),
    [participants, roster] = useState(null),
    [attempt, retry] = useState(0),
    [recipient, choose] = useState(""),
    [receipt, saving] = useState(""),
    [link, attach] = useState(false),
    [message, draft] = useState("");
  useEffect(() => {
    if (!project.owner) return;
    const controller = new AbortController();
    roster(null);
    api(
      `projects/${project.id}/participants`,
      null,
      AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    )
      .then((rows) => {
        if (!controller.signal.aborted) roster(rows.filter((p) => p.id !== user.id));
      })
      .catch(() => {
        if (!controller.signal.aborted) roster(false);
      });
    return () => controller.abort();
  }, [project.id, project.owner, user?.id, memberRevision, attempt]);
  useEffect(() => {
    const online = () =>
      list(
        [...awareness.getStates()]
          .filter(([, p]) => typeof p.name === "string")
          .map(([id, p]) => ({ ...p, id })),
      );
    return observeFields(awareness, ["name", "hue", "location"], online);
  }, [awareness]);
  const mention = participants && participants.find((p) => p.id === recipient);
  async function markRead() {
    saving("pending");
    try {
      await savePreferences(project, { readIds: [...unread].reverse().slice(0, 200) }, sync);
      saving("");
    } catch {
      saving("failed");
    }
  }
  const [posting, post] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!message.trim() || (recipient && !mention) || restricted === "viewer" || posting === "busy")
      return;
    if (restricted === "commenter") {
      post("busy");
      try {
        await api(
          `projects/${project.id}/comment`,
          {
            message: message.trim(),
            generation: project.generation,
            replyTo: thread?.id,
            mentionId: mention?.id,
            ...(link && path ? { path, lineNumber: pos.lineNumber } : {}),
          },
          AbortSignal.timeout(20000),
        );
        post("");
      } catch {
        post("error");
        return;
      }
    } else
      appendDiscussion(map.doc, {
        id: crypto.randomUUID(),
        ...(project.owner ? { author: user.id } : {}),
        ...(mention ? { mention: { id: mention.id, name: mention.name || "Editor" } } : {}),
        name: user?.name || (project.owner ? "Editor" : t("Tamu", "Guest")),
        message: message.trim(),
        time: Date.now(),
        ...(thread ? { replyTo: thread.id } : {}),
        ...(link && path
          ? { path, lineNumber: pos.lineNumber, anchor: lineAnchor(map, path, pos.lineNumber) }
          : {}),
      });
    draft("");
    choose("");
    reply(null);
  }
  return (
    <section className="column px-3 pb-3 grow gap-3">
      {project.owner ? (
        <div className="max-h-32 overflow-auto">
          {members.map(({ id, name, location, hue }) => {
            const target =
              typeof location?.path === "string" &&
              Number.isInteger(location.lineNumber) &&
              Number.isInteger(location.column)
                ? location
                : null;
            return (
              <div key={id} className="flex items-center gap-1">
                <button
                  className="listbutton"
                  disabled={!target}
                  onClick={() => open(target.path, target)}
                >
                  <b
                    className="member-avatar"
                    style={{
                      backgroundColor: `hsl(${Number.isInteger(hue) ? hue % 360 : id % 360} 50% 32%)`,
                    }}
                  >
                    {name.charAt(0).toUpperCase()}
                  </b>
                  {name}
                  <small className="truncate">{target?.path}</small>
                </button>
                {id !== awareness.clientID && target && (
                  <button
                    className="purple follow-member"
                    aria-pressed={following === id}
                    onClick={() => follow(following === id ? null : id)}
                  >
                    {following === id ? t("Berhenti", "Stop") : t("Ikuti", "Follow")}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p>
          {t(
            "Catatan lokal. Bagikan salinan cloud untuk berdiskusi.",
            "Local notes. Share a cloud copy to collaborate.",
          )}
        </p>
      )}
      {project.owner && (
        <div className="discussion-activity" role="status">
          {unread.size > 0 && (
            <>
              <span>
                {unread.size} {t("belum dibaca", "unread")}
                {mentions.size > 0 && ` · @${mentions.size}`}
              </span>
              <button
                type="button"
                disabled={receipt === "pending"}
                className="purple"
                onClick={markRead}
              >
                {receipt === "pending"
                  ? t("Menyimpan…", "Saving…")
                  : t("Tandai semua dibaca", "Mark all read")}
              </button>
            </>
          )}
          {receipt === "failed" && (
            <p>
              {t("Status baca belum tersimpan. Coba lagi.", "Read status not saved. Try again.")}
            </p>
          )}
        </div>
      )}
      {!chat.length && <p>{t("Belum ada pesan.", "No messages yet.")}</p>}
      <div className="grow overflow-auto flex flex-col-reverse">
        {chat
          .filter((item) =>
            thread
              ? item?.id === thread.id || item?.replyTo === thread.id
              : !item?.replyTo || !chat.some((parent) => parent?.id === item.replyTo),
          )
          .reverse()
          .map(
            (item) =>
              typeof item?.message === "string" &&
              typeof item.name === "string" && (
                <section className="item shrink-0" key={item.id}>
                  <div className="flex justify-between">
                    <b className="truncate">{item.name}</b>
                    {unread.has(item.id) && <span className="purple">{t("Baru", "New")}</span>}
                    <small>
                      {new Date(item.time).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </small>
                  </div>
                  {typeof item.path === "string" && <DiscussionLink {...{ map, item, t, open }} />}
                  {typeof item.mention?.name === "string" && (
                    <strong className="purple block">
                      {item.mention.id === user?.id ? t("@Anda", "@You") : "@" + item.mention.name}
                    </strong>
                  )}
                  <div className="whitespace-pre-wrap">{item.message}</div>
                  {!thread && replies.has(item.id) && (
                    <small className="block">
                      {replies.get(item.id)} {t("balasan belum dibaca", "unread replies")}
                    </small>
                  )}
                  {!thread && typeof item.id === "string" && (
                    <div className="flex gap-3 mt-2">
                      <button className="purple" onClick={() => reply(item)}>
                        {restricted === "viewer"
                          ? t("Lihat balasan", "View replies")
                          : t("Balas", "Reply")}{" "}
                        ({chat.filter((m) => m?.replyTo === item.id).length})
                      </button>
                      {!restricted ? (
                        <button onClick={() => resolved.set(item.id, !statuses[item.id])}>
                          {statuses[item.id]
                            ? t("Buka kembali", "Reopen")
                            : t("Tandai selesai", "Resolve")}
                        </button>
                      ) : (
                        statuses[item.id] && <small>{t("Selesai", "Resolved")}</small>
                      )}
                    </div>
                  )}
                </section>
              ),
          )}
      </div>
      {thread && (
        <button className="btn" onClick={() => reply(null)}>
          {t("Semua diskusi", "All discussions")}
        </button>
      )}
      {restricted !== "viewer" && (
        <form className="stack" onSubmit={submit}>
          {posting === "error" && (
            <p role="alert">
              {t(
                "Komentar belum terkonfirmasi. Periksa diskusi sebelum mencoba lagi.",
                "Comment unconfirmed. Check the discussion before retrying.",
              )}
            </p>
          )}
          {project.owner &&
            (participants === false ? (
              <button type="button" className="purple" onClick={() => retry((n) => n + 1)}>
                {t("Anggota tidak termuat. Coba lagi", "Members unavailable. Retry")}
              </button>
            ) : participants === null ? (
              <small>{t("Memuat anggota…", "Loading members…")}</small>
            ) : (
              participants.length > 0 && (
                <label className="mention-picker">
                  <AtSign aria-hidden="true" />
                  <select
                    aria-label={t("Sebut anggota", "Mention member")}
                    value={recipient}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="">{t("Sebut anggota", "Mention member")}</option>
                    {participants.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name || "Editor"}
                        {(!p.name ||
                          participants.some(
                            (other) => other.id !== p.id && other.name === p.name,
                          )) &&
                          ` · ${p.id.slice(-6)}`}
                      </option>
                    ))}
                  </select>
                </label>
              )
            ))}
          {recipient && !mention && (
            <button type="button" onClick={() => choose("")}>
              {t("Batalkan sebutan", "Remove mention")}
            </button>
          )}
          <label className="checkrow">
            <input type="checkbox" checked={link} onChange={() => attach(!link)} />
            {t("Tautkan baris", "Link line")} {pos.lineNumber}
          </label>
          <textarea
            aria-label={t("Pesan", "Message")}
            maxLength={1000}
            disabled={posting === "busy"}
            value={message}
            required
            onChange={(e) => draft(e.target.value)}
            placeholder={t("Tulis pesan…", "Write a message…")}
          />
          <button
            className="btn primary"
            disabled={posting === "busy" || !message.trim() || (!!recipient && !mention)}
          >
            <ArrowUp />
            {t("Kirim", "Send")}
          </button>
        </form>
      )}
    </section>
  );
}
