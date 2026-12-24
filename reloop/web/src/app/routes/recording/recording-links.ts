/**
 * The same Guiones addresses work from Hoy, a phone and an existing bookmark.
 * @module recording-links
 */
import { scriptHash } from "../preproduction/script-view.ts";

/** All links to the block reader name the guide, including those outside Guiones. */
export const RECORDING_GUIDE_LABEL = "Guía de grabación";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** The script whose page opened this recording: it is one step back in the history. */
    recordingFrom?: string;
  }
}

/**
 * Links directly to the last confirmed block of a script.
 * @param id - A saved script ID.
 * @param lite - Keep the phone within Lite.
 * @returns The desktop or Lite address, with the query before any hash.
 */
export function recordingHref(id: string, lite = false): string {
  return lite ? `/lite/g/${encodeURIComponent(id)}?record=1` : `/preproduction?record=1#${scriptHash(id)}`;
}

/** TanStack parses numeric search fields, while a raw URL provides strings. */
export function isRecordingSearch(search: Record<string, unknown>): boolean {
  return search.record === 1 || search.record === "1";
}
