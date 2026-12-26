const screen = document.getElementById("startup");
export const safeMode = new URLSearchParams(location.search).get("safe") === "1";
let settings = {};
try {
  settings = JSON.parse(localStorage.getItem("ares:settings")) || {};
} catch {
  // Browser storage may be disabled even before React starts.
}
const id = (typeof settings.lang === "string" ? settings.lang : navigator.language).startsWith(
  "id",
);
const still =
  safeMode || settings.reduceMotion || matchMedia("(prefers-reduced-motion: reduce)").matches;
screen.toggleAttribute("data-still", !!still);
const status = screen.querySelector("#startup-status");
const retry = screen.querySelector("#retry");
retry.href = location.pathname + location.search;
const root = document.getElementById("root");
root.inert = true;
if (!id) {
  status.textContent = "Opening workspace…";
  retry.textContent = "Retry";
  screen.querySelector("#safe").textContent = "Safe mode";
}
const timer = setTimeout(() => recover("slow"), 12000);
let hide;
export function recover(reason = "workspace") {
  clearTimeout(timer);
  clearTimeout(hide);
  screen.hidden = false;
  root.inert = true;
  screen.dataset.error = reason;
  status.textContent =
    reason === "slow"
      ? id
        ? "Masih memuat. Anda bisa menunggu atau mencoba lagi."
        : "Still loading. You can wait or retry."
      : reason === "module"
        ? id
          ? "Aplikasi belum termuat. Periksa koneksi lalu coba lagi."
          : "The app didn't load. Check your connection and retry."
        : id
          ? "Proyek belum bisa dibuka. Buka dasbor dalam mode aman tanpa mengubah data."
          : "Couldn’t open the project. Safe mode opens the dashboard without changing your data.";
}
export function ready() {
  clearTimeout(timer);
  if (screen.hidden) return;
  delete screen.dataset.error;
  clearTimeout(hide);
  hide = setTimeout(
    () => {
      screen.hidden = true;
      root.inert = false;
    },
    still ? 0 : Math.max(0, 840 - performance.now()),
  );
}
