import { useEffect, useState } from "react";
import {
  Ban,
  Check,
  FileCode2,
  ImagePlus,
  Images,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { get, set, del } from "idb-keyval";
import {
  editorTheme,
  selectedTheme,
  themes,
  themeStyle,
  atmospheres,
  liveEnabled,
  selectedWallpaper,
  wallpapers,
} from "./themes";
import Scenery from "./Scenery";
import { safeMode } from "../startup";

const key = "ares:editor-wallpaper";
export function useWallpaper(prefs) {
  const [reduced, setReduced] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const check = () => setReduced(media.matches);
    media.addEventListener("change", check);
    return () => media.removeEventListener("change", check);
  }, []);
  const [image, setImage] = useState(null);
  useEffect(() => {
    let alive = true;
    if (safeMode) return;
    get(key)
      .then((blob) => {
        if (alive && blob instanceof Blob) setImage(blob);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const [url, setURL] = useState("");
  useEffect(() => {
    if (!image) {
      setURL("");
      return;
    }
    const objectURL = URL.createObjectURL(image);
    setURL(objectURL);
    return () => URL.revokeObjectURL(objectURL);
  }, [image]);
  async function save(file) {
    if (file) await set(key, file);
    else await del(key);
    setImage(file);
  }
  const selected = selectedWallpaper(prefs.wallpaper, url);
  const opacity = prefs.opacity ?? (selected.id === "aurora" ? 36 : 16);
  const customVideo = image?.type.startsWith("video/") ?? false;
  const video = selected.id === "custom" && customVideo;
  return {
    ...selected,
    opacity,
    customUrl: url,
    save,
    video,
    customVideo,
    moving: !!selected.effect || video,
    blocked: reduced || prefs.reduceMotion,
    live: liveEnabled(prefs, reduced),
  };
}

export function Playback({ wallpaper, change, t, compact = false }) {
  if (!wallpaper.moving || wallpaper.blocked) return null;
  const label = wallpaper.live
    ? t("Jeda latar", "Pause wallpaper")
    : t("Putar latar", "Play wallpaper");
  return (
    <button
      className="scene-playback"
      aria-label={label}
      title={label}
      onClick={() => change({ liveWallpaper: !wallpaper.live })}
    >
      {wallpaper.live ? <Pause /> : <Play />}
      {!compact && <span>{wallpaper.live ? t("Jeda", "Pause") : t("Putar", "Play")}</span>}
    </button>
  );
}

function PresetGallery({ prefs, change, wallpaper, t }) {
  const palette = selectedTheme(prefs).name;
  return (
    <div className="atmospheres">
      {atmospheres.map(({ name, image, settings }, index) => {
        const active =
          !prefs.theme &&
          !prefs.editorColor &&
          palette === settings.palette &&
          wallpaper.id === settings.wallpaper &&
          wallpaper.opacity === settings.opacity &&
          (prefs.blur ?? 0) === settings.blur &&
          (prefs.fit || "cover") === settings.fit;
        return (
          <button
            key={name}
            data-scene={settings.wallpaper}
            aria-pressed={active}
            onClick={() => change(settings)}
          >
            {image && <img src={image} alt="" />}
            {index === 0 && (
              <span className="ares-pick">
                <Sparkles aria-hidden="true" />
                {t("Pilihan Ares", "Ares pick")}
              </span>
            )}
            {active && <Check aria-hidden="true" />}
            <strong>{name}</strong>
            <span>
              {settings.palette} · {image ? `${settings.opacity}%` : t("Polos", "Solid")}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function ThemeGallery({ prefs, change }) {
  const current = selectedTheme(prefs);
  return (
    <>
      <div className="theme-grid">
        {themes.map((theme) => (
          <button
            key={theme.name}
            aria-pressed={!prefs.theme && current.name === theme.name}
            onClick={() =>
              change({
                palette: theme.name,
                light: theme.light,
                night: false,
                theme: null,
                editorColor: null,
              })
            }
          >
            <span className="theme-swatch" style={themeStyle(theme)} aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
              <span />
            </span>
            <span className="theme-label">
              {theme.name}
              {!prefs.theme && current.name === theme.name && <Check />}
            </span>
          </button>
        ))}
      </div>
      {prefs.theme && <p>VSIX: {prefs.theme.name}</p>}
    </>
  );
}

async function validateUpload(file) {
  if (file.size > 8_000_000) throw Error();
  if (/^video\/(mp4|webm)$/.test(file.type)) {
    const el = document.createElement("video");
    const url = URL.createObjectURL(file);
    let timeout;
    try {
      await new Promise((resolve, reject) => {
        timeout = setTimeout(reject, 10000);
        el.muted = true;
        el.onloadeddata = resolve;
        el.onerror = reject;
        el.src = url;
      });
      if (
        !(
          el.duration > 0 &&
          el.duration <= 60 &&
          el.videoWidth &&
          el.videoHeight &&
          el.videoWidth * el.videoHeight <= 3840 * 2160
        )
      )
        throw Error();
    } finally {
      clearTimeout(timeout);
      el.removeAttribute("src");
      el.load();
      URL.revokeObjectURL(url);
    }
    return;
  }
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw Error();
  const bitmap = await createImageBitmap(file);
  const large = bitmap.width * bitmap.height > 25_000_000;
  bitmap.close();
  if (large) throw Error();
}

function WallpaperGallery({ t, wallpaper, change }) {
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  function pick(id) {
    fail("");
    change({ wallpaper: id });
  }
  async function upload(file) {
    if (file === undefined) return;
    fail("");
    setBusy(true);
    try {
      if (file) await validateUpload(file);
      await wallpaper.save(file);
      if (file) pick("custom");
      else if (wallpaper.id === "custom") pick("none");
    } catch {
      fail(
        t(
          "Gagal menyimpan latar. Maksimal 8 MB, gambar 25 MP atau video 4K hingga 60 detik.",
          "Could not save wallpaper. Max 8 MB, images up to 25 MP or video up to 4K and 60 seconds.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy} className="wallpaper-gallery">
      <div className="wallpaper-grid">
        {wallpapers.map(({ id, url, idLabel, enLabel }) => (
          <button
            key={id}
            data-scene={id}
            aria-pressed={wallpaper.id === id}
            onClick={() => pick(id)}
          >
            {url && <img src={url} alt="" />}
            <span>{t(idLabel, enLabel)}</span>
            {wallpaper.id === id && <Check aria-hidden="true" />}
          </button>
        ))}
      </div>
      <div className="wallpaper-tools">
        <button className="btn" aria-pressed={wallpaper.id === "none"} onClick={() => pick("none")}>
          <Ban />
          {t("Tanpa gambar", "No image")}
        </button>
        <label className="btn upload-wallpaper">
          <ImagePlus />
          {wallpaper.customUrl
            ? t("Ganti unggahan", "Replace upload")
            : t("Impor gambar / video", "Import image / video")}
          <input
            type="file"
            disabled={busy}
            accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
            onChange={(e) => {
              upload(e.target.files[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {wallpaper.customUrl && (
        <div className="custom-wallpaper">
          <button aria-pressed={wallpaper.id === "custom"} onClick={() => pick("custom")}>
            {wallpaper.customVideo ? (
              <video muted playsInline src={wallpaper.customUrl} preload="metadata" />
            ) : (
              <img src={wallpaper.customUrl} alt="" />
            )}
            {wallpaper.customVideo ? t("Video saya", "My video") : t("Gambar saya", "My image")}
            {wallpaper.id === "custom" && <Check className="purple" />}
          </button>
          <button
            className="icon"
            onClick={() => upload(null)}
            title={t("Hapus unggahan", "Delete upload")}
            aria-label={t("Hapus unggahan", "Delete upload")}
          >
            <Trash2 />
          </button>
        </div>
      )}
      <p>
        PNG, JPG, WebP · MP4, WebM (≤60 s) · 8 MB
        <br />
        {t(
          "Video tanpa suara. Hanya di browser ini.",
          "Videos are muted. Stored only in this browser.",
        )}
      </p>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}

function EditorSample({ prefs, wallpaper, t }) {
  const theme = editorTheme(prefs);
  const colors = { ...theme.colors, ...prefs.theme?.colors };
  const name =
    wallpaper.id === "custom"
      ? wallpaper.video
        ? t("Video saya", "My video")
        : t("Gambar saya", "My image")
      : wallpaper.id === "none"
        ? t("Tanpa gambar", "No image")
        : t(wallpaper.idLabel, wallpaper.enLabel);
  return (
    <div className="appearance-preview" aria-hidden="true">
      <div>
        <FileCode2 />
        appearance.js
      </div>
      <div
        className="wallpaper-sample"
        style={{
          color: colors["editor.foreground"],
          "--line-number": colors["editorLineNumber.foreground"],
          "--keyword": "#" + theme.rules.find((rule) => rule.token === "keyword").foreground,
          "--literal": "#" + theme.rules.find((rule) => rule.token === "string").foreground,
        }}
      >
        <Scenery wallpaper={wallpaper} />
        <code>
          <b>const</b> editor = {"{"}
        </code>
        <code>
          {" "}
          theme: <i>"{prefs.theme?.name || selectedTheme(prefs).name}"</i>,
        </code>
        <code>
          {" "}
          image: <i>"{name}"</i>
        </code>
        <code>{"}"};</code>
        <code>
          <b>export default</b> editor;
        </code>
      </div>
    </div>
  );
}

export default function Appearance({ prefs, change, wallpaper, t }) {
  const [gallery, show] = useState("presets");
  const bg =
    prefs.editorColor ||
    prefs.theme?.colors["editor.background"]?.slice(0, 7) ||
    selectedTheme(prefs).bg;
  const reset = t("Atur ulang latar", "Reset background");
  return (
    <div className="appearance">
      <div className="appearance-gallery">
        <div className="appearance-switch" role="group" aria-label="Ares Atmosphere">
          <button aria-pressed={gallery === "presets"} onClick={() => show("presets")}>
            <Sparkles />
            {t("Preset", "Presets")}
          </button>
          <button aria-pressed={gallery === "wallpapers"} onClick={() => show("wallpapers")}>
            <Images />
            {t("Latar", "Wallpaper")}
          </button>
          <button aria-pressed={gallery === "themes"} onClick={() => show("themes")}>
            <Palette />
            {t("Tema", "Themes")}
          </button>
        </div>
        <div className="gallery-contents" key={gallery}>
          {gallery === "presets" ? (
            <PresetGallery {...{ prefs, change, wallpaper, t }} />
          ) : gallery === "wallpapers" ? (
            <WallpaperGallery {...{ t, wallpaper, change }} />
          ) : (
            <ThemeGallery {...{ prefs, change }} />
          )}
        </div>
      </div>
      <div className="wallpaper-fields">
        <div className="appearance-heading">
          <h3>{t("Pratinjau", "Preview")}</h3>
          <Playback {...{ wallpaper, change, t }} />
          <button
            className="icon"
            title={reset}
            aria-label={reset}
            onClick={() =>
              change({
                editorColor: null,
                wallpaper: "aurora",
                opacity: null,
                blur: 0,
                fit: "cover",
              })
            }
          >
            <RotateCcw />
          </button>
        </div>
        <EditorSample {...{ prefs, wallpaper, t }} />
        <div className="color-field">
          <label>
            {t("Warna latar", "Base color")}
            <span>
              <input
                type="color"
                value={bg}
                onChange={(event) => change({ editorColor: event.target.value, theme: null })}
              />
              <code>{bg}</code>
            </span>
          </label>
          {prefs.editorColor && (
            <button type="button" className="purple" onClick={() => change({ editorColor: null })}>
              {t("Atur ulang", "Reset")}
            </button>
          )}
        </div>
        <fieldset disabled={!wallpaper.url} className="wallpaper-adjust">
          {[
            ["opacity", t("Opasitas", "Opacity"), 3, 50, wallpaper.opacity, "%"],
            ["blur", t("Buram", "Blur"), 0, 12, 0, "px"],
          ].map(([field, label, min, max, initial, unit]) => (
            <label key={field}>
              {label}
              <input
                type="range"
                min={min}
                max={max}
                value={prefs[field] ?? initial}
                onChange={(e) => change({ [field]: Number(e.target.value) })}
              />
              <output>
                {prefs[field] ?? initial}
                {unit}
              </output>
            </label>
          ))}
          <div className="fit-row">
            {t("Ukuran", "Sizing")}
            <div className="appearance-switch">
              {["cover", "contain"].map((fit) => (
                <button
                  key={fit}
                  aria-pressed={(prefs.fit || "cover") === fit}
                  onClick={() => change({ fit })}
                >
                  {fit === "cover" ? t("Isi", "Cover") : t("Muat", "Contain")}
                </button>
              ))}
            </div>
          </div>
        </fieldset>
        <label className="motion-preference">
          {t("Kurangi animasi", "Reduce motion")}
          <input
            type="checkbox"
            checked={!!prefs.reduceMotion}
            onChange={(e) => change({ reduceMotion: e.target.checked })}
          />
        </label>
        <small className="system-motion">
          {t("Animasi dikurangi oleh sistem.", "Motion reduced by your system.")}
        </small>
      </div>
    </div>
  );
}
