import { AresMark, useModalRef } from "../ui/Controls";
import { useRef, useState } from "react";
import {
  ArrowRight,
  Bot,
  Check,
  Copy,
  ExternalLink,
  LoaderCircle,
  ShieldCheck,
  X,
} from "lucide-react";
import "../styles/copilot.css";

function DeviceCode({ code, t }) {
  const ref = useRef(null);
  const [feedback, setFeedback] = useState("");
  const copyLabel = t("Salin kode perangkat", "Copy device code");
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setFeedback(t("Kode disalin", "Code copied"));
    } catch {
      setFeedback(t("Salin kode secara manual", "Copy the code manually"));
      if (ref.current) window.getSelection()?.selectAllChildren(ref.current);
    }
  }
  return (
    <div className="cp-code">
      <small aria-live="polite">{feedback || copyLabel}</small>
      <button type="button" aria-label={`${copyLabel}: ${code}`} onClick={copy}>
        <code ref={ref}>{code}</code>
        <Copy />
      </button>
    </div>
  );
}

function Switch({ label, checked, change, disabled }) {
  return (
    <label>
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        disabled={disabled}
        onClick={() => change(!checked)}
      >
        <i />
      </button>
    </label>
  );
}

export function SuggestionSwitches({ control }) {
  const { inline, enable, nes, next } = control;
  return (
    <>
      <Switch
        label="Inline suggestions"
        checked={inline}
        change={(value) => {
          enable(value);
          if (!value) next(false);
        }}
      />
      <Switch
        label="Next Edit Suggestions"
        checked={inline && nes}
        change={next}
        disabled={!inline}
      />
    </>
  );
}

export function CopilotDialog({ control, t }) {
  const ref = useModalRef();
  return (
    <dialog
      className="cp-dialog"
      aria-label="GitHub Copilot"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        control.close();
      }}
    >
      <CopilotFlow control={control} t={t} close={control.close} />
    </dialog>
  );
}

