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
import { changeJson, readJson } from "./stored-json.ts";

const MARKS = "history/marks/";

export type VersionMarks = Record<string, VersionMark>;

const keyOf = (kind: DocumentKind, id: string) => `${MARKS}${kind}/${id}.json`;

export const readMarks = (env: Bindings, kind: DocumentKind, id: string): Promise<VersionMarks> =>
  readJson(env, keyOf(kind, id), {});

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
  const marks = await changeJson<VersionMarks>(env, keyOf(kind, id), {}, (known) => ({
    ...known,
    [number]: markWith(known[number], change),
  }));
  return marks[number]!;
}

export const deleteMarks = (env: Bindings, kind: DocumentKind, id: string) => env.VIDEOS.delete(keyOf(kind, id));
