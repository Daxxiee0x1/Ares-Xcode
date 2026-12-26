import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss(), offlineShell()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    dedupe: ["react", "react-dom"],
  },
  server: { host: "127.0.0.1", port: 8443, strictPort: true },
  preview: { host: "127.0.0.1", port: 8443 },
});

function offlineShell(): Plugin {
  return {
    name: "ares-offline-shell",
    apply: (_, { command, mode }) => command === "build" && mode === "production",
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const files = [
          "index.html",
          ...Object.keys(bundle).filter((path) =>
            /^assets\/.+\.(js|css|woff2|ttf|svg|png|webp)$/.test(path),
          ),
        ];
        const staticFiles = [
          "preview.html",
          "manifest.webmanifest",
          "favicon.png",
          "orbit.webp",
          ...["icons", "wallpapers"].flatMap((dir) =>
            readdirSync("public/" + dir)
              .filter((file) => /\.(png|svg|webp)$/.test(file))
              .map((file) => dir + "/" + file),
          ),
        ];
        const worker = readFileSync("src/pwa/service-worker.js", "utf8");
        const html = bundle["index.html"];
        const hash = createHash("sha256")
          .update(worker)
          .update(JSON.stringify(files))
          .update(String(html?.type === "asset" ? html.source : ""));
        for (const path of staticFiles) hash.update(path).update(readFileSync("public/" + path));
        const version = hash.digest("hex").slice(0, 16);
        const assets = [...files, ...staticFiles].map((path) => "/" + path);
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source:
            `const version='ares-shell-${version}', assets=${JSON.stringify(assets)};\n` + worker,
        });
      },
    },
  };
}
