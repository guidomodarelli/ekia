/** Text drafts live only in the same tab and source. Never persist the media or any clipboard handoff. */
import { useState } from "react";
import { newId } from "./data.ts";

type Correction = { resource: string | undefined; location: string | undefined };

declare module "@tanstack/react-router" {
  interface HistoryState {
    productionDraft?: ReturnType<typeof newDraft>;
  }
}

/**
 * Keep separate edits at the same address without exposing text in the URL.
 * @param text - Initial words supplied by a shortcut, an experiment or a correction.
 * @param correction - Original source and range, kept separate from the editable text.
 * @returns A new history entry's draft, with its own key in this tab.
 */
export function newDraft(text: string, correction?: Correction) {
  return { id: newId(), text, correction };
}

function read(key: string) {
  try {
    return sessionStorage.getItem(key);
  } catch (error) {
    console.warn(
      "production.draft: no pude abrir el borrador de esta pestaña",
      error instanceof Error ? error.name : "read",
    );
    return null;
  }
}
function write(key: string, value: string | null) {
  try {
    if (value !== null) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
    return true;
  } catch (error) {
    console.warn(
      "production.draft: no pude guardar el borrador de esta pestaña",
      error instanceof Error ? error.name : "write",
    );
    return false;
  }
}

/** Keep unfinished text when visiting another screen without overwriting a freshly handed-off correction. */
export function useRequestDraft(source: string, initial: string, placeholder = "") {
  const key = "production.draft." + source;
  const [text, update] = useState(() => read(key) ?? (initial || placeholder));
  const [unsaved, markUnsaved] = useState(false);
  function setText(value: string) {
    update(value);
    markUnsaved(!write(key, value));
  }
  function clear() {
    // A late response can arrive after the person has left and begun another draft at this address.
    const pending = read(key);
    if (pending !== null && pending !== text) return;
    // An empty value prevents Back from restoring the original text of a request already submitted.
    write(key, initial ? "" : null);
  }
  return { text, setText, unsaved, clear };
}
