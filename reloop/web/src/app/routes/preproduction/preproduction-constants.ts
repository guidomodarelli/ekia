/** Guiones' fixed values: the browser keys the old page used (kept, so nothing the person chose is lost) and timings. */
import { MAX_HOOK_NUMBER } from "../../../server/storage/recording-limits.ts";

/** localStorage keys, the same as the old `preproduction.html`. */
export const PREPRODUCTION_STORAGE_KEYS = {
  /** The idea being written, so it survives a reload. */
  idea: "preproduction_idea",
  /** The idea of the Ideas page the composer's idea came from («Crear guion»): `{"id", "title"}`, or nothing. */
  ideaOrigin: "preproduction_idea_origin",
  /** The last length chosen, in seconds, or "0" for free duration. */
  seconds: "preproduction_seconds",
  /** What the next script is for (a value of `SCRIPT_INTENTS`), or nothing for «Que Claude proponga». */
  intent: "preproduction_intent",
  /** The format of the next script (a value of `SCRIPT_SHAPES`), or nothing for «Que Claude proponga». */
  shape: "preproduction_shape",
  /** When the last request was copied (ms): the new script opens by itself when Claude saves it. */
  requestedAt: "preproduction_requested_at",
  /** The last script the person had open: entering Guiones opens it. */
  lastScript: "preproduction_last_script",
  /** «Leer mientras grabo»: the voice on («no» when off), the sounds, the chosen voice and the steps already seen. */
  readingVoice: "reading_voice",
  readingSounds: "reading_sounds",
  readingVoiceName: "reading_voice_name",
  readingTutorial: "reading_tutorial_seen",
} as const;

/** The length bar: from 15 s to 90 s, 30 s until the person picks one; a tick every 15 s. */
export const MIN_SECONDS = 15;
export const MAX_SECONDS = 90;
export const DEFAULT_SECONDS = 30;
export const RULER_TICK_SECONDS = 15;
/** Explicitly opt out of a target duration in both the script and the composer. */
export const FREE_DURATION = 0;

/** A request needs at least this many words of idea. */
export const MIN_IDEA_WORDS = 4;
/** Up to 3 hooks in all: the chosen one and 2 extra. */
export const MAX_EXTRA_HOOKS = MAX_HOOK_NUMBER - 1;

/** An edit saves by itself after this pause in typing (or when the line loses focus). */
export const AUTOSAVE_DELAY_MS = 1200;
/** While a request is waiting for Claude, the list asks again this often (only with the tab visible). */
export const WAITING_POLL_MS = 5000;
/** With Reloop off, it tries to connect again this often. */
export const RECONNECT_MS = 4000;
/** Coming back to the tab, it asks again after this pause. */
export const VISIBLE_REFRESH_DELAY_MS = 400;
/** A script saved up to this long before the request still counts as the answer (clocks differ a little). */
export const REQUEST_CLOCK_SLACK_MS = 2000;
