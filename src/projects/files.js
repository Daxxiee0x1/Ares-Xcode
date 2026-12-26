import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export const image = (path) => /\.(png|jpe?g|webp|gif|avif|ico)$/i.test(path);
export const valid = (path) =>
  path.length <= 180 &&
  path
    .split("/")
    .every(
      (p) =>
        !!p.trim() &&
        ![".", "..", "__proto__", "constructor", "prototype", ".env", ".git"].includes(p) &&
        !/[\\:<>"|?*\x00-\x1f]/.test(p),
    );
export const textFiles = (files) =>
  Object.keys(files).filter((p) => !p.endsWith("/.keep") && !image(p));
export const asset = (value) =>
  value === "/orbit.webp"
    ? new URL("/orbit.webp", location.href).href
    : /^data:image\/(png|jpeg|webp|gif|avif|x-icon);base64,[\w+/=]+$/.test(value)
      ? value
      : "";

export async function download(files, name) {
  const zip = Object.create(null);
  for (const [path, value] of Object.entries(files)) {
    if (!valid(path)) continue;
    if (image(path) && asset(value))
      zip[path] = new Uint8Array(await (await fetch(asset(value))).arrayBuffer());
    else zip[path] = strToU8(value);
  }
  const a = document.createElement("a");
  a.download = name + ".zip";
  a.href = URL.createObjectURL(new Blob([zipSync(zip)], { type: "application/zip" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function encodeText(value, encoding, eol) {
  const text = eol === "keep" ? value : value.replace(/\r\n?|\n/g, eol === "CRLF" ? "\r\n" : "\n");
  if (encoding === "utf16le") {
    const bytes = new Uint8Array(2 + text.length * 2);
    const view = new DataView(bytes.buffer);
    view.setUint16(0, 0xfeff, true);
    for (let i = 0; i < text.length; i++) view.setUint16(2 + i * 2, text.charCodeAt(i), true);
    return bytes;
  }
  return strToU8((encoding === "bom" ? "\ufeff" : "") + text);
}

export async function readFiles(input) {
  const files = Object.create(null);
  let total = 0,
    count = 0;
  function check(size) {
    total += size;
    if (total > 5_000_000 || ++count > 200) throw Error("Max. 5 MB / 200 files");
  }
  function add(path, bytes) {
    if (!valid(path) || path.includes("node_modules/")) return;
    if (image(path)) {
      const type = path
        .split(".")
        .pop()
        .toLowerCase()
        .replace("jpg", "jpeg")
        .replace("ico", "x-icon");
      files[path] = `data:image/${type};base64,` + btoa(strFromU8(bytes, true));
    } else if ((bytes[0] === 255 && bytes[1] === 254) || (bytes[0] === 254 && bytes[1] === 255)) {
      const value = new TextDecoder(bytes[0] === 255 ? "utf-16le" : "utf-16be", {
        fatal: true,
      }).decode(bytes);
      if (!value.includes("\0")) files[path] = value;
    } else if (!bytes.includes(0)) files[path] = strFromU8(bytes);
  }
  for (const file of input) {
    if (file.size > 5_000_000) throw Error("Max. 5 MB");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (file.name.endsWith(".zip")) {
      const entries = unzipSync(bytes, {
        filter: (e) => {
          check(e.originalSize);
          return valid(e.name);
        },
      });
      for (const [path, data] of Object.entries(entries)) add(path, data);
    } else {
      check(bytes.length);
      add(file.name, bytes);
    }
  }
  return files;
}

export function renderPage(files, entry, scripts, channel) {
  const doc = new DOMParser().parseFromString(files[entry] || "", "text/html");
  const resolve = (p, base = entry) => {
    try {
      return decodeURIComponent(new URL(p, `https://local.invalid/${base}`).pathname.slice(1));
    } catch {
      return "";
    }
  };
  doc.querySelectorAll("base, meta[http-equiv]").forEach((el) => el.remove());
  for (const el of doc.querySelectorAll("link[rel=stylesheet]")) {
    const path = resolve(el.getAttribute("href"));
    if (!Object.hasOwn(files, path)) continue;
    const style = doc.createElement("style");
    style.textContent = files[path].replace(/url\(['"]?([^'")]+)['"]?\)/g, (match, p) => {
      const url = asset(files[resolve(p, path)]);
      return url ? `url("${url}")` : match;
    });
    el.replaceWith(style);
  }
  for (const el of doc.querySelectorAll("script[src],img[src]")) {
    const path = resolve(el.getAttribute("src"));
    if (!Object.hasOwn(files, path)) continue;
    if (el.tagName === "IMG") el.src = asset(files[path]);
    else {
      el.removeAttribute("src");
      el.textContent = files[path];
    }
  }
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = `default-src 'none'; img-src data: ${location.origin}/orbit.webp; style-src 'unsafe-inline'; script-src ${scripts ? "'unsafe-inline'" : "'none'"}; base-uri 'none'; form-action 'none'`;
  const monitor = doc.createElement("script");
  monitor.textContent = `(() => {
    let remaining = 100;
    function report(level,args) {
      if (remaining-- <= 0) return;
      try {
        const text=args.slice(0,10).map(value=>String(value).slice(0,400)).join(' ').slice(0,1000);
        parent.postMessage({channel:${JSON.stringify(channel)},level,text},'*');
      } catch {}
    }
    for (const level of ['log','info','warn','error']) {
      const original=console[level].bind(console);
      console[level]=(...args)=>{report(level,args);original(...args)};
    }
    addEventListener('error',e=>report('error',[e.message]));
    addEventListener('unhandledrejection',e=>report('error',[e.reason]));
  })();`;
  if (scripts) doc.head.prepend(monitor);
  doc.head.prepend(policy);
  return "<!doctype html>" + doc.documentElement.outerHTML;
}
