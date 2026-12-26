import data from "./languageData.json" with { type: "json" };

// Curated from Linguist; ambiguous extensions use the common language first.
export const featured = ["JavaScript", "Python", "Swift", "Rust", "Ruby", "Vue"];
const popular = [
  ...featured,
  "HTML",
  "CSS",
  "TypeScript",
  "Java",
  "C",
  "C++",
  "C#",
  "Go",
  "PHP",
  "Kotlin",
  "Dart",
  "Lua",
  "R",
  "SQL",
  "React",
  "TSX",
  "Node.js",
  "Shell",
  "JSON",
  "Markdown",
  "YAML",
  "XML",
  "Text",
  "Objective-C",
  "Perl",
  "Scala",
  "Haskell",
  "Assembly",
  "F#",
  "Julia",
];
const files = new Map(
  Object.entries({
    HTML: "index.html",
    CSS: "style.css",
    Java: "Main.java",
    Vue: "App.vue",
    React: "App.jsx",
    TSX: "App.tsx",
    "Node.js": "index.cjs",
    PHP: "index.php",
    Markdown: "README.md",
    Dockerfile: "Dockerfile",
    Makefile: "Makefile",
    "C#": "Program.cs",
  }),
);
const byName = new Map(
  data.map(([name, extensions, icon, filename]) => {
    const exts = extensions ? extensions.split(" ") : [];
    const file = files.get(name) ?? filename ?? `main.${exts[0]}`;
    return [name, { name, file, exts, icon }];
  }),
);
export const languages = [...new Set([...popular, ...byName.keys()])].map((name) =>
  byName.get(name),
);
export const languageNamed = (name) => byName.get(name);
const byFile = new Map(),
  byExtension = new Map();
for (const item of languages) {
  if (!item.exts.length || !item.file.includes(".")) byFile.set(item.file.toLowerCase(), item);
  const [ext] = item.exts;
  if (ext && !byExtension.has(ext)) byExtension.set(ext, item);
}
for (const item of languages) {
  for (const ext of item.exts) if (!byExtension.has(ext)) byExtension.set(ext, item);
}
// Keep the language identifiable even after cloud copy (the project type is local).
for (const item of languages) {
  if (languageFor(item.file) !== item) {
    const slug = item.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    item.file = `${slug}.${item.exts[0]}`;
    byFile.set(item.file, item);
  }
}

export function languageFor(path, preferred) {
  const file = path?.split("/").pop()?.toLowerCase() || "";
  const project = byName.get(preferred);
  if (project?.file.toLowerCase() === file) return project;
  if (byFile.has(file)) return byFile.get(file);
  const parts = file.split(".");
  for (let i = 1; i < parts.length; i++) {
    const item = byExtension.get(parts.slice(i).join("."));
    if (item) return item;
  }
  return { name: parts.at(-1)?.toUpperCase() || "Text", file, exts: [] };
}

export function searchLanguages(query) {
  const term = query.trim().toLowerCase().replace(/^\./, "");
  if (!term) return languages;
  const exact = [];
  const matches = [];
  for (const item of languages) {
    const name = item.name.toLowerCase();
    if (name === term || item.exts.includes(term) || (term === "golang" && name === "go"))
      exact.push(item);
    else if (name.includes(term) || item.file.toLowerCase().includes(term)) matches.push(item);
  }
  return [...exact, ...matches];
}

export function canUsePiston(path, runtimes, content = "") {
  const name = path?.split("/").pop() ?? "";
  return (
    content.length <= 100000 &&
    /^[\w-]+\.[\da-z]+$/i.test(name) &&
    runtimes.includes(name.split(".").pop().toLowerCase())
  );
}

export function execution(path, runtimes, hasHtml = false) {
  const name = path?.split("/").pop() ?? "";
  if (/\.html?$/i.test(name) || (hasHtml && /\.(css|js|mjs)$/i.test(name))) return "web";
  if (/\.(js|mjs)$/i.test(name)) return "javascript";
  if (canUsePiston(path, runtimes)) return "piston";
  return "edit";
}

