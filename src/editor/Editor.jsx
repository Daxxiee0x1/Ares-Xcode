import { useEffect, useRef, useState } from "react";
import * as monaco from "monaco-editor";
import Worker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import Html from "monaco-editor/esm/vs/language/html/html.worker?worker";
import Css from "monaco-editor/esm/vs/language/css/css.worker?worker";
import Json from "monaco-editor/esm/vs/language/json/json.worker?worker";
import Ts from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";
import { MonacoBinding } from "y-monaco";
import { UndoManager } from "yjs";
import { editorTheme } from "../ui/themes";
import { inlineSuggestions } from "../ai/agent";
import { bindKeywords, snippetProvider } from "./extensions";
import { pythonCompletions } from "./Languages";
import {
  cursorOffset,
  observeFields,
  selectionPresence,
  shareCursor,
} from "../collaboration/cursorPresence";
import { MousePointer2 } from "lucide-react";
import { EditorSkeleton } from "../ui/ProjectLoading";

self.MonacoEnvironment = {
  getWorker(_, label) {
    const W =
      { css: Css, scss: Css, less: Css, html: Html, json: Json, typescript: Ts, javascript: Ts }[
        label
      ] || Worker;
    return new W();
  },
};
export default function Editor({
  path,
  text,
  awareness,
  editor,
  prefs,
  position,
  jump,
  provider,
  onInline,
  secondary,
  history,
  onFocus,
  ending,
  readOnly = false,
}) {
  const host = useRef(null);
  const [instance, setInstance] = useState(null);
  useEffect(() => {
    const instance = monaco.editor.create(host.current, {
      readOnly,
      domReadOnly: readOnly,
      model: null,
      automaticLayout: true,
      minimap: { enabled: false },
      fontFamily: "JetBrains Mono, monospace",
      lineNumbersMinChars: 3,
      lineDecorationsWidth: 16,
      tabSize: 2,
      scrollBeyondLastLine: false,
      stickyScroll: { enabled: false },
      padding: { top: 11 },
      renderLineHighlight: "all",
      renderLineHighlightOnlyWhenFocus: false,
      overviewRulerLanes: 0,
      hideCursorInOverviewRuler: true,
      scrollbar: { verticalScrollbarSize: 7, horizontalScrollbarSize: 7 },
      bracketPairColorization: { enabled: false },
      smoothScrolling: true,
      fixedOverflowWidgets: true,
    });
    editor.current = instance;
    instance.onDidChangeCursorPosition((e) => position(e.position));
    instance.onDidFocusEditorText(() => onFocus?.(instance));
    document.fonts.ready.then(() => monaco.editor.remeasureFonts());
    return () => {
      editor.current = null;
      instance.dispose();
    };
  }, []);
  useEffect(() => {
    const enabled = !!(provider?.inline && provider.model && !readOnly && ending !== "mixed");
    editor.current.updateOptions({
      inlineSuggest: { enabled, syntaxHighlightingEnabled: false },
      // A preselected list item would suppress unrelated ghost text.
      suggest: { selectionMode: enabled ? "never" : "always" },
    });
    if (enabled) return inlineSuggestions(monaco, editor.current, provider, onInline);
  }, [provider, readOnly, ending, onInline]);
  useEffect(
    () => (secondary ? undefined : snippetProvider(monaco, prefs.extensions || [])),
    [prefs.extensions, secondary],
  );
  useEffect(() => {
    if (prefs.theme)
      monaco.editor.defineTheme("ares", {
        base: prefs.theme.base,
        inherit: true,
        rules: [],
        colors: prefs.theme.colors,
      });
    else monaco.editor.defineTheme("ares", editorTheme(prefs));
    monaco.editor.setTheme("ares");
  }, [prefs.theme, prefs.palette, prefs.light, prefs.night, prefs.editorColor]);
  useEffect(() => {
    editor.current.updateOptions({
      stickyScroll: { enabled: !!prefs.sticky },
      fontSize: prefs.size,
      lineHeight: prefs.size + 9,
      wordWrap: prefs.wrap ? "on" : "off",
      minimap: { enabled: prefs.minimap },
      rulers: [80, 100, 120].includes(prefs.ruler) ? [prefs.ruler] : [],
      renderWhitespace: prefs.whitespace ? "all" : "selection",
      smoothScrolling:
        !prefs.reduceMotion && !matchMedia("(prefers-reduced-motion: reduce)").matches,
    });
  }, [
    prefs.size,
    prefs.wrap,
    prefs.minimap,
    prefs.sticky,
    prefs.ruler,
    prefs.whitespace,
    prefs.reduceMotion,
  ]);
  useEffect(() => {
    if (!history) return;
    // Only this pane's local binding and explicit conversions are undoable.
    const manager = new UndoManager(text, { trackedOrigins: new Set([history]) });
    history.current = manager;
    return () => {
      history.current = null;
      manager.clear();
      manager.destroy();
    };
  }, [text, history]);
  useEffect(() => {
    const instance = editor.current;
    const model = monaco.editor.createModel(
      text.toString(),
      /\.(vue|svelte|astro)$/i.test(path) ? "html" : undefined,
      monaco.Uri.from({ scheme: secondary ? "ares-split" : "file", path: "/" + path }),
    );
    instance.setModel(model);
    position(instance.getPosition());
    const frame = requestAnimationFrame(() => {
      instance.render(true);
      setInstance(instance);
    });
    return () => {
      cancelAnimationFrame(frame);
      instance.setModel(null);
      model.dispose();
    };
  }, [path, text]);
  useEffect(() => {
    const instance = editor.current;
    if (instance.getModel().getLanguageId() === "python" && !readOnly && ending !== "mixed")
      return pythonCompletions(monaco, instance, text.doc.getMap("files"));
  }, [path, text, readOnly, ending]);
  useEffect(
    () => bindKeywords(monaco, editor.current.getModel(), path, prefs.extensions || [], secondary),
    [path, text, prefs.extensions, secondary],
  );
  useEffect(() => {
    const instance = editor.current;
    const model = instance.getModel();
    const locked = readOnly || ending === "mixed";
    instance.updateOptions({ readOnly: locked, domReadOnly: locked });
    // Rebind after an EOL conversion without disposing the language worker's
    // model. Monaco normalizes inserted newlines to its previous EOL.
    const binding = new MonacoBinding(
      text,
      model,
      new Set([instance]),
      awareness && selectionPresence(awareness, instance),
    );
    const manager = history?.current;
    manager?.addTrackedOrigin(binding);
    return () => {
      manager?.removeTrackedOrigin(binding);
      if (!model.isDisposed()) binding.destroy();
    };
  }, [path, text, awareness, ending, readOnly, history]);
  useEffect(() => {
    if (awareness)
      return shareCursor(editor.current, awareness, text, path, monaco.editor.MouseTargetType);
  }, [path, text, awareness]);
  useEffect(() => {
    if (jump?.path === path) {
      editor.current.setPosition(jump);
      editor.current.revealLineInCenter(jump.lineNumber);
      editor.current.focus();
    }
  }, [jump]);
  return (
    <div className={"code-area grow min-h-0" + (prefs.hideCursors ? " hide-cursors" : "")}>
      <div className="absolute inset-0" ref={host} />
      {!instance && (
        <EditorSkeleton label={prefs.lang === "id" ? "Memuat editor…" : "Loading editor…"} />
      )}
      {instance && awareness && !prefs.hideCursors && (
        <LiveCursors key={path} editor={instance} {...{ awareness, path, text }} />
      )}
    </div>
  );
}

