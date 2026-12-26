import { parse } from "jsonc-parser";
import { unzipSync, strFromU8 } from "fflate";

const themeKeys = [
  "editor.background",
  "editor.foreground",
  "editor.lineHighlightBackground",
  "editorLineNumber.foreground",
  "editorLineNumber.activeForeground",
  "editorCursor.foreground",
  "editor.selectionBackground",
];
const color = (value) => typeof value === "string" && /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(value);

// Support only small, packaged PNGs with simple extension mappings, never fonts, SVG or URLs.
function icons(pkg, assets, read) {
  const path = pkg.contributes?.iconThemes?.[0]?.path?.replace(/^\.\//, "");
  const result = {};
  if (!path || !/^[\w./-]+\.json$/.test(path) || path.includes("..")) return result;
  const theme = read(path);
  let total = 0;
  for (const [ext, id] of Object.entries(theme.fileExtensions || {}).slice(0, 128)) {
    const file = theme.iconDefinitions?.[id]?.iconPath;
    if (
      !/^[a-z0-9_-]{1,20}$/.test(ext) ||
      typeof file !== "string" ||
      !/^[\w./-]+\.png$/.test(file) ||
      file.includes("..")
    )
      continue;
    const bytes =
      assets["extension/" + path.slice(0, path.lastIndexOf("/") + 1) + file.replace(/^\.\//, "")];
    if (
      !bytes ||
      bytes.length < 33 ||
      bytes.length > 32768 ||
      ![137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n)
    )
      continue;
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    if (
      header.getUint32(12) !== 0x49484452 ||
      ![16, 20].every((i) => header.getUint32(i) > 0 && header.getUint32(i) <= 128)
    )
      continue;
    if ((total += bytes.length) > 200000) break;
    result[ext] = "data:image/png;base64," + btoa(strFromU8(bytes, true));
  }
  return result;
}

// Extract only literal alternatives from top-level TextMate keyword rules.
// Never compile a pattern supplied by an extension.
function keywordRules(pkg, read) {
  const result = [];
  const { languages, grammars } = pkg.contributes || {};
  if (!Array.isArray(languages) || !Array.isArray(grammars)) return result;
  for (const grammar of grammars.slice(0, 8)) {
    if (typeof grammar?.language !== "string" || typeof grammar.path !== "string") continue;
    const language = languages.find((item) => item?.id === grammar.language);
    if (!Array.isArray(language?.extensions)) continue;
    const extensions = language.extensions
      .filter((ext) => typeof ext === "string" && /^\.[a-z0-9_-]{1,20}$/i.test(ext))
      .slice(0, 12);
    const path = grammar.path.replace(/^\.\//, "");
    if (!extensions.length || !/^[\w./-]+\.json$/.test(path) || path.includes("..")) continue;
    let patterns;
    try {
      patterns = read(path)?.patterns;
    } catch {
      continue;
    }
    if (!Array.isArray(patterns)) continue;
    const words = new Set();
    for (const rule of patterns.slice(0, 128)) {
      if (
        typeof rule?.name !== "string" ||
        !/^keyword(?:\.|$)/.test(rule.name) ||
        typeof rule.match !== "string" ||
        rule.match.length > 4096
      )
        continue;
      const literal = /^\\b(?:\((?:\?:)?([\w|]+)\)|(\w+))\\b$/.exec(rule.match);
      if (!literal) continue;
      const candidates = (literal[1] || literal[2]).split("|");
      if (!candidates.every((word) => /^[a-z_]\w{0,47}$/i.test(word))) continue;
      for (const word of candidates) if (words.size < 256) words.add(word);
    }
    if (words.size) result.push({ extensions, words: [...words] });
  }
  return result;
}

export function bindKeywords(monaco, model, path, packs, secondary) {
  if (model.getLanguageId() !== "plaintext") return;
  const rules = packs
    .filter((pack) => !pack.disabled && Array.isArray(pack.keywords))
    .flatMap((pack) => pack.keywords)
    .find(
      (rule) =>
        Array.isArray(rule?.extensions) &&
        rule.extensions.some(
          (ext) => typeof ext === "string" && path.toLowerCase().endsWith(ext.toLowerCase()),
        ),
    );
  if (!Array.isArray(rules?.words)) return;
  const words = new Set(rules.words);
  const id = secondary ? "ares-keywords-split" : "ares-keywords";
  if (!monaco.languages.getLanguages().some((lang) => lang.id === id))
    monaco.languages.register({ id });
  const state = { clone: () => state, equals: (other) => other === state };
  const provider = monaco.languages.setTokensProvider(id, {
    getInitialState: () => state,
    tokenize(line) {
      const tokens = [];
      for (const match of line.matchAll(/\w+/g)) {
        if (!words.has(match[0])) continue;
        tokens.push({ startIndex: match.index, scopes: "keyword" });
        tokens.push({ startIndex: match.index + match[0].length, scopes: "" });
      }
      if (tokens[0]?.startIndex !== 0) tokens.unshift({ startIndex: 0, scopes: "" });
      return { tokens, endState: state };
    },
  });
  monaco.editor.setModelLanguage(model, id);
  return () => {
    if (!model.isDisposed() && model.getLanguageId() === id)
      monaco.editor.setModelLanguage(model, "plaintext");
    provider.dispose();
  };
}

// Accept declarative data only; never unpack extension code onto disk or execute it.
export function parseExtension(bytes) {
  let size = 0;
  if (bytes.length > 8_000_000) throw Error("Max. 8 MB");
  const assets = unzipSync(bytes, {
    filter: (entry) => {
      if (
        !/\.(json|jsonc|code-snippets|png)$/.test(entry.name) ||
        !entry.name.startsWith("extension/")
      )
        return false;
      size += entry.originalSize;
      if (size > 8_000_000) throw Error("Max. 8 MB");
      return true;
    },
  });
  const read = (path) =>
    parse(strFromU8(assets["extension/" + path]).replace(/^\uFEFF/, ""), [], {
      allowTrailingComma: true,
    });
  const pkg = read("package.json");
  const entries = pkg.contributes?.themes;
  const name = String(pkg.displayName || pkg.name || "VSIX").slice(0, 64);
  const snippets = [];
  for (const file of pkg.contributes?.snippets || []) {
    for (const [label, item] of Object.entries(read(file.path.replace(/^\.\//, "")))) {
      const body = Array.isArray(item.body) ? item.body.join("\n") : item.body;
      if (typeof body !== "string" || body.length > 10000) continue;
      for (const prefix of [item.prefix].flat()) {
        if (typeof prefix === "string")
          snippets.push({ language: file.language || "*", label, prefix, body });
        if (snippets.length > 500 || JSON.stringify(snippets).length > 300000)
          throw Error("Too many snippets");
      }
    }
  }
  const result = {
    name,
    id: `${pkg.publisher || "local"}.${pkg.name || name}`,
    version: String(pkg.version || ""),
    description: typeof pkg.description === "string" ? pkg.description.slice(0, 300) : "",
    engine: typeof pkg.engines?.vscode === "string" ? pkg.engines.vscode.slice(0, 40) : "",
    inactiveCode: !!(pkg.main || pkg.browser || pkg.activationEvents?.length),
    grammars: Array.isArray(pkg.contributes?.grammars) ? pkg.contributes.grammars.length : 0,
    keywords: keywordRules(pkg, read),
    icons: Array.isArray(pkg.contributes?.iconThemes) ? pkg.contributes.iconThemes.length : 0,
    fileIcons: icons(pkg, assets, read),
    snippets,
  };
  if (!entries?.length) {
    if (snippets.length || result.keywords.length || Object.keys(result.fileIcons).length)
      return result;
    throw Error("Unsupported extension");
  }

  const entry = entries.find((x) => x.uiTheme === "vs-dark") || entries[0];
  const theme = read(entry.path.replace(/^\.\//, ""));
  const colors = Object.fromEntries(
    themeKeys.filter((k) => color(theme.colors?.[k])).map((k) => [k, theme.colors[k]]),
  );
  if (!colors["editor.background"]) throw Error("Missing background");
  return {
    ...result,
    theme: {
      name: String(entry.label || pkg.displayName || pkg.name).slice(0, 64),
      base: entry.uiTheme === "vs" ? "vs" : "vs-dark",
      colors,
    },
  };
}

export function parseTheme(bytes) {
  const { theme } = parseExtension(bytes);
  if (!theme) throw Error("No theme");
  return theme;
}
export function snippetProvider(monaco, packs) {
  const list = packs.filter((item) => !item.disabled).flatMap((item) => item.snippets);
  if (!list.length) return;
  const sub = monaco.languages.registerCompletionItemProvider("*", {
    provideCompletionItems(model, pos) {
      const word = model.getWordUntilPosition(pos);
      return {
        suggestions: list
          .filter((s) => s.language === "*" || s.language === model.getLanguageId())
          .map((s) => ({
            label: s.prefix,
            detail: s.label,
            kind: monaco.languages.CompletionItemKind.Snippet,
            insertText: s.body,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range: new monaco.Range(pos.lineNumber, word.startColumn, pos.lineNumber, pos.column),
          })),
      };
    },
  });
  return () => sub.dispose();
}