// Offline vocabulary, not a list of packages installed on the execution server.
const pythonModules = {
  os: "getcwd() listdir(path) mkdir(path) makedirs(path) remove(path) rename(src,dst) getenv(key) chdir(path) walk(top) stat(path) system(command) environ name path sep",
  "os.path":
    "join(path,paths) exists(path) basename(path) dirname(path) abspath(path) isfile(path) isdir(path) split(path) splitext(path) expanduser(path)",
  sys: "argv exit(code) executable path platform stdin stdout stderr version version_info",
  math: "pi e tau inf nan sqrt(x) pow(x,y) floor(x) ceil(x) sin(x) cos(x) tan(x) radians(x) degrees(x) log(x) log10(x) exp(x) factorial(n) gcd(a,b) isclose(a,b)",
  json: "load(fp) loads(s) dump(obj,fp) dumps(obj) JSONDecodeError",
  random:
    "randint(a,b) random() choice(seq) choices(population) shuffle(x) sample(population,k) uniform(a,b) seed(a)",
  datetime: "date datetime time timedelta timezone",
  "datetime.datetime":
    "now() today() strptime(date_string,format) fromisoformat(date_string) fromtimestamp(timestamp)",
  time: "sleep(seconds) time() monotonic() perf_counter() strftime(format)",
  pathlib: "Path PurePath PosixPath WindowsPath",
  re: "match(pattern,string) search(pattern,string) findall(pattern,string) sub(pattern,repl,string) split(pattern,string) compile(pattern) IGNORECASE",
  collections: "Counter defaultdict deque OrderedDict namedtuple",
  typing: "Any Callable Dict Iterable List Literal Optional Protocol Set Tuple Union",
  requests:
    "get(url) post(url) put(url) delete(url) patch(url) request(method,url) Session Response exceptions",
  numpy:
    "array(object) arange(stop) linspace(start,stop,num) zeros(shape) ones(shape) mean(a) sum(a) sqrt(x) reshape(a,shape) random ndarray pi",
  pandas:
    "DataFrame Series read_csv(filepath) read_json(path) read_excel(io) concat(objs) merge(left,right)",
};
const pythonBuiltins =
  "abs(x) all(iterable) any(iterable) bool(x) bytes(source) dict() enumerate(iterable) filter(function,iterable) float(x) input(prompt) int(x) isinstance(obj,type) len(obj) list(iterable) map(function,iterable) max(iterable) min(iterable) open(file,mode) print(value) range(stop) reversed(seq) round(number) set(iterable) sorted(iterable) str(object) sum(iterable) tuple(iterable) type(object) zip(iterables) Exception ValueError TypeError";
const pythonKeywords =
  "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case";
const moduleNames = new Set([
  ...Object.keys(pythonModules).filter((name) => !name.includes(".")),
  ..."abc argparse asyncio base64 bisect builtins calendar concurrent contextlib copy csv dataclasses decimal enum functools glob gzip hashlib heapq io itertools logging multiprocessing operator pickle pprint queue shutil socket sqlite3 statistics string subprocess tempfile threading traceback unittest urllib uuid warnings xml zipfile".split(
    " ",
  ),
]);

function pythonSymbols(lines) {
  const symbols = new Map(),
    aliases = new Map();
  for (const source of lines) {
    const line = source.trim();
    if (!line || line.startsWith("#") || line.length > 1000) continue;
    const imports = /^(?:from\s+([\w.]+)\s+)?import\s+(.+)/.exec(line);
    if (imports) {
      for (const part of imports[2].split(",")) {
        const match = /^([\w.]+)(?:\s+as\s+(\w+))?$/.exec(part.trim());
        if (!match) continue;
        const name = match[2] || match[1].split(".")[0];
        const target = imports[1] ? `${imports[1]}.${match[1]}` : match[2] ? match[1] : name;
        aliases.set(name, target);
        symbols.set(name, ["Module", target]);
      }
      continue;
    }
    const def = /^(?:async\s+)?(def|class)\s+(\w+)\s*(?:\(([^)]*)\))?/.exec(line);
    if (def) {
      const [, kind, name, params = ""] = def;
      symbols.set(name, kind === "class" ? ["Class", name] : ["Function", `${name}(${params})`]);
      for (const param of params.split(",")) {
        const arg = /^\s*\**([a-zA-Z_]\w*)/.exec(param)?.[1];
        if (arg) symbols.set(arg, ["Variable", `Parameter · ${name}`]);
      }
    }
    const variable = /^(?:for\s+(\w+)\s+in\b|([a-zA-Z_]\w*)\s*(?:=(?!=)|:))/.exec(line);
    if (variable) symbols.set(variable[1] || variable[2], ["Variable", "Python"]);
  }
  return { symbols, aliases };
}

