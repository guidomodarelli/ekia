/**
 * The state of one document of the page (a series, a story) while the person corrects it, with Reloop and Claude saving
 * the same document.
 *
 * - What is on screen (`draft`) is the person's: a typed text stays as typed until the person leaves the field.
 * - Each change goes to a queue; every save starts from the `updatedAt` the one before left, so the saves of the page
 *   never cross each other and the server's check (409) only fires for a change that is not the page's.
 * - A save that is refused because the document changed (409) drops the changes still waiting and shows what Reloop
 *   has, never what the page assumed.
 * - A save that fails for another reason depends on `onFailure`: `"revert"` shows what is saved (a value Reloop does not
 *   take cannot stay on screen); `"keep"` leaves what the person wrote where it is (Reloop did not answer, or answered an
 *   error: the text must not be lost), says it is not saved, and sends it again on `retry()` or when the person leaves the
 *   field again.
 * - A newer version that arrives by itself (the list asked again) replaces what is on screen only when nothing of this
 *   document is being saved, no text of it is being typed and nothing waits to be saved; otherwise it waits.
 */
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { notify } from "../../ui/toaster.tsx";
import { ApiError } from "../api/api-client.ts";
import { reasonForPerson } from "../components/api-error-notice.tsx";

/** What a document of the page has: the id and the version the saves start from. */
export interface VersionedDocument {
  id: string;
  updatedAt: string;
}

/** The texts the editor says to the person, and the name its log lines go under. */
export interface EditorWords {
  /** The 409's notice. */
  conflict: string;
  /** What is said when a text that was being typed goes with the rest after a refusal. */
  discardedText: string;
  /** What is said when changes made after a refused one are not sent. */
  droppedChange: string;
  /** The log lines' prefix («series»). */
  logName: string;
}

/** What {@link useVersionedEditor} needs from the page. */
export interface VersionedEditorOptions<Doc extends VersionedDocument, Draft extends object> {
  /** The document as the page's list has it now. */
  document: Doc;
  /** What the person edits of it (the rest is Reloop's). */
  draftOf: (document: Doc) => Draft;
  /** Sends one save (`PATCH`); a refusal is thrown as the {@link ApiError} of the call. */
  send: (id: string, changes: Partial<Draft> & { baseUpdatedAt: string }) => Promise<Doc>;
  /** Asks Reloop for the document as it is now (after a 409). */
  fetchCurrent: (id: string) => Promise<Doc>;
  /** A document came from Reloop (a save, or the current one after a 409): the page's list takes it. */
  onDocument: (document: Doc) => void;
  /** The document's section: a refresh waits while a text box in it is being typed in. */
  sectionRef: RefObject<HTMLElement | null>;
  words: EditorWords;
  /** What happens to what is on screen when a save fails without being a 409 (see the file's comment). */
  onFailure: "revert" | "keep";
}

/** Whether two drafts say the same, not whether they are the same object. */
const sameContent = (first: object, second: object): boolean => JSON.stringify(first) === JSON.stringify(second);

/** Whether a text box of the section is being typed in (a refresh then waits). */
const isTypingIn = (section: HTMLElement | null): boolean => {
  const focused = document.activeElement;
  return (
    !!section &&
    (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) &&
    section.contains(focused)
  );
};

const CONFLICT_NOTICE_MS = 6000;

/**
 * The editor of one document.
 *
 * @param options the document and how to talk to Reloop.
 * @returns what is on screen, how to type and how to save a change.
 */
