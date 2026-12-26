import * as Y from "yjs";
import { valid } from "../projects/files.js";

export function appendDiscussion(doc, item) {
  const messages = doc.getArray("discussion"),
    resolved = doc.getMap("resolved");
  doc.transact(() => {
    if (messages.length >= 200) {
      for (const old of messages.toArray().slice(0, -199)) if (old?.id) resolved.delete(old.id);
      messages.delete(0, messages.length - 199);
    }
    messages.push([item]);
  });
}

// Receipts refer to message IDs, not client clocks or Y.Array offsets.
export function discussionActivity(chat, account, readIds) {
  const read = new Set(readIds);
  const unread = new Set(),
    replies = new Map(),
    mentions = new Set();
  if (account)
    for (const item of chat) {
      if (
        typeof item?.author !== "string" ||
        item.author === account ||
        typeof item.message !== "string" ||
        typeof item.name !== "string" ||
        typeof item.id !== "string" ||
        !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(item.id) ||
        read.has(item.id) ||
        unread.has(item.id)
      )
        continue;
      unread.add(item.id);
      if (item.mention?.id === account) mentions.add(item.id);
      if (typeof item.replyTo === "string")
        replies.set(item.replyTo, (replies.get(item.replyTo) || 0) + 1);
    }
  return { unread, replies, mentions };
}
export function lineAnchor(map, path, lineNumber) {
  const text = map.get(path);
  if (!(text instanceof Y.Text) || !Number.isInteger(lineNumber) || lineNumber < 1) return null;
  const source = text.toString();
  let start = 0;
  for (let n = 1; n < lineNumber; n++) {
    start = source.indexOf("\n", start) + 1;
    if (!start) return null;
  }
  return Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, start));
}

export function linkedLine(map, item) {
  const text = map.get(item.path);
  if (!(text instanceof Y.Text)) return null;
  if (!item.anchor) {
    // Older messages have only a line number. Do not let the editor clamp
    // an out-of-range target to a different line after a deletion.
    return lineAnchor(map, item.path, item.lineNumber) ? item.lineNumber : null;
  }
  try {
    const relative = Y.createRelativePositionFromJSON(item.anchor);
    if (!relative.type || relative.tname !== null) return null;
    const position = Y.createAbsolutePositionFromRelativePosition(relative, map.doc);
    if (position?.type !== text) return null;
    // A deleted character resolves to its neighbour. Do not silently relink a discussion.
    if (
      !Y.compareRelativePositions(
        relative,
        Y.createRelativePositionFromTypeIndex(text, position.index),
      )
    )
      return null;
    return text.toString().slice(0, position.index).split("\n").length;
  } catch {
    return null;
  }
}
export function write(map, files) {
  map.doc.transact(() => {
    for (const [path, text] of Object.entries(files)) {
      if (!valid(path)) continue;
      const existing = map.get(path);
      if (existing) {
        existing.delete(0, existing.length);
        existing.insert(0, text);
      } else map.set(path, new Y.Text(text));
    }
  });
}
export function snapshot(map) {
  return Object.fromEntries(
    [...map]
      .filter(([name, text]) => valid(name) && text instanceof Y.Text)
      .map(([name, text]) => [name, text.toString()]),
  );
}

// Reuse unchanged strings rather than rebuilding every Y.Text on each keystroke.
export function patchSnapshot(files, map, paths) {
  const next = { ...files };
  for (const path of paths) {
    const value = map.get(path);
    if (valid(path) && value instanceof Y.Text) next[path] = value.toString();
    else delete next[path];
  }
  return next;
}
