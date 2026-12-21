/** Text drafts live only in the same tab and source. Never persist the media or any clipboard handoff. */
import { useState } from "react";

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
function write(key: string, value: string) {
  try {
    if (value) sessionStorage.setItem(key, value);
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
  const [text, update] = useState(() => initial || read(key) || placeholder);
  const [unsaved, markUnsaved] = useState(false);
  function setText(value: string) {
    update(value);
    markUnsaved(!write(key, value));
  }
  return { text, setText, unsaved, clear: () => write(key, "") };
}
