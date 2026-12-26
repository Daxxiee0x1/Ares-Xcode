import { useState } from "react";
import { Search, ChevronRight } from "lucide-react";
export default function Commands({ menus, t, close }) {
  const [query, filter] = useState(""),
    [index, setIndex] = useState(0);
  const items = Object.entries(menus)
    .flatMap(([group, actions]) => actions.map(([name, fn, key]) => ({ name, group, fn, key })))
    .filter(({ name, group }) =>
      (group + " " + name).toLowerCase().includes(query.trim().toLowerCase()),
    );
  function run(item) {
    if (item) {
      close();
      item.fn();
    }
  }
  return (
    <div className="command-list">
      <label className="flex items-center gap-2">
        <Search />
        <input
          autoFocus
          data-dialog-focus
          role="combobox"
          aria-autocomplete="list"
          aria-label={t("Cari perintah", "Find a command")}
          aria-controls="command-options"
          aria-expanded="true"
          aria-activedescendant={items[index] ? "command-" + index : undefined}
          value={query}
          placeholder={t("Cari perintah…", "Find a command…")}
          onChange={(e) => {
            filter(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") run(items[index]);
            if (items.length && ["ArrowUp", "ArrowDown"].includes(e.key)) {
              e.preventDefault();
              const next = (index + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
              setIndex(next);
              document.getElementById("command-" + next)?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
      </label>
      <div role="listbox" id="command-options" aria-label={t("Perintah", "Commands")}>
        {items.map((item, i) => (
          <button
            role="option"
            tabIndex={-1}
            aria-selected={i === index}
            key={item.group + item.name}
            className={"listbutton " + (i === index ? "focused" : "")}
            id={"command-" + i}
            onClick={() => run(item)}
          >
            <small>{item.group}</small>
            <ChevronRight />
            {item.name}
            <span className="grow" />
            <small>{item.key}</small>
          </button>
        ))}
      </div>
      {!items.length && <p role="status">{t("Tidak ada perintah", "No commands found")}</p>}
    </div>
  );
}