function LiveCursors({ editor, awareness, path, text }) {
  const [cursors, setCursors] = useState([]);
  useEffect(() => {
    let frame;
    function paint() {
      frame = null;
      const model = editor.getModel();
      if (!model) return;
      const { contentLeft, contentWidth, height } = editor.getLayoutInfo();
      const visible = editor.getVisibleRanges();
      const items = [];
      // Awareness owns peer lifetime, including heartbeats and disconnect expiry.
      for (const [id, peer] of awareness.getStates()) {
        if (id === awareness.clientID) continue;
        const cursor = peer.liveCursor;
        const offset = cursorOffset(cursor, text, path);
        if (offset === null) continue;
        const position = model.getPositionAt(offset);
        if (!visible.some((range) => range.containsPosition(position))) continue;
        const cell = editor.getScrolledVisiblePosition(position);
        if (!cell) continue;
        const x = cell.left + cursor.x * cell.height;
        const y = cell.top + cursor.y * cell.height;
        if (x < contentLeft || x >= contentLeft + contentWidth || y < 0 || y >= height) continue;
        const above = cursor.kind === "caret" ? y > 26 : y > height - 42;
        const left = x > contentLeft + contentWidth / 2;
        items.push({
          id,
          name:
            typeof peer.name === "string" && peer.name.trim() ? peer.name.slice(0, 60) : "Editor",
          hue: Number.isInteger(peer.hue) ? peer.hue % 360 : id % 360,
          kind: cursor.kind,
          x,
          y,
          left,
          above,
          room: Math.max(0, (left ? x - contentLeft : contentLeft + contentWidth - x) - 16),
          gap: cursor.kind === "caret" ? cell.height + 1 : 15,
        });
      }
      setCursors(items);
    }
    function schedule() {
      if (frame == null) frame = requestAnimationFrame(paint);
    }
    const unwatch = observeFields(awareness, ["liveCursor", "name", "hue"], (ids) => {
      if (ids.some((id) => id !== awareness.clientID)) schedule();
    });
    const listeners = [
      editor.onDidScrollChange(schedule),
      editor.onDidLayoutChange(schedule),
      editor.onDidChangeHiddenAreas(schedule),
      editor.onDidContentSizeChange(schedule),
      editor.onDidChangeModelContent(schedule),
      editor.onDidChangeConfiguration(schedule),
    ];
    return () => {
      unwatch();
      for (const listener of listeners) listener.dispose();
      cancelAnimationFrame(frame);
    };
  }, [editor, awareness, path, text]);
  return (
    <div aria-hidden="true" className="live-cursors">
      {cursors.map(({ id, name, hue, kind, x, y, left, above, room, gap }) => (
        <div
          key={id}
          className="live-cursor"
          data-kind={kind}
          style={{ transform: `translate3d(${x}px, ${y}px, 0)`, "--peer-hue": hue }}
        >
          {kind === "pointer" && <MousePointer2 fill="currentColor" />}
          {kind === "touch" && <i />}
          <b
            dir="auto"
            style={{
              maxWidth: room,
              [left ? "right" : "left"]: kind === "caret" ? 0 : 11,
              [above ? "bottom" : "top"]: above ? 2 : gap,
            }}
          >
            {name}
          </b>
        </div>
      ))}
    </div>
  );
}
