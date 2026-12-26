import { textFiles } from "../projects/files.js";

function replaceFiles({ files, query, replacement, regex, sensitive, filter }) {
  if (!query) return [];
  const pattern = new RegExp(
    regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    sensitive ? "g" : "gi",
  );
  const edits = [];
  let length = 0;
  for (const path of textFiles(files)) {
    if (filter && !path.includes(filter)) continue;
    const original = files[path];
    let count = 0;
    const text = original.replace(pattern, () => {
      count++;
      length += replacement.length;
      if (count > 50000 || length > 5_000_000) throw Error("Limit");
      return replacement;
    });
    if (original !== text) edits.push({ path, original, text, count });
  }
  return edits;
}

self.onmessage = ({ data }) => {
  try {
    self.postMessage(replaceFiles(data));
  } catch {
    self.postMessage(null);
  }
};
