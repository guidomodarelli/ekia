/** What the person noticed about the openings of a script (`history/openings/<id>.json`). */
import { MAX_OPENING_NOTE, notesWith, type OpeningNote, type OpeningNoteChange } from "../../comun/opening-notes.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";

const WRITE_ATTEMPTS = 12;
const MAX_OPENING = 2000;

const keyOf = (id: string) => `history/openings/${id}.json`;

async function snapshot(env: Bindings, id: string) {
  const stored = await env.VIDEOS.get(keyOf(id));
  return { notes: stored ? await stored.json<OpeningNote[]>() : [], etag: stored?.etag };
}

export const readOpeningNotes = async (env: Bindings, id: string): Promise<OpeningNote[]> =>
  (await snapshot(env, id)).notes;

/** The change as it was sent. @throws a 400 that says what is wrong. */
export function checkedOpeningNote({ opening, voice, image }: Record<string, unknown>): OpeningNoteChange {
  if (typeof opening !== "string" || !opening.trim() || opening.length > MAX_OPENING)
    return fail(400, "Falta la apertura que escuchaste.");
  const change: OpeningNoteChange = { opening };
  for (const [name, note] of Object.entries({ voice, image })) {
    if (note === undefined) continue;
    if (typeof note !== "string" || note.trim().length > MAX_OPENING_NOTE)
      return fail(400, `Cada nota va en hasta ${MAX_OPENING_NOTE} caracteres.`);
    change[name as "voice" | "image"] = note;
  }
  return "voice" in change || "image" in change ? change : fail(400, "Falta qué se entiende o qué suma la imagen.");
}

/** Changes the note of one opening over the newest ones: two sent at once both stay. */
export async function changeOpeningNote(env: Bindings, id: string, change: OpeningNoteChange): Promise<OpeningNote[]> {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const { notes, etag } = await snapshot(env, id);
    const next = notesWith(notes, change);
    const written = await env.VIDEOS.put(keyOf(id), JSON.stringify(next), {
      httpMetadata: { contentType: "application/json" },
      onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
    });
    if (written) return next;
  }
  throw new Error(
    `changeOpeningNote: no se pudo guardar ${keyOf(id)} después de ${WRITE_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}

export const deleteOpeningNotes = (env: Bindings, id: string) => env.VIDEOS.delete(keyOf(id));
