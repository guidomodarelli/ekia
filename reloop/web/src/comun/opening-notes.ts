/**
 * What a person notices about an opening after listening to it: what the voice alone says and what the first image adds.
 * It belongs to those exact words, so another opening never inherits it, and it changes neither the script nor its
 * versions.
 */
export interface OpeningNote {
  /** The words of the opening, without marks. */
  opening: string;
  voice: string;
  image: string;
}

export type OpeningNoteChange = Pick<OpeningNote, "opening"> & Partial<Pick<OpeningNote, "voice" | "image">>;

export const MAX_OPENING_NOTE = 500;

/** The notes with a change over them. One without words is forgotten. */
export function notesWith(notes: readonly OpeningNote[], { opening, ...change }: OpeningNoteChange): OpeningNote[] {
  const before = notes.find((note) => note.opening === opening) ?? { opening, voice: "", image: "" };
  const next = {
    opening,
    voice: (change.voice ?? before.voice).trim(),
    image: (change.image ?? before.image).trim(),
  };
  const others = notes.filter((note) => note.opening !== opening);
  return next.voice || next.image ? [...others, next] : others;
}