export default function CopilotFlow({ t, control, login, close, simulate }) {
  const [busy, setBusy] = useState(false);
  const [failed, fail] = useState(false);
  const [info, showInfo] = useState(!!control?.session.ready);
  const {
    session = {},
    client,
    inline,
    reconnect,
    setReconnect,
    toggle,
    message,
  } = control || {};
  const { ready, code, error, retrying } = session;
  const step = login ? 0 : ready ? (info ? 3 : 2) : 1;
  const pending = busy || (client && !ready && !code);
  const stages = [
    "GitHub",
    t("Koneksi", "Connection"),
    t("Berhasil", "Success"),
    t("Informasi", "Details"),
  ];
  const titles = [
    t("Masuk dengan GitHub", "Sign in with GitHub"),
    t("Hubungkan Copilot", "Connect Copilot"),
    t("Copilot terhubung", "Copilot connected"),
    t("Informasi Copilot", "Copilot details"),
  ];
  const description = [
    t(
      "Gunakan GitHub Copilot untuk melengkapi kode dan menyarankan perubahan di editor Ares.",
      "Use GitHub Copilot to complete code and suggest edits in Ares.",
    ),
    simulate
      ? t(
          "Kode ini hanya untuk simulasi. Jangan masukkan ke GitHub.",
          "This is a sample code. Do not enter it on GitHub.",
        )
      : code
        ? t(
            "Masukkan kode hanya di github.com/login/device. Jangan bagikan kode ini.",
            "Enter this code only at github.com/login/device. Never share it.",
          )
        : t(
            "Anda sudah masuk ke Ares. Copilot memerlukan izin perangkat terpisah.",
            "You’re signed in to Ares. Copilot requires separate device authorization.",
          ),
    t(
      "Pilih jenis saran yang ingin Anda gunakan di editor.",
      "Choose which suggestions to use in the editor.",
    ),
    t(
      "Saat saran aktif, isi berkas aktif, termasuk perubahan yang belum disimpan, dikirim melalui Ares ke GitHub Copilot.",
      "When suggestions are on, Ares sends the active file, including unsaved edits, to GitHub Copilot.",
    ),
  ];
  async function signIn() {
    setBusy(true);
    fail(false);
    try {
      await login();
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page">
      <div className="cp-wrap">
        <div className="cp-brand">
          <AresMark />
          Ares Xcode
        </div>
        <section className="login-card cp-card">
          <div className="cp-head">
            <span>{simulate ? "SIMULASI" : "GITHUB COPILOT"}</span>
            <button disabled={busy} onClick={close} aria-label={t("Tutup", "Close")}>
              <X />
            </button>
          </div>
          <div className="cp-pair" aria-hidden>
            <div>
              <img src="/icons/github.svg" alt="" />
            </div>
            <i>
              {pending || retrying ? (
                <LoaderCircle className="sign-in-spinner" />
              ) : ready ? (
                <Check />
              ) : (
                <ArrowRight />
              )}
            </i>
            <div>
              <Bot />
            </div>
          </div>
          <div aria-live="polite">
            <h1>{titles[step]}</h1>
            <p>{description[step]}</p>
          </div>
          {failed && (
            <p role="alert">
              {t("GitHub tidak dapat dihubungi. Coba lagi.", "Could not reach GitHub. Try again.")}
            </p>
          )}
          {error && <p role="alert">{message}</p>}
          {step === 0 && (
            <>
              <button className="cp-main" disabled={busy} onClick={signIn}>
                <img src="/icons/github.svg" alt="" />
                {busy
                  ? t("Mengalihkan…", "Redirecting…")
                  : simulate
                    ? t("Simulasikan login GitHub", "Simulate GitHub sign-in")
                    : t("Buka GitHub", "Open GitHub")}
              </button>
              <button disabled={busy} className="cp-alt" onClick={close}>
                {t("Metode masuk lainnya", "Other sign-in methods")}
              </button>
            </>
          )}
          {step === 1 && (
            <>
              {code && <DeviceCode code={code} key={code} t={t} />}
              {code ? (
                simulate ? (
                  <button className="cp-main" onClick={simulate}>
                    {t("Simulasikan otorisasi", "Simulate authorization")}
                    <ArrowRight />
                  </button>
                ) : (
                  <a
                    className="cp-main"
                    href="https://github.com/login/device"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("Buka GitHub", "Open GitHub")}
                    <ExternalLink />
                  </a>
                )
              ) : (
                <button
                  className="cp-main"
                  disabled={!!client}
                  onClick={() => {
                    showInfo(false);
                    toggle();
                  }}
                >
                  {client
                    ? t("Menyiapkan kode…", "Getting code…")
                    : error
                      ? t("Coba lagi", "Try again")
                      : titles[1]}
                  <ArrowRight />
                </button>
              )}
              {code && !simulate && (
                <p className="cp-note" role="status">
                  {t("Menunggu otorisasi…", "Waiting for authorization…")}
                </p>
              )}
              <button className="cp-alt" onClick={close}>
                {client ? t("Batal", "Cancel") : t("Nanti saja", "Not now")}
              </button>
            </>
          )}
          {ready && (
            <>
              <div className="cp-info">
                <div>
                  <img src="/icons/github.svg" alt="" />
                  GitHub Copilot
                  <b role="status">
                    {retrying ? (
                      t("Menghubungkan ulang…", "Reconnecting…")
                    ) : (
                      <>
                        <Check />
                        {t("Terhubung", "Connected")}
                      </>
                    )}
                  </b>
                </div>
                {control.account && (
                  <div>
                    <span>Ares · {control.account}</span>
                  </div>
                )}
                {!info ? (
                  <div>
                    <ShieldCheck />
                    {t("Otorisasi perangkat berhasil", "Device authorized")}
                  </div>
                ) : (
                  <>
                    <SuggestionSwitches control={control} />
                    <Switch
                      label={t("Hubungkan ulang otomatis", "Auto reconnect")}
                      checked={reconnect}
                      change={setReconnect}
                    />
                  </>
                )}
              </div>
              {info && (
                <p className="cp-note">
                  {t(
                    "Koneksi tetap aktif saat berganti proyek di tab ini. Pengaturan saran berlaku untuk proyek ini atau proyek pertama yang Anda buka dari dasbor. Sambung ulang otomatis hanya untuk gangguan jaringan.",
                    "Stay connected across projects in this tab. Suggestions apply to this project or the first one opened from the dashboard. Auto reconnect only retries network interruptions.",
                  )}
                  {inline &&
                    t(" Tab untuk menerima, Esc untuk menolak.", " Tab to accept, Esc to dismiss.")}
                </p>
              )}
              <button className="cp-main" onClick={() => (info ? close() : showInfo(true))}>
                {!info
                  ? t("Lihat informasi", "View details")
                  : simulate
                    ? t("Ulangi simulasi", "Restart demo")
                    : t("Selesai", "Done")}
                <ArrowRight />
              </button>
              <button className="cp-alt" onClick={toggle}>
                {t("Putuskan Copilot", "Disconnect Copilot")}
              </button>
            </>
          )}
        </section>
        <ol className="cp-steps" aria-label={t("Tahap koneksi", "Connection progress")}>
          {stages.map((label, i) => (
            <li key={label} aria-current={step === i ? "step" : undefined} data-done={step > i}>
              <i aria-hidden="true">{step > i ? <Check /> : i + 1}</i>
              {label}
            </li>
          ))}
        </ol>
        {simulate && <small>Simulasi ini tidak mengakses akun GitHub Anda.</small>}
      </div>
    </main>
  );
}
