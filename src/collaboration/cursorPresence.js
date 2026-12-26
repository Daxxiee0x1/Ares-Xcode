import * as Y from "yjs";

// Presence is shared by both panes. A cursor is tied to a Y.Text, not to screen pixels.
export function cursorAt(text, path, offset, kind, x = 0, y = 0) {
  return {
    path,
    kind,
    x,
    y,
    anchor: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, offset)),
  };
}

export function cursorOffset(cursor, text, path) {
  if (
    cursor?.path !== path ||
    !["pointer", "touch", "caret"].includes(cursor.kind) ||
    !Number.isFinite(cursor.x) ||
    !Number.isFinite(cursor.y) ||
    Math.abs(cursor.x) > 512 ||
    Math.abs(cursor.y) > 512 ||
    !cursor.anchor?.type
  )
    return null;
  try {
    const relative = Y.createRelativePositionFromJSON(cursor.anchor);
    const position = Y.createAbsolutePositionFromRelativePosition(relative, text.doc);
    return position?.type === text ? position.index : null;
  } catch {
    return null;
  }
}

// Pointer traffic should not cause editor decorations, the roster or the whole IDE to rerender.
export function observeFields(awareness, fields, notify) {
  const previous = new Map();
  function refresh({ added, updated, removed }) {
    const changed = [];
    for (const id of removed) if (previous.delete(id)) changed.push(id);
    for (const id of [...added, ...updated]) {
      const state = awareness.getStates().get(id);
      const key = JSON.stringify(fields.map((field) => state?.[field]));
      if (previous.get(id) !== key) {
        previous.set(id, key);
        changed.push(id);
      }
    }
    if (changed.length) notify(changed);
  }
  refresh({ added: [...awareness.getStates().keys()], updated: [], removed: [] });
  awareness.on("change", refresh);
  return () => awareness.off("change", refresh);
}

export function selectionPresence(awareness, editor) {
  let unsubscribe, selection;
  return {
    getStates: () => awareness.getStates(),
    setLocalStateField(field, value) {
      if (!editor.hasTextFocus()) return;
      selection = value;
      awareness.setLocalStateField(field, value);
    },
    on(_, render) {
      unsubscribe = observeFields(awareness, ["selection"], render);
    },
    off() {
      unsubscribe?.();
      if (selection && awareness.getLocalState()?.selection === selection)
        awareness.setLocalStateField("selection", null);
    },
  };
}

export function shareCursor(editor, awareness, text, path, targets) {
  const node = editor.getDomNode();
  let last,
    pending,
    sample,
    leaveTimer,
    next = 0;
  function clear() {
    clearTimeout(pending);
    clearTimeout(leaveTimer);
    sample = pending = leaveTimer = null;
    if (last && awareness.getLocalState()?.liveCursor === last)
      awareness.setLocalStateField("liveCursor", null);
    last = null;
  }
  function leaveSoon(delay = 150) {
    leaveTimer ??= setTimeout(clear, delay);
  }
  function queue(read) {
    sample = read;
    // Throttle rather than debounce: continuous motion must still send samples.
    pending ??= setTimeout(
      () => {
        pending = null;
        const cursor = sample();
        sample = null;
        if (!cursor) return leaveSoon();
        clearTimeout(leaveTimer);
        leaveTimer = null;
        next = performance.now() + 40;
        last = cursor;
        awareness.setLocalStateField("liveCursor", cursor);
        if (cursor.kind === "touch") leaveSoon(3000);
      },
      Math.max(0, next - performance.now()),
    );
  }
  function point(event) {
    if (!event.isPrimary) return;
    const { clientX, clientY, pointerType } = event;
    queue(() => {
      const target = editor.getTargetAtClientPoint(clientX, clientY);
      if (!target?.position || ![targets.CONTENT_TEXT, targets.CONTENT_EMPTY].includes(target.type))
        return null;
      const cell = editor.getScrolledVisiblePosition(target.position);
      if (!cell?.height) return null;
      const rect = node.getBoundingClientRect();
      const x = (clientX - rect.left - cell.left) / cell.height;
      const y = (clientY - rect.top - cell.top) / cell.height;
      return cursorAt(
        text,
        path,
        editor.getModel().getOffsetAt(target.position),
        pointerType === "touch" ? "touch" : "pointer",
        x,
        y,
      );
    });
  }
  function leave(event) {
    // Captured pointerleave also fires for every nested Monaco span.
    if (event.target !== node || event.pointerType === "touch") return;
    clearTimeout(pending);
    sample = pending = null;
    if (last?.kind !== "caret") leaveSoon();
  }
  const selection = editor.onDidChangeCursorPosition((event) => {
    if (event.source !== "keyboard" || !editor.hasTextFocus()) return;
    // y-monaco already draws the selection head. Don't replace the mouse while typing.
    if (sample || (last?.kind === "pointer" && awareness.getLocalState()?.liveCursor === last))
      return;
    queue(() => cursorAt(text, path, editor.getModel().getOffsetAt(editor.getPosition()), "caret"));
  });
  const events = {
    pointermove: point,
    pointerdown: point,
    pointerleave: leave,
    pointercancel: clear,
  };
  for (const [name, handler] of Object.entries(events))
    node.addEventListener(name, handler, { capture: true, passive: true });
  document.addEventListener("visibilitychange", clear);
  window.addEventListener("blur", clear);
  return () => {
    selection.dispose();
    clear();
    document.removeEventListener("visibilitychange", clear);
    window.removeEventListener("blur", clear);
    for (const [name, handler] of Object.entries(events))
      node.removeEventListener(name, handler, true);
  };
}
