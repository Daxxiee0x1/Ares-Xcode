import { createContext, useContext, useEffect, useState } from "react";
import { AresMark } from "../ui/Controls";
import { api, cloud } from "./workspace";
import { download } from "./files";
import { ArrowRight, AtSign, Check, Download, Laptop, Link2, LoaderCircle, Mail, ShieldCheck, UserRound } from "lucide-react";

const tones = ["#bda6ff", "#9bcfff", "#8fddc8", "#f5ce7b", "#f7aaa3", "#e99fd4"];
export const LoginPreview = createContext(null);
function AvatarColors({ t, tone, choose }) {
  return (
    <div className="flex gap-2" role="group" aria-label={t("Warna avatar", "Avatar color")}>
      {tones.map((color, index) => (
        <button
          type="button"
          key={color}
          className="avatar-tone"
          style={{ backgroundColor: color }}
          aria-label={`Avatar ${index + 1}`}
          aria-pressed={tone === index}
          onClick={() => choose(index)}
        >
          {tone === index && <Check size={17} />}
        </button>
      ))}
    </div>
  );
}
export function Avatar({ user, fallback }) {
  return (
    <b style={{ backgroundColor: tones[user?.avatarTone] }}>
      {Array.from(user?.name || fallback)[0]?.toUpperCase()}
    </b>
  );
}
const reviewingInvites = location.hash === "#invitations";
const afterLogin = reviewingInvites ? "/dashboard#invitations" : "/dashboard";
export async function githubLogin(link = false, copilot = false) {
  const destination = reviewingInvites && !link
    ? afterLogin
    : copilot ? "/dashboard?copilot=setup" : "/dashboard?github=connected";
  const { url } = await api(link ? "auth/link-social" : "auth/sign-in/social", {
    provider: "github",
    callbackURL: location.origin + destination,
    errorCallbackURL: location.origin + (copilot ? "/?copilot=cancelled" : "/dashboard?github=cancelled"),
    disableRedirect: true,
  }, AbortSignal.timeout(15000));
  if (new URL(url).origin !== "https://github.com") throw Error("Invalid GitHub URL");
  location.assign(url);
}
export function Account({ user, login, t }) {
  const [name, setName] = useState(user.name || "");
  const [tone, choose] = useState(user.avatarTone ?? 0);
  const [info, show] = useState(null),
    [revision, reload] = useState(0);
  const [confirmEmail, typeEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState(false);
  const [message, note] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    Promise.all([api("account", null, signal), api("providers", null, signal)])
      .then(([data, available]) => {
        if (!controller.signal.aborted) show({ ...data, available });
      })
      .catch(() => {
        if (!controller.signal.aborted) show(false);
      });
    return () => controller.abort();
  }, [revision]);
  async function submit(action, id) {
    if (busy) return;
    if (
      action === "revoke-other-sessions" &&
      !confirm(
        t(
          "Keluar dari sesi lain? Ekspor perubahan yang belum tersimpan di perangkat lain dahulu.",
          "Sign out other sessions? Export unsaved changes on other devices first.",
        ),
      )
    )
      return;
    setBusy(true);
    fail(false);
    note("");
    try {
      if (action === "link") return await githubLogin(true);
      if (action === "delete") {
        if (
          !confirm(
            t(
              "Hapus akun Ares secara permanen? Tindakan ini tidak dapat dibatalkan.",
              "Permanently delete your Ares account? This cannot be undone.",
            ),
          )
        )
          return;
        await api("account/delete", { confirmEmail }, AbortSignal.timeout(15000));
        return location.replace("/");
      }
      if (action === "export") {
        const data = await api("account/export", null, AbortSignal.timeout(15000));
        const archive = { "account.json": JSON.stringify(data, null, 2) };
        for (const project of data.projects)
          if (project.role === "owner") {
            const snapshot = await api(
              `account/export/${project.id}`,
              null,
              AbortSignal.timeout(30000),
            );
            archive[`projects/${project.id}.json`] = JSON.stringify(snapshot);
          }
        await download(archive, "ares-account");
        return;
      }
      if (action === "revoke") {
        await api("account/revoke", { id }, AbortSignal.timeout(15000));
        reload((n) => n + 1);
        return;
      }
      await api(
        "auth/" + action,
        action === "update-user" ? { name: name.trim(), avatarTone: tone } : {},
        AbortSignal.timeout(15000),
      );
      if (action === "sign-out") return location.replace("/");
      if (action === "update-user") {
        login({ ...user, name: name.trim(), avatarTone: tone });
        setName(name.trim());
        note(t("Nama tersimpan.", "Name saved."));
      } else {
        note(t("Sesi lain telah diakhiri.", "Other sessions signed out."));
        reload((n) => n + 1);
      }
    } catch (err) {
      fail(
        action === "delete" && err.status === 409
          ? t(
              "Alihkan atau hapus permanen semua proyek milik Anda, termasuk arsip dan sampah.",
              "Transfer or permanently remove all owned projects, including archives and trash.",
            )
          : t(
              "Periksa koneksi dan sesi, lalu coba lagi.",
              "Check your connection and session, then retry.",
            ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack account-settings">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit("update-user");
        }}
      >
        <fieldset className="stack" disabled={busy}>
          <div className="flex items-center gap-3">
            <div className="account">
              <Avatar user={{ name, avatarTone: tone }} fallback={user.email} />
            </div>
            <div className="min-w-0">
              {user.username && <strong className="block truncate">@{user.username}</strong>}
              <b className="block truncate">{user.email}</b>
              {user.emailVerified && (
                <small className="inline-flex items-center gap-1">
                  <ShieldCheck size={14} />
                  {t("Terverifikasi", "Verified")}
                </small>
              )}
            </div>
          </div>
          <AvatarColors t={t} tone={tone} choose={(index) => { choose(index); note(""); }} />
          <label>
            {t("Nama tampilan", "Display name")}
            <input
              autoComplete="nickname"
              value={name}
              maxLength={60}
              required
              onChange={(e) => {
                setName(e.target.value);
                note("");
              }}
            />
          </label>
          <button
            className="btn primary"
            disabled={
              !name.trim() || (name.trim() === user.name && tone === (user.avatarTone ?? 0))
            }
          >
            {t("Simpan nama", "Save name")}
          </button>
        </fieldset>
      </form>
      {busy && <p role="status">{t("Memproses…", "Working…")}</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <fieldset className="stack" disabled={busy}>
        {info === false && (
          <button type="button" className="btn" onClick={() => reload((n) => n + 1)}>
            {t("Muat ulang info akun", "Retry account details")}
          </button>
        )}
        {info && (
          <>
            <details>
              <summary>{t("Identitas tertaut", "Linked accounts")}</summary>
              <div className="stack">
                {info.providers.map((provider) => (
                  <span key={provider} className="inline-flex items-center gap-2">
                    <Link2 size={16} />
                    {provider === "github" ? "GitHub" : provider === "google" ? "Google" : provider}
                  </span>
                ))}
                {!info.providers.length && (
                  <small>{t("Belum ada akun tertaut.", "No linked accounts.")}</small>
                )}
                {info.available.includes("github") && !info.providers.includes("github") && (
                  <button type="button" className="btn" onClick={() => submit("link")}>
                    {t("Tautkan GitHub", "Link GitHub")}
                  </button>
                )}
              </div>
            </details>
            <details>
              <summary>
                {t("Sesi perangkat", "Device sessions")} ({info.sessions.length})
              </summary>
              {info.sessions.map((session) => (
                <div key={session.id} className="invite-row py-2">
                  <Laptop size={17} />
                  <div className="grow">
                    {session.device}
                    <small className="block">{new Date(session.createdAt).toLocaleString()}</small>
                  </div>
                  {session.current ? (
                    <small>{t("Saat ini", "Current")}</small>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => submit("revoke", session.id)}
                    >
                      {t("Akhiri", "End session")}
                    </button>
                  )}
                </div>
              ))}
              <button type="button" className="btn" onClick={() => submit("revoke-other-sessions")}>
                {t("Keluar dari sesi lain", "Sign out other sessions")}
              </button>
            </details>
          </>
        )}
        <details>
          <summary>{t("Data dan privasi", "Data and privacy")}</summary>
          <div className="stack">
            <small>
              {t(
                "ZIP berisi profil, preferensi proyek dan salinan terakhir yang tersimpan dari proyek cloud milik Anda.",
                "ZIP includes your profile, project preferences and the last saved copy of your own cloud projects.",
              )}
            </small>
            <button className="btn" type="button" onClick={() => submit("export")}>
              <Download />
              {t("Ekspor data akun", "Export account data")}
            </button>
            <details>
              <summary>{t("Hapus akun", "Delete account")}</summary>
              <div className="stack">
                <p>
                  {t(
                    "Masuk dalam 10 menit terakhir dan alihkan atau hapus semua proyek milik Anda dahulu. Data lokal, cadangan, serta diskusi di proyek orang lain tetap ada.",
                    "Sign in within the last 10 minutes and transfer or remove all owned projects first. Local data, backups and discussions in other people's projects remain.",
                  )}
                </p>
                <label>
                  {t("Ketik email Anda", "Type your email")}
                  <input
                    type="email"
                    autoComplete="off"
                    value={confirmEmail}
                    onChange={(e) => typeEmail(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="btn danger"
                  disabled={!user.emailVerified || confirmEmail !== user.email}
                  onClick={() => submit("delete")}
                >
                  {t("Hapus permanen", "Delete permanently")}
                </button>
              </div>
            </details>
          </div>
        </details>
        <button type="button" className="btn" onClick={() => submit("sign-out")}>
          {t("Keluar", "Sign out")}
        </button>
      </fieldset>
    </div>
  );
}

export function LoginPage({ children }) {
  return (
    <main className="login-page">
      <section className="login-card">{children}</section>
    </main>
  );
}

export function ProfileSetup({ user, t, previewDone }) {
  const [username, setUsername] = useState("");
  const [name, setName] = useState(user.name || "");
  const [tone, choose] = useState(user.avatarTone ?? 0);
  const [busy, pending] = useState(false);
  const [error, fail] = useState("");
  async function submit(signOut) {
    if (busy) return;
    if (!cloud && previewDone) return previewDone(signOut);
    pending(true);
    fail("");
    try {
      if (signOut) await api("auth/sign-out", {}, AbortSignal.timeout(15000));
      else await api("account/profile", { username, name: name.trim(), avatarTone: tone }, AbortSignal.timeout(15000));
      location.replace(signOut ? "/" : afterLogin);
    } catch (err) {
      if (err.status === 401) return location.replace("/");
      fail(err.status === 409
        ? t("Username sudah dipakai. Pilih yang lain.", "Username taken. Try another one.")
        : t("Belum berhasil. Periksa koneksi dan coba lagi.", "Something went wrong. Check your connection and try again."));
      pending(false);
    }
  }
  return (
    <form className="sign-in account-settings profile-setup" onSubmit={(e) => {
      e.preventDefault();
      submit(false);
    }}>
      <div className="account">
        <Avatar user={{ name: name.trim() || username, avatarTone: tone }} fallback={user.email} />
      </div>
      <h2>{t("Lengkapi profil Anda", "Set up your profile")}</h2>
      <p className="sign-in-caption"><ShieldCheck aria-hidden="true" /> {user.email}</p>
      <fieldset className="sign-in-options" disabled={busy}>
        <label>
          Username
          <span className="sign-in-field">
            <AtSign aria-hidden="true" />
            <input required autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false}
              minLength={3} maxLength={24} pattern="[a-z0-9_]{3,24}" placeholder="alex_dev"
              value={username} onChange={(e) => { setUsername(e.target.value.toLowerCase()); fail(""); }}
              aria-describedby="username-rule" />
          </span>
          <small id="username-rule">{t("3–24 karakter: a–z, 0–9, atau _.", "3–24 characters: a–z, 0–9, or _.")}</small>
        </label>
        <label>
          {t("Nama tampilan", "Display name")}
          <span className="sign-in-field">
            <UserRound aria-hidden="true" />
            <input required autoComplete="nickname" maxLength={60} value={name}
              placeholder="Alex" onChange={(e) => setName(e.target.value)} />
          </span>
        </label>
        <div>
          {t("Warna avatar", "Avatar color")}
          <AvatarColors {...{ t, tone, choose }} />
        </div>
        {error && <p className="sign-in-error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy || !name.trim() || !/^[a-z0-9_]{3,24}$/.test(username)}>
          {t("Simpan dan lanjutkan", "Save and continue")}
          {busy ? <LoaderCircle className="sign-in-spinner" /> : <ArrowRight />}
        </button>
      </fieldset>
      <button type="button" className="sign-in-guest" disabled={busy} onClick={() => submit(true)}>
        {t("Keluar", "Sign out")}
      </button>
    </form>
  );
}

export default function Login({ t, done, onSetup, onGithub, cancelled = false }) {
  const demo = useContext(LoginPreview);
  const previewCode = !cloud && onSetup && demo?.code;
  const selectGithub = previewCode ? demo.onGithub : onGithub;
  const [email, setEmail] = useState(""),
    [sent, setSent] = useState(false),
    [message, status] = useState(cancelled
      ? t("Login GitHub belum selesai. Silakan coba lagi.", "GitHub sign-in was not completed. Please try again.")
      : ""),
    [busy, pending] = useState(""),
    [providers, set] = useState(cloud ? null : []),
    [remaining, wait] = useState(0);
  useEffect(() => {
    if (!cloud) return;
    api("providers", null, AbortSignal.timeout(10000))
      .then(set)
      .catch(() => {
        set([]);
        status(t("Server akun tidak dapat dihubungi.", "Account server unavailable."));
      });
  }, []);
  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => wait(remaining - 1), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);
  async function login(provider, otp, resend = false) {
    if (busy) return;
    if (provider === "github" && !reviewingInvites && selectGithub) return selectGithub();
    if (!cloud && !provider && previewCode) {
      if (sent && !resend && otp === previewCode) return onSetup({ email });
      status(sent && !resend ? t("Kode salah.", "Incorrect code.") : "");
      setSent(true);
      return;
    }
    if (!cloud) {
      status(t(
        "Masuk memerlukan server akun. Lanjutkan sebagai tamu untuk bekerja di perangkat ini.",
        "Sign-in requires an account server. Continue as guest to work on this device.",
      ));
      return;
    }
    pending(provider || (resend ? "resend" : "email"));
    status("");
    try {
      if (provider === "github") await githubLogin();
      else if (provider) {
        const data = await api("auth/sign-in/social", {
          provider,
          callbackURL: location.origin + (reviewingInvites ? afterLogin : ""),
          disableRedirect: true,
        });
        location.assign(data.url);
      } else if (!sent || resend) {
        await api("auth/email-otp/send-verification-otp", { email: email.trim(), type: "sign-in" });
        setSent(true);
        wait(30);
      } else {
        const { user } = await api("auth/sign-in/email-otp", { email: email.trim(), otp });
        if (!user.username && onSetup) onSetup(user);
        else location.replace(afterLogin);
      }
    } catch (err) {
      if (err.status === 429)
        status(
          t("Terlalu banyak permintaan. Tunggu satu menit.", "Too many requests. Wait a minute."),
        );
      else if (err.status === 503 && !provider)
        status(t("Email belum bisa dikirim. Coba lagi nanti.", "Email delivery is unavailable. Try again later."));
      else if (sent && !resend && !provider && [400, 401].includes(err.status))
        status(
          t(
            "Kode salah atau kedaluwarsa. Periksa email terbaru.",
            "Incorrect or expired code. Check your latest email.",
          ),
        );
      else
        status(
          t(
            "Tidak dapat masuk. Periksa koneksi dan coba lagi.",
            "Could not sign in. Check your connection and retry.",
          ),
        );
    } finally {
      pending("");
    }
  }
  const social = ["github", "google"].filter((name) => !cloud || providers?.includes(name));
  const withEmail = !cloud || providers?.includes("email");
  return (
    <div className="sign-in" aria-busy={!!busy}>
      <div className="sign-in-brand" aria-hidden="true">
        <AresMark />
      </div>
      <h2>{sent ? t("Periksa email Anda", "Check your email") : t("Masuk ke Ares Xcode", "Sign in to Ares Xcode")}</h2>
      <p className="sign-in-caption" aria-live="polite">
        {sent
          ? previewCode
            ? t(`Kode pratinjau: ${previewCode}. Email tidak dikirim.`, `Preview code: ${previewCode}. No email was sent.`)
            : t(`Kode dikirim ke ${email}. Berlaku 5 menit.`, `We sent a code to ${email}. It expires in 5 minutes.`)
          : t("Sinkronkan proyek dan bekerja bersama tim.", "Sync your projects and collaborate in real time.")}
      </p>
      {!sent && social.length > 0 && (
        <div className="sign-in-options">
          {social.map((provider) => (
            <button
              type="button"
              key={provider}
              className={`btn sign-in-${provider}`}
              disabled={!!busy}
              onClick={() => login(provider)}
            >
              {busy === provider ? <LoaderCircle className="sign-in-spinner" /> : (
                <img alt="" src={provider === "google" ? "/icons/google.png" : "/icons/github.svg"} />
              )}
              {t("Lanjut dengan ", "Continue with ")}{provider === "google" ? "Google" : "GitHub"}
            </button>
          ))}
        </div>
      )}
      {!sent && social.length > 0 && withEmail && <div className="sign-in-divider">{t("atau", "or")}</div>}
      {withEmail && (
        <form
          key={sent ? "otp" : "email"}
          className="sign-in-options"
          onSubmit={(e) => {
            e.preventDefault();
            login(null, e.currentTarget.elements.otp?.value);
          }}
        >
          {sent ? (
            <input
              className="sign-in-code"
              name="otp"
              aria-label={t("Kode 6 digit", "6-digit code")}
              placeholder="000000"
              autoFocus
              required
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]{6}"
              autoComplete="one-time-code"
              disabled={!!busy}
            />
          ) : (
            <label className="sign-in-field">
              <Mail aria-hidden="true" />
              <input
                type="email"
                value={email}
                aria-label={t("Alamat email", "Email address")}
                placeholder={t("Alamat email", "Email address")}
                disabled={!!busy}
                autoComplete="email"
                required
                maxLength={254}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}
          <button className="btn primary" disabled={!!busy}>
            {busy === "email"
              ? (sent ? t("Memverifikasi…", "Verifying…") : t("Mengirim…", "Sending…"))
              : (sent ? t("Verifikasi kode", "Verify code") : t("Kirim kode masuk", "Send sign-in code"))}
            {busy === "email" ? <LoaderCircle className="sign-in-spinner" /> : <ArrowRight />}
          </button>
          {sent && (
            <div className="sign-in-links">
              <button type="button" disabled={!!busy} onClick={() => { setSent(false); status(""); }}>
                {t("Ubah email", "Change email")}
              </button>
              <button
                type="button"
                disabled={!!busy || remaining > 0}
                onClick={(event) => {
                  event.currentTarget.form.elements.otp.value = "";
                  login(null, null, true);
                }}
              >
                {busy === "resend" ? t("Mengirim…", "Sending…") : t("Kirim ulang", "Resend code")}
                {remaining ? ` (${remaining}s)` : ""}
              </button>
            </div>
          )}
        </form>
      )}
      {message && <p className="sign-in-error" role="alert">{message}</p>}
      {providers === null && (
        <p role="status">{t("Memeriksa metode masuk…", "Checking sign-in methods…")}</p>
      )}
      {cloud && !message && providers?.length === 0 && (
        <p>
          {t(
            "Mode lokal. Hubungkan server akun PostgreSQL dan penyedia login untuk masuk.",
            "Local mode. Connect a PostgreSQL account server and a login provider to sign in.",
          )}
        </p>
      )}
      <button type="button" className="sign-in-guest" disabled={!!busy} onClick={done}>
        <UserRound aria-hidden="true" />
        {t("Lanjut sebagai tamu", "Continue as guest")}
      </button>
    </div>
  );
}
