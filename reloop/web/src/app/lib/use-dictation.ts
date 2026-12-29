/**
 * The dictation (dictation.ts) inside a React component: one per component, its state (`recording`, `hint`) re-renders
 * the component when it changes, and it stops (and stops listening to ⌃) when the component leaves.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { notify } from "../../ui/toaster.tsx";
import {
  createDictation,
  listenToControlKey,
  type Dictation,
  type DictationHint,
  type DictationOptions,
} from "./dictation.ts";

/** What {@link useDictation} gives the component. */
export interface DictationState {
  recording: boolean;
  hint: DictationHint;
  /** The browser is asking for the microphone. */
  starting: boolean;
  wrote: Dictation["wrote"];
  cancel: Dictation["cancel"];
  toggle: Dictation["toggle"];
  stop: Dictation["stop"];
}

/**
 * Creates the component's dictation.
 *
 * @param options where it writes and what the page does around it (read on each use, so they can change on each render).
 * @param controlKey whether ⌃ Control also dictates (the computer's composer).
 * @returns the state and the actions.
 */
export function useDictation(options: Omit<DictationOptions, "notify">, controlKey = false): DictationState {
  const [dictation] = useState(() => createDictation({ ...options, notify: notify.dictation }));
  // After each render, the dictation uses that render's options (the text the composer has now).
  useEffect(() => {
    dictation.setOptions({ ...options, notify: notify.dictation });
  });
  const recording = useSyncExternalStore(dictation.subscribe, dictation.recording);
  const hint = useSyncExternalStore(dictation.subscribe, dictation.hint);
  const starting = useSyncExternalStore(dictation.subscribe, dictation.starting);
  useEffect(() => {
    const stopListening = controlKey ? listenToControlKey(dictation) : () => undefined;
    return () => {
      stopListening();
      dictation.stop();
    };
  }, [dictation, controlKey]);
  const { toggle, stop, cancel, wrote } = dictation;
  return { recording, hint, starting, toggle, stop, cancel, wrote };
}

/** What the notice above a dictated box says while the dictation listens (or ⌃ is held), transcribes and after it. */
export interface DictationNotices {
  listening: string;
  /** While ⌃ Control or the button is held (by default, the `listening` one). */
  holding?: string;
  transcribing: string;
  /** Once the text is in the box: what to do with it. */
  review: string;
}

/**
 * Keeps the notice above a dictated box following what the dictation really does (without a microphone it never
 * starts, so nothing is said): listening, transcribing and, when it ends, the review one if it left text to read (or none).
 *
 * @param hint the dictation's {@link DictationState.hint}.
 * @param notices the texts.
 * @param hasText whether there is text to read now.
 * @param onNotice shows the notice ("" hides it).
 */
export function useDictationNotice(
  hint: DictationHint,
  notices: DictationNotices,
  hasText: () => boolean,
  onNotice: (text: string) => void,
): void {
  const previousHint = useRef<DictationHint>(null);
  useEffect(() => {
    const previous = previousHint.current;
    previousHint.current = hint;
    if (hint === "holding") onNotice(notices.holding ?? notices.listening);
    else if (hint === "listening") onNotice(notices.listening);
    else if (hint === "transcribing") onNotice(notices.transcribing);
    else if (previous) onNotice(hasText() ? notices.review : "");
  }, [hint, notices, hasText, onNotice]);
}