export function pythonCompletions(monaco, editor, files) {
  const model = editor.getModel();
  const kinds = monaco.languages.CompletionItemKind;
  const registration = monaco.languages.registerCompletionItemProvider("python", {
    triggerCharacters: [" ", "."],
    provideCompletionItems(target, pos, context) {
      if (target !== model) return;
      const line = model.getLineContent(pos.lineNumber);
      if (line.length > 2000) return;
      const prefix = line.slice(0, pos.column - 1);
      const word = model.getWordUntilPosition(pos);
      const start = prefix.slice(0, word.startColumn - 1);
      const bare = /^\s*(?:from [\w.]+ )?(?:import|from)$/.test(prefix);
      const from = /^\s*from\s+([\w.]+)\s+import(?:\s+[\w ,]*)?$/.exec(prefix);
      const importing = /^\s*(?:import(?:\s+[\w ,]*)?|from(?:\s+\w*)?)$/.test(prefix);
      if (context.triggerCharacter === " " && !importing && !from) return;
      if (/#|["']/.test(prefix.replace(/"[^"]*"|'[^']*'/g, ""))) return;

      // Limit work per keystroke, even in very large or minified files.
      const lines = [];
      for (let i = 1; i <= Math.min(model.getLineCount(), 1200); i++)
        if (model.getLineLength(i) <= 1000) lines.push(model.getLineContent(i));
      const { symbols, aliases } = pythonSymbols(lines);
      const range = new monaco.Range(
        pos.lineNumber,
        bare ? pos.column : word.startColumn,
        pos.lineNumber,
        pos.column,
      );
      const items = new Map();
      function add(label, kind, detail, call = false) {
        const snippet = call && !line.slice(pos.column - 1).startsWith("(");
        const suffix = !snippet ? "" : detail.endsWith("()") ? "()" : "($0)";
        items.set(label, {
          label,
          detail,
          kind: kinds[kind],
          range,
          insertText: (bare ? " " : "") + label + suffix,
          insertTextRules: snippet
            ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
            : undefined,
        });
      }
      function vocabulary(words, module) {
        for (const entry of words.split(" ")) {
          const name = entry.split("(")[0];
          const callable = entry.includes("(");
          add(
            name,
            callable ? "Function" : /^[A-Z]/.test(name) ? "Class" : "Constant",
            module ? `${module}.${entry}` : entry,
            callable && !from,
          );
        }
      }
      const member = start.endsWith(".") && /([a-zA-Z_]\w*(?:\.\w+)*)\.$/.exec(start);
      if (importing) {
        for (const name of moduleNames) add(name, "Module", "Python");
        for (const path of files.keys()) {
          const match = /^(?:.*\/)?([a-zA-Z_]\w*)\.py$/.exec(path);
          if (match && match[1] !== "__init__" && path !== model.uri.path.slice(1))
            add(match[1], "Module", path);
        }
      } else if (from || member) {
        const [name, ...rest] = (from || member)[1].split(".");
        const module = [aliases.get(name) || name, ...rest].join(".");
        if (Object.hasOwn(pythonModules, module)) vocabulary(pythonModules[module], module);
        const relative = module.replaceAll(".", "/") + ".py";
        const folder = model.uri.path.slice(1, model.uri.path.lastIndexOf("/") + 1);
        const local = files.get(folder + relative) || files.get(relative);
        if (local && local.length <= 100000) {
          const top = local
            .toString()
            .split("\n")
            .filter((s) => /^\w/.test(s));
          for (const [key, [kind, detail]] of pythonSymbols(top).symbols)
            if (!detail.startsWith("Parameter · "))
              add(key, kind, detail, kind === "Function" && !from);
        }
      } else {
        for (const name of pythonKeywords.split(" ")) add(name, "Keyword", "Python");
        vocabulary(pythonBuiltins);
        for (const [name, [kind, detail]] of symbols) add(name, kind, detail, kind === "Function");
      }
      return {
        suggestions: [...items.values()],
        incomplete: !!word.word && ["import", "from"].some((s) => s.startsWith(word.word)),
      };
    },
  });
  return () => registration.dispose();
}

export default function LanguageLogo({ name, className = "" }) {
  const icon = languageNamed(name)?.icon;
  const letters =
    name
      .replace(/[^a-z0-9+#]/gi, "")
      .slice(0, 2)
      .toUpperCase() || "<>";
  const hue = Array.from(name).reduce((n, c) => (31 * n + c.charCodeAt(0)) % 360, 0);
  return (
    <svg
      className={`language-logo ${className}`}
      viewBox="0 0 32 32"
      aria-hidden="true"
      data-language={name}
    >
      {icon ? (
        <use href={`/icons/languages.svg#${icon}`} width="32" height="32" />
      ) : (
        <>
          <rect width="32" height="32" rx="8" fill={`hsl(${hue} 60% 31%)`} />
          <text
            x="16"
            y="22"
            fill="white"
            fontFamily="Inter, sans-serif"
            fontSize="15"
            fontWeight="750"
            textAnchor="middle"
          >
            {letters}
          </text>
        </>
      )}
    </svg>
  );
}
