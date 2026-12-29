/** The names, stars and notes of the versions of a document (`history/marks/<kind>/<id>.json`), by their number. */
import type { DocumentKind } from "../../comun/revisions.ts";
import {
  markWith,
  MAX_VERSION_NAME,
  MAX_VERSION_NOTE,
  type VersionMark,
  type VersionMarkChange,
} from "../../comun/version-marks.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";

const MARKS = "history/marks/";
const WRITE_ATTEMPTS = 12;

export type VersionMarks = Record<string, VersionMark>;

const keyOf = (kind: DocumentKind, id: string) => `${MARKS}${kind}/${id}.json`;

async function snapshot(env: Bindings, kind: DocumentKind, id: string) {
  const stored = await env.VIDEOS.get(keyOf(kind, id));
  return { marks: stored ? await stored.json<VersionMarks>() : {}, etag: stored?.etag };
}

export const readMarks = async (env: Bindings, kind: DocumentKind, id: string): Promise<VersionMarks> =>
  (await snapshot(env, kind, id)).marks;

/** The change as it was sent. @throws a 400 that says what is wrong. */
export function checkedMark({ name, favorite, note }: Record<string, unknown>): VersionMarkChange {
  const change: VersionMarkChange = {};
  if (name !== undefined) {
    if (typeof name !== "string" || name.trim().length > MAX_VERSION_NAME)
      return fail(400, `El nombre va en hasta ${MAX_VERSION_NAME} caracteres.`);
    change.name = name;
  }
  if (note !== undefined) {
    if (typeof note !== "string" || note.trim().length > MAX_VERSION_NOTE)
      return fail(400, `Las notas van en hasta ${MAX_VERSION_NOTE} caracteres.`);
    change.note = note;
  }
  if (favorite !== undefined) {
    if (typeof favorite !== "boolean") return fail(400, "La estrella se pone o se saca.");
    change.favorite = favorite;
  }
  return Object.keys(change).length ? change : fail(400, "Falta el nombre, la estrella o las notas.");
}

/** Changes the mark of one version over the newest ones: a name and a star sent at once both stay. */
export async function changeMark(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  number: number,
  change: VersionMarkChange,
): Promise<VersionMark> {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const { marks, etag } = await snapshot(env, kind, id);
    const mark = markWith(marks[number], change);
    const written = await env.VIDEOS.put(keyOf(kind, id), JSON.stringify({ ...marks, [number]: mark }), {
      httpMetadata: { contentType: "application/json" },
      onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
    });
    if (written) return mark;
  }
  throw new Error(
    `changeMark: no se pudo guardar ${keyOf(kind, id)} V${number} después de ${WRITE_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}

export const deleteMarks = (env: Bindings, kind: DocumentKind, id: string) => env.VIDEOS.delete(keyOf(kind, id));