export function useVersionedEditor<Doc extends VersionedDocument, Draft extends object>({
  document: stored,
  draftOf,
  send,
  fetchCurrent,
  onDocument,
  sectionRef,
  words,
  onFailure,
}: VersionedEditorOptions<Doc, Draft>) {
  const [shown, setShown] = useState<Draft>(() => draftOf(stored));
  const [settledSaves, setSettledSaves] = useState(0);
  /** Whether what is on screen has a change that Reloop did not take (only with `onFailure: "keep"`). */
  const [unsaved, setUnsaved] = useState(false);
  /** Read right away by the handlers: what is on screen, what was last sent, and the save queue. */
  const state = useRef({
    draft: shown,
    committed: shown,
    saved: stored,
    base: stored.updatedAt,
    pending: 0,
    epoch: 0,
    queue: Promise.resolve(),
    /** Whether the notice of dropped changes was already shown for the last refusal. */
    droppedNoticed: false,
    unsaved: false,
    /** Whether the notice of a save that failed is still up (it stays until closed): it goes when the change is sent again. */
    failureNoticed: false,
    /** The last change sent for each field: a refusal only takes back what no later change replaced. */
    lastSent: {} as Partial<Record<keyof Draft, Partial<Draft>>>,
  });

  function markUnsaved(value: boolean): void {
    state.current.unsaved = value;
    setUnsaved(value);
  }

  /** Takes off the notice of the last failed save, once it no longer says what is happening. */
  function clearFailureNotice(): void {
    if (!state.current.failureNoticed) return;
    state.current.failureNoticed = false;
    notify.clear();
  }

  /** Nothing on screen waits to be saved any more when all of it is what was last sent and taken. */
  function settleIfAllSaved(): void {
    if (!state.current.unsaved || !sameContent(state.current.draft, state.current.committed)) return;
    clearFailureNotice();
    markUnsaved(false);
  }

  /** Puts what Reloop has on screen and as the point everything starts from. */
  function adopt(current: Doc): void {
    const draft = draftOf(current);
    Object.assign(state.current, { draft, committed: draft, saved: current, base: current.updatedAt });
    markUnsaved(false);
    setShown(draft);
  }

  // a newer version of the document that nobody here is saving or typing
  const adoptNewer = useEffectEvent(() => {
    const own = state.current;
    if (stored.updatedAt <= own.base || own.pending > 0 || own.unsaved || isTypingIn(sectionRef.current)) return;
    adopt(stored);
  });
  useEffect(() => adoptNewer(), [stored.updatedAt, settledSaves]);

  /** Puts a text on screen without saving it (the person is typing). */
  function type(changes: Partial<Draft>): void {
    state.current.draft = { ...state.current.draft, ...changes };
    setShown(state.current.draft);
  }

  /**
   * Shows the change and sends it, after the saves already waiting.
   *
   * @param changes the fields that changed.
   */
  function change(changes: Partial<Draft>): void {
    const own = state.current;
    clearFailureNotice();
    own.draft = { ...own.draft, ...changes };
    own.committed = { ...own.committed, ...changes };
    for (const field of Object.keys(changes) as (keyof Draft)[]) own.lastSent[field] = changes;
    setShown(own.draft);
    own.pending++;
    const epoch = own.epoch;
    own.queue = own.queue.then(async () => {
      // after a refusal, what was waiting (and what was done while Reloop's version was fetched) is not sent over what
      // Reloop has
      if (epoch !== own.epoch && !own.droppedNoticed) {
        own.droppedNoticed = true;
        notify.info(words.droppedChange, CONFLICT_NOTICE_MS);
      }
      if (epoch === own.epoch) {
        try {
          const saved = await send(stored.id, { ...changes, baseUpdatedAt: own.base });
          own.base = saved.updatedAt;
          own.saved = saved;
          onDocument(saved);
          if (own.pending === 1) settleIfAllSaved();
        } catch (saveError) {
          if (epoch === own.epoch) await handleRefusal(saveError, changes);
        }
      }
      own.pending--;
      setSettledSaves((count) => count + 1);
    });
  }

  /** What follows a refused save. */
  async function handleRefusal(saveError: unknown, changes: Partial<Draft>): Promise<void> {
    const own = state.current;
    const isConflict = saveError instanceof ApiError && saveError.status === 409;
    if (isConflict || onFailure === "revert") {
      own.epoch++;
      own.droppedNoticed = false;
      await showWhatReloopHas(saveError);
      return;
    }
    // Reloop did not answer or refused the value: what the person wrote stays, and so does the way to send it again
    console.error(`${words.logName}:save no se pudo guardar ${stored.id}`, saveError);
    notify.error(`No se pudo guardar: ${reasonForPerson(saveError)}. Lo que escribiste sigue acá sin guardar.`);
    own.failureNoticed = true;
    const savedDraft = draftOf(own.saved);
    for (const field of Object.keys(changes) as (keyof Draft)[])
      if (own.lastSent[field] === changes) own.committed[field] = savedDraft[field];
    markUnsaved(true);
  }

  /**
   * After a refused save: Reloop's own words, and the document as Reloop has it. On screen is always what is saved, never
   * what the person did meanwhile, and `epoch` moves again at the end: a change made while the current version was being
   * fetched is dropped, not sent over it with the new base.
   */
  async function showWhatReloopHas(saveError: unknown): Promise<void> {
    if (saveError instanceof ApiError && saveError.status === 409) {
      notify.info(words.conflict, CONFLICT_NOTICE_MS);
      try {
        const current = await fetchCurrent(stored.id);
        // a text that was being typed goes with the rest: the person is told
        if (isTypingIn(sectionRef.current) && !sameContent(state.current.draft, state.current.committed))
          notify.info(words.discardedText, CONFLICT_NOTICE_MS);
        adopt(current);
        onDocument(current);
      } catch (fetchError) {
        console.error(`${words.logName}:showWhatReloopHas no se pudo traer ${stored.id} después del 409`, fetchError);
        notify.error(`No se pudo traer la versión de ahora: ${reasonForPerson(fetchError)}`);
        adopt(state.current.saved);
      }
      state.current.epoch++;
      return;
    }
    console.error(`${words.logName}:save no se pudo guardar ${stored.id}`, saveError);
    notify.error(`No se pudo guardar: ${reasonForPerson(saveError)}`);
    adopt(state.current.saved);
  }

  return {
    /** What is on screen. */
    shown,
    /** Whether something on screen was not taken by Reloop (only with `onFailure: "keep"`): see `retry`. */
    unsaved,
    /**
     * Waits for every save of this document that is going or waiting, and says whether all of them went through (a
     * refused one already told the person why).
     */
    settled: async (): Promise<boolean> => {
      const epochBefore = state.current.epoch;
      let queue: Promise<void>;
      do {
        queue = state.current.queue;
        await queue;
      } while (queue !== state.current.queue);
      return state.current.epoch === epochBefore && !state.current.unsaved;
    },
    /**
     * Whether leaving now would lose something: a save is going or waiting, Reloop did not take one, or a text on screen
     * was not sent yet. A page asks it before it closes the document.
     */
    hasUnsavedWork: (): boolean => {
      const own = state.current;
      return own.pending > 0 || own.unsaved || !sameContent(own.draft, own.committed);
    },
    /** What is on screen right now (not as of the render a handler was made in): for a handler that runs later. */
    draft: () => state.current.draft,
    /** The last text of each field that was sent (a field left as it is does not save again). */
    committed: () => state.current.committed,
    type,
    change,
    /** Sends again everything on screen that differs from what is saved (after Reloop did not take it). */
    retry: (): void => {
      const own = state.current;
      const savedDraft = draftOf(own.saved);
      const differing: Partial<Draft> = {};
      for (const field of Object.keys(own.draft) as (keyof Draft)[])
        if (!sameContent({ value: own.draft[field] }, { value: savedDraft[field] }))
          differing[field] = own.draft[field];
      if (Object.keys(differing).length) change(differing);
      else markUnsaved(false);
    },
    /**
     * Tells the editor a text box lost the focus: a version that waited can come now, and a text that went back to what
     * is saved leaves nothing pending.
     */
    leftField: (): void => {
      if (state.current.pending === 0) settleIfAllSaved();
      setSettledSaves((count) => count + 1);
    },
  };
}
