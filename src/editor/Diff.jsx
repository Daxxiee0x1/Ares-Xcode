import { useEffect, useRef } from "react";
import * as monaco from "monaco-editor";
import { image, asset } from "../projects/files";

export default function Diff({ path, before, after }) {
  const host = useRef(null);
  useEffect(() => {
    if (image(path)) return;
    const editor = monaco.editor.createDiffEditor(host.current, {
      automaticLayout: true,
      readOnly: true,
      originalEditable: false,
      renderSideBySide: innerWidth > 720,
      scrollBeyondLastLine: false,
      minimap: { enabled: false },
      fontSize: 13,
      wordWrap: "on",
    });
    const language = monaco.languages
      .getLanguages()
      .find((l) => l.extensions?.includes("." + path.split(".").pop()))?.id;
    const original = monaco.editor.createModel(before ?? "", language),
      modified = monaco.editor.createModel(after ?? "", language);
    editor.setModel({ original, modified });
    return () => {
      editor.dispose();
      original.dispose();
      modified.dispose();
    };
  }, [path, before, after]);
  if (image(path))
    return (
      <div className="flex gap-3">
        {[before, after].map((value, i) =>
          value ? (
            <img key={i} className="w-1/2 object-contain max-h-72" src={asset(value)} alt={path} />
          ) : (
            <div className="w-1/2" key={i} />
          ),
        )}
      </div>
    );
  return <div className="diff-view" ref={host} />;
}
