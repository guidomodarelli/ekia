/**
 * The dictation (dictation.ts) inside a React component: one per component, its state (`recording`, `hint`) re-renders
 * the component when it changes, and it stops (and stops listening to ⌃) when the component leaves.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
  toggle: Dictation["toggle"];
  stop: Dictation["stop"];
}

/**
 * Creates the component's dictation.
 *
 * @param options where it writes and what the page does around it (read on each use, so they can change on each render).
 * @param controlKey whether ⌃ Control also dictates (the computer's composer; not Lite).
 * @returns the state and the actions.
 */
export function useDictation(options: DictationOptions, controlKey = false): DictationState {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const [dictation] = useState(() =>
    createDictation({
      target: () => latest.current.target(),
      canStart: () => latest.current.canStart?.() ?? true,
      onStart: () => latest.current.onStart(),
      transcribe: (audio) => latest.current.transcribe(audio),
      notify: (text) => latest.current.notify(text),
    }),
  );
  const recording = useSyncExternalStore(dictation.subscribe, dictation.recording);
  const hint = useSyncExternalStore(dictation.subscribe, dictation.hint);
  useEffect(() => {
    const stopListening = controlKey ? listenToControlKey(dictation) : () => undefined;
    return () => {
      stopListening();
      dictation.stop();
    };
  }, [dictation, controlKey]);
  return { recording, hint, toggle: dictation.toggle, stop: dictation.stop };
}
