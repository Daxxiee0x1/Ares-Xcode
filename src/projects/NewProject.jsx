import { useState } from "react";
import { ArrowRight, ChevronDown, FilePlus2, Search } from "lucide-react";
import LanguageLogo, { execution, languageFor, languageNamed, searchLanguages } from "../editor/Languages";
import { image, valid } from "./files";

export default function NewProject({ t, create, initial, runtimes }) {
  const [language, choose] = useState(languageNamed(initial));
  const [query, search] = useState("");
  const [filter, setFilter] = useState("all");
  const [limit, expand] = useState(48);
  const [name, setName] = useState("");
  const [file, setFile] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const mode = (file) => {
    const action = execution(file, runtimes);
    if (action === "edit") return t("Edit saja", "Edit only");
    return action === "piston" ? "Piston" : "Browser";
  };
  if (!language) {
    const results = searchLanguages(query).filter(
      (item) =>
        filter === "all" || (execution(item.file, runtimes) === "edit") === (filter === "edit"),
    );
    return (
      <div className="language-picker">
        <div className="language-search">
          <Search />
          <input
            autoFocus
            type="search"
            aria-label={t("Cari bahasa", "Search languages")}
            placeholder={t("Cari bahasa atau ekstensi…", "Search by language or extension…")}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              expand(48);
            }}
          />
        </div>
        <div className="language-filters">
          {Object.entries({
            all: t("Semua", "All"),
            run: t("Bisa dijalankan", "Runnable"),
            edit: t("Edit saja", "Edit only"),
          }).map(([key, title]) => (
            <button
              key={key}
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(key);
                expand(48);
              }}
            >
              {title}
            </button>
          ))}
          <small aria-live="polite">{results.length}</small>
        </div>
        <div className="language-results" key={query + filter}>
          {results.slice(0, limit).map((item) => (
            <button className="language-option" key={item.name} onClick={() => choose(item)}>
              <LanguageLogo name={item.name} />
              <span>
                <strong>{item.name}</strong>
                <small>
                  {item.exts.length ? "." + item.exts[0] : item.file} · {mode(item.file)}
                </small>
              </span>
            </button>
          ))}
          {!results.length && (
            <p>
              {t(
                "Bahasa tidak ditemukan. Gunakan nama berkas sendiri.",
                "No matches. Choose your own file name below.",
              )}
            </p>
          )}
          {results.length > limit && (
            <button className="btn" onClick={() => expand(limit + 48)}>
              {t("Muat lagi", "Load more")}
            </button>
          )}
        </div>
        <button className="custom-file" onClick={() => choose({ custom: true })}>
          <FilePlus2 />
          {t("Bahasa lain · tentukan nama berkas", "Other language · choose a file name")}
          <ArrowRight />
        </button>
      </div>
    );
  }
  const filename = language.custom ? file.trim() : language.file;
  const type = language.custom ? languageFor(filename).name : language.name;
  async function submit(event) {
    event.preventDefault();
    if (!name.trim()) return fail(t("Nama wajib diisi", "Enter a name"));
    if (!valid(filename) || image(filename) || filename.endsWith("/.keep"))
      return fail(t("Pilih nama berkas teks yang valid.", "Choose a valid text file name."));
    wait(true);
    try {
      await create(name.trim(), { [filename]: "" }, null, type);
    } catch (err) {
      fail(err.message);
      wait(false);
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      <button
        type="button"
        className="language-option current-language"
        onClick={() => {
          choose(null);
          fail("");
        }}
      >
        <LanguageLogo name={type} />
        <span>
          <strong>{language.custom ? t("Bahasa lain", "Other language") : type}</strong>
          <small>
            {filename || t("Nama berkas khusus", "Custom file name")} · {mode(filename)}
          </small>
        </span>
        <ChevronDown />
      </button>
      <label>
        {t("Nama proyek", "Project name")}
        <input
          autoFocus
          required
          name="projectName"
          maxLength={59}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="my-project"
        />
      </label>
      {language.custom && (
        <label>
          {t("Nama berkas", "File name")}
          <input
            required
            maxLength={180}
            value={file}
            onChange={(e) => setFile(e.target.value)}
            placeholder="main.ext"
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>
        {t("Buat proyek", "Create project")}
        <ArrowRight />
      </button>
    </form>
  );
}
