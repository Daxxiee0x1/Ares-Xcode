import { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  Bell,
  ChevronRight,
  Mail,
  MailOpen,
  MessagesSquare,
  RefreshCw,
  UserPlus,
} from "lucide-react";
import { api, preference, store } from "./workspace";
import { Icon, Modal } from "../ui/Controls";

export const roles = (t) => ({
  owner: t("Pemilik", "Owner"),
  admin: "Admin",
  editor: "Editor",
  commenter: t("Pemberi komentar", "Commenter"),
  viewer: t("Pembaca", "Viewer"),
});

function useAccessList(path, revision, request = api) {
  const [rows, list] = useState([]);
  const [failed, fail] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [attempt, retry] = useState(0);
  const refresh = useCallback(() => retry((n) => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    fail(false);
    request(path, null, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]))
      .then((result) => {
        if (!controller.signal.aborted) {
          list(result);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [path, revision, attempt, request]);
  return { rows, failed, loaded, refresh };
}

export const InvitationPreview = createContext(null);

export function Invitations({ user, ...props }) {
  const preview = useContext(InvitationPreview);
  if (!user && !preview) return null;
  return <Inbox key={user?.id} user={user} request={user ? api : preview} {...props} />;
}

function Inbox({ t, sync, user, request, messages = 0, openDiscussion }) {
  const { rows, failed, loaded, refresh } = useAccessList("invitations", null, request);
  const [view, show] = useState(() => (location.hash === "#invitations" ? "invites" : ""));
  const key = `seen-invites:${user?.id}`;
  const [seen, setSeen] = useState(() => {
    const ids = user && preference(key, []);
    return Array.isArray(ids) ? ids : [];
  });
  const unread = rows.filter((row) => !seen.includes(row.id)).length + messages;
  useEffect(() => {
    const check = () => {
      if (!document.hidden && navigator.onLine) refresh();
    };
    const timer = setInterval(check, 30000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [refresh]);
  useEffect(() => {
    if (!view || !loaded) return;
    const ids = rows.map((row) => row.id);
    if (user) store(key, ids);
    setSeen(ids);
  }, [view, rows, loaded, key, user]);
  function close() {
    show("");
    if (location.hash === "#invitations")
      history.replaceState(history.state, "", location.pathname + location.search);
  }
  const [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [message, note] = useState("");
  async function respond(row, accept) {
    if (
      row.role === "owner" &&
      accept &&
      !confirm(
        t(
          "Terima kepemilikan dan penggunaan kuota proyek ini? Semua koneksi proyek akan ditutup.",
          "Take ownership and storage usage for this project? All project connections will close.",
        ),
      )
    )
      return;
    wait(true);
    fail("");
    note("");
    try {
      await request(
        `projects/${row.project}/respond`,
        { invitation: row.id, accept, generation: row.generation },
        AbortSignal.timeout(20000),
      );
      note(
        accept
          ? t("Undangan diterima.", "Invitation accepted.")
          : t("Undangan ditolak.", "Invitation declined."),
      );
      if (accept && user) {
        try {
          sync(await api("projects", null, AbortSignal.timeout(15000)));
        } catch {
          fail(t("Muat ulang untuk melihat proyek baru.", "Reload to see the new project."));
        }
      }
    } catch (e) {
      fail(
        e.status === 507
          ? t("Kuota akun tidak cukup.", "Not enough account storage.")
          : t(
              "Periksa kembali undangan dan koneksi Anda.",
              "Check your invitations and connection.",
            ),
      );
    } finally {
      refresh();
      wait(false);
    }
  }
  const alerts = t("Notifikasi", "Notifications");
  const invites = t("Undangan", "Invitations");
  const tabs = [
    ["alerts", alerts, Bell, unread],
    ["invites", invites, Mail, rows.length],
  ];
  return (
    <>
      <div className="inbox-tools">
        {tabs.map(([id, label, Symbol, count]) => (
          <button
            type="button"
            className="icon"
            key={id}
            title={label}
            aria-haspopup="dialog"
            aria-label={`${label} (${count})`}
            onClick={() => {
              show(id);
              refresh();
              fail("");
              note("");
            }}
          >
            <Symbol />
            {count > 0 && <span className="inbox-count">{count > 99 ? "99+" : count}</span>}
          </button>
        ))}
      </div>
      {view && (
        <Modal title={view === "alerts" ? alerts : invites} close={close} locked={busy}>
          <div className="inbox">
            {!user && (
              <p>
                {t(
                  "Pratinjau · Undangan contoh, tanpa email.",
                  "Preview · Sample invitation, no email sent.",
                )}
              </p>
            )}
            <div className="inbox-tabs">
              {tabs.map(([id, label, Symbol]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={view === id}
                  disabled={busy}
                  onClick={() => show(id)}
                >
                  <Symbol /> {label}
                </button>
              ))}
              <Icon
                icon={RefreshCw}
                disabled={busy}
                title={t("Muat ulang", "Refresh")}
                onClick={() => {
                  fail("");
                  refresh();
                }}
              />
            </div>
            {message && <p role="status">{message}</p>}
            {view === "alerts" && messages > 0 && (
              <button
                className="inbox-item"
                onClick={() => {
                  close();
                  openDiscussion();
                }}
              >
                <MessagesSquare />
                <strong>
                  {t(
                    `${messages} pesan proyek belum dibaca`,
                    `${messages} unread project messages`,
                  )}
                </strong>
                <ChevronRight />
              </button>
            )}
            {!loaded && !failed && <p role="status">{t("Memuat…", "Loading…")}</p>}
            {loaded && !failed && !rows.length && (view === "invites" || !messages) && (
              <div className="inbox-empty">
                <MailOpen />
                <strong>
                  {view === "alerts"
                    ? t("Tidak ada notifikasi", "No notifications")
                    : t("Tidak ada undangan tertunda", "No pending invitations")}
                </strong>
                <p>
                  {t(
                    "Undangan proyek baru akan muncul di sini.",
                    "New project invitations will appear here.",
                  )}
                </p>
              </div>
            )}
            {rows.map((row) =>
              view === "alerts" ? (
                <button className="inbox-item" key={row.id} onClick={() => show("invites")}>
                  <UserPlus />
                  <span>
                    <strong>{row.name}</strong>
                    <small>
                      {row.sender || "Ares"} {t("mengundang Anda sebagai", "invited you as")}{" "}
                      {roles(t)[row.role]}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ) : (
                <section className="invite-card" key={row.id}>
                  <div className="inbox-item">
                    <UserPlus />
                    <span>
                      <strong>{row.name}</strong>
                      <small>
                        {t("Dari", "From")} {row.sender || "Ares"} ·{" "}
                        {t("Berlaku sampai", "Expires")}{" "}
                        {new Date(row.expiresAt).toLocaleDateString(t("id-ID", "en-US"), {
                          dateStyle: "medium",
                        })}
                      </small>
                    </span>
                    <b>{roles(t)[row.role]}</b>
                  </div>
                  <div className="invite-row">
                    <button className="btn" disabled={busy} onClick={() => respond(row, false)}>
                      {t("Tolak", "Decline")}
                    </button>
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() => respond(row, true)}
                    >
                      {t("Terima", "Accept")}
                    </button>
                  </div>
                </section>
              ),
            )}
            {(error || failed) && (
              <p role="alert">
                {error || t("Undangan tidak termuat.", "Invitations unavailable.")}
              </p>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

export default function ProjectAccess({ project, t, user, revision, changed }) {
  const base = `projects/${project.id}/`;
  const { rows, failed, refresh } = useAccessList(base + "editors", revision);
  const [busy, wait] = useState(false),
    [message, note] = useState(""),
    [error, fail] = useState("");
  const [transfer, select] = useState(null);
  const owner = project.owner === user.id;
  const labels = roles(t);
  const options = ["editor", "commenter", "viewer", ...(owner ? ["admin"] : [])].map((role) => (
    <option value={role} key={role}>
      {labels[role]}
    </option>
  ));
  async function submit(action, body, form) {
    wait(true);
    note("");
    fail("");
    try {
      const result = await api(
        base + action,
        { ...body, generation: project.generation },
        AbortSignal.timeout(20000),
      );
      form?.reset();
      select(null);
      changed((n) => n + 1);
      note(
        ["transfer", "invite", "resend"].includes(action)
          ? result.mailEnabled
            ? t(
                "Undangan aktif. Akun terverifikasi akan diberi tahu di aplikasi dan melalui email.",
                "Invitation active. Verified accounts are notified in the app and by email.",
              )
            : t(
                "Undangan aktif di aplikasi untuk akun terverifikasi. Email undangan dinonaktifkan.",
                "In-app invitation active for verified accounts. Invitation email is disabled.",
              )
          : t("Akses diperbarui.", "Access updated."),
      );
    } catch (err) {
      fail(
        err.status === 429
          ? t("Tunggu satu menit sebelum mengirim ulang.", "Wait a minute before resending.")
          : t(
              "Periksa akun terverifikasi, hak Anda dan undangan yang masih aktif.",
              "Check the verified account, your permissions and pending invitations.",
            ),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset disabled={busy} className="stack access-list">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          submit(
            "invite",
            { email: form.elements.email.value.trim(), role: form.elements.role.value },
            form,
          );
        }}
      >
        <label>
          {t("Email akun terdaftar", "Registered account email")}
          <input type="email" name="email" required />
        </label>
        <label>
          {t("Peran", "Role")}
          <select name="role">{options}</select>
        </label>
        <button className="btn primary">
          <UserPlus />
          {t("Kirim undangan", "Send invitation")}
        </button>
      </form>
      <div className="flex items-center justify-between">
        <strong>{t("Anggota dan undangan", "Members and invitations")}</strong>
        <Icon
          icon={RefreshCw}
          title={t("Muat ulang anggota", "Refresh members")}
          onClick={refresh}
        />
      </div>
      {message && <p role="status">{message}</p>}
      {(failed || error) && (
        <p role="alert">
          {error || t("Daftar anggota tidak tersedia.", "Member list unavailable.")}
        </p>
      )}
      {rows.map((m) => {
        const canManage = owner || (m.role !== "admin" && m.member !== user.id);
        return (
          <section key={m.invitation || m.member} className="stack">
            <div className="break-all">{m.email}</div>
            {m.invitation ? (
              <div className="invite-row">
                <small className="grow">
                  {labels[m.role]} · {t("Menunggu hingga", "Pending until")}{" "}
                  {new Date(m.expiresAt).toLocaleDateString()}
                </small>
                <button
                  type="button"
                  className="btn"
                  onClick={() => submit("resend", { invitation: m.invitation })}
                >
                  <Mail /> {t("Kirim ulang", "Resend")}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => submit("cancel", { invitation: m.invitation })}
                >
                  {t("Batalkan undangan", "Cancel invitation")}
                </button>
              </div>
            ) : canManage ? (
              <>
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`${t("Peran", "Role")} · ${m.email}`}
                    value={m.role}
                    onChange={(e) => {
                      if (
                        confirm(
                          t(
                            "Ubah peran dan putuskan sesi proyek anggota ini?",
                            "Change role and disconnect this member’s project sessions?",
                          ),
                        )
                      )
                        submit("role", { member: m.member, role: e.target.value });
                    }}
                  >
                    {options}
                  </select>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={() => submit("revoke", { member: m.member })}
                  >
                    {t("Cabut akses", "Revoke")}
                  </button>
                </div>
                {owner &&
                  ["editor", "admin"].includes(m.role) &&
                  !rows.some((i) => i.invitation && i.member === m.member) &&
                  (transfer !== m.member ? (
                    <button
                      type="button"
                      className="purple text-left"
                      onClick={() => select(m.member)}
                    >
                      {t("Alihkan kepemilikan", "Transfer ownership")}
                    </button>
                  ) : (
                    <form
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault();
                        submit("transfer", {
                          member: m.member,
                          confirmName: e.currentTarget.elements.confirmName.value,
                        });
                      }}
                    >
                      <p>
                        {t(
                          "Setelah diterima, Anda menjadi editor. Simpan perubahan sebelum melanjutkan.",
                          "You become an editor after acceptance. Save changes before continuing.",
                        )}
                      </p>
                      <label>
                        {t("Ketik nama proyek", "Type project name")}: {project.name}
                        <input name="confirmName" required autoComplete="off" />
                      </label>
                      <button className="btn danger">
                        {t("Minta transfer", "Request transfer")}
                      </button>
                      <button type="button" onClick={() => select(null)}>
                        {t("Batal", "Cancel")}
                      </button>
                    </form>
                  ))}
              </>
            ) : (
              <small>{labels[m.role]}</small>
            )}
          </section>
        );
      })}
    </fieldset>
  );
}
