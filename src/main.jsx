import { recover } from "./startup";

// Recovery stays available even if React, the router or a lazy dependency fails to load.
import("./App")
  .then(({ mount }) => mount())
  .catch((error) => {
    // Report only module diagnostics, never the URL, stored settings or project data.
    if (import.meta.env.DEV) {
      const mismatch = String(error?.message).includes("Incompatible React versions");
      console.error(
        "Ares startup:",
        mismatch ? "Incompatible React versions" : "Module load failed",
      );
    }
    recover("module");
  });

if (import.meta.env.PROD && import.meta.env.BASE_URL === "/" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .catch(() => console.warn("Ares offline shell unavailable"));
  });
}
