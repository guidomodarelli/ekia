/**
 * The scenes of a video (`scenes/<vid>.json`) and the pictures the kit drew of them (`scene-previews/<vid>/<key>.jpg`).
 *
 * The name of a picture is the digest of what it was drawn from (`basisOf`). Nobody has to remember to mark it as old:
 * a change gives its scene another name, and going back gives it the one that is already stored.
 */
import { canonical } from "../../comun/document-diff.ts";
import {
  appearancesOf,
  basisOf,
  changedParts,
  CHANNEL_NAMES,
  directionFieldName,
  linkOf,
  MESSAGE_STATES,
  placeholdersIn,
  representationsOf,
  representedAs,
  SHOWN_VIDEOS,
  type BoardView,
  type Direction,
  type FilmedScene,
  type MessageComponent,
  type PreviewBasis,
  type Scene,
  type SceneBoard,
  type SceneCase,
  type SceneImpact,
  type SceneTimes,
  type SceneView,
} from "../../comun/scenes.ts";
import type { RevisionContent } from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import { oneLine, withinLimit } from "./document-text.ts";
import { deleteHistory, trackChange, versionOf, type Signature } from "./revisions.ts";

const SCENES = "scenes/";
const PREVIEWS = "scene-previews/";
const SAVE_ATTEMPTS = 12;
const MAX_SCENES = 200;
const MAX_CASES = 50;
const MAX_VALUE_LENGTH = 200;
const MAX_TEXT_LENGTH = 500;
const DIGEST_LENGTH = 32;

export const MISSING_SCENES = "Este video no tiene escenas. Subilo con «reloop.py upload … --scenes <borrador>».";
const CHANGED_MEANWHILE = "Las escenas cambiaron mientras elegías. Mirá cómo quedaron y repetí el cambio.";
const MISSING_SCENE = "Esa escena ya no está. Mirá cómo quedaron las escenas.";

export const scenesKey = (vid: string) => `${SCENES}${vid}.json`;
export const previewKey = (vid: string, key: string) => `${PREVIEWS}${vid}/${key}.jpg`;

const isText = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const isSeconds = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

/**
 * A direction as it was sent. Whether each text fits and each phrase is said is checked by the kit, which has the voice.
 *
 * @throws a 400 that says what is wrong.
 */
export function cleanDirection(sent: Record<string, unknown>): Direction {
  const { cases, scenes } = sent;
  if (!isPlainObject(cases) || !Array.isArray(scenes) || !scenes.length)
    return fail(400, "Mandá los casos y las escenas del borrador.");
  if (scenes.length > MAX_SCENES || Object.keys(cases).length > MAX_CASES)
    fail(400, `Van hasta ${MAX_SCENES} escenas y ${MAX_CASES} casos por video.`);
  for (const [name, known] of Object.entries(cases))
    if (!isPlainObject(known) || !isPlainObject(known.values) || !Object.values(known.values).every(isText))
      fail(400, `El caso «${name.slice(0, 40)}» necesita cada dato con su valor.`);
  const links = new Set<string>();
  for (const [index, scene] of scenes.entries()) {
    if (!isPlainObject(scene) || !isText(scene.phrase) || !isText(scene.component))
      return fail(400, `La escena ${index + 1} necesita su frase y cómo se muestra.`);
    const known = scene as Scene;
    const link = linkOf(known);
    if (links.has(link))
      fail(400, `Dos escenas usan la frase «${link}». Dejá una o indicá cuál de las repeticiones es.`);
    links.add(link);
    checkValues(cases as Direction["cases"], known);
  }
  return { cases: cases as Direction["cases"], scenes: scenes as Scene[] };
}

/** @throws a 400 when a scene names a datum its case does not have. */
function checkValues(cases: Record<string, SceneCase>, scene: Scene): void {
  const used = [...Object.keys(scene.shows ?? {}), ...placeholdersIn(scene.screen)];
  if (scene.case === undefined && !used.length) return;
  const values = scene.case === undefined ? undefined : cases[scene.case]?.values;
  if (!values) fail(400, `La escena «${linkOf(scene)}» usa un caso que no está.`);
  const unknown = used.find((field) => !Object.hasOwn(values, field));
  if (unknown !== undefined) fail(400, `La escena «${linkOf(scene)}» nombra {${unknown}}, que no está en su caso.`);
}

/** The times of each scene in a cut. @throws a 400 when one is missing or is not a time. */
export function cleanTimes(sent: unknown, { scenes }: Direction): SceneTimes[] {
  const times = Array.isArray(sent) ? sent.filter(isPlainObject) : [];
  return scenes.map((scene) => {
    const link = linkOf(scene);
    const found = times.find((time) => time.link === link);
    if (
      !found ||
      ![found.start, found.end, found.said].every(isSeconds) ||
      !isPlainObject(found.at) ||
      !Object.values(found.at).every(isSeconds) ||
      typeof found.rhythm !== "string" ||
      !found.rhythm.trim() ||
      typeof found.look !== "string"
    )
      return fail(400, `Faltan los tiempos de la escena «${link}».`);
    const { start, end, said, at, rhythm, look } = found as unknown as SceneTimes;
    return { link, start, end, said, at, rhythm, look };
  });
}

/** The name of the picture that is drawn from that. */
export async function digestOf(basis: PreviewBasis): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(basis)));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, DIGEST_LENGTH);
}

const timesOf = ({ times }: SceneBoard, link: string) => times.find((known) => known.link === link) ?? null;

/** What the uploaded video has of each scene. */
export async function filmOf(board: SceneBoard): Promise<Record<string, FilmedScene>> {
  const film: Record<string, FilmedScene> = {};
  for (const scene of board.scenes) {
    const link = linkOf(scene);
    const times = timesOf(board, link);
    if (!times) continue;
    film[link] = {
      start: times.start,
      said: times.said,
      rhythm: times.rhythm,
      key: await digestOf(basisOf(board, scene, times)),
    };
  }
  return film;
}

async function viewOf(board: SceneBoard, scene: Scene): Promise<SceneView> {
  const link = linkOf(scene);
  const times = timesOf(board, link);
  const basis = basisOf(board, scene, times);
  const key = await digestOf(basis);
  const own = board.previews.filter((preview) => preview.link === link);
  const last = own.find((preview) => preview.key === key) ?? own.at(-1);
  const film = board.film[link];
  return {
    link,
    scene,
    times,
    key,
    preview: last ? { key: last.key, changed: changedParts(last.basis, basis) } : null,
    heard: film ? { from: film.start, to: film.said } : null,
    outOfVideo: board.shown === "render" && film?.key !== key,
    otherVoice: !!times && (film?.start !== times.start || film.said !== times.said || film.rhythm !== times.rhythm),
  };
}

export async function boardView(board: SceneBoard): Promise<BoardView> {
  const { id, cases, scenes, shown, draftFile, draft } = board;
  const views = await Promise.all(scenes.map((scene) => viewOf(board, scene)));
  // as they are heard: the draft may have them in any order
  // oxlint-disable-next-line unicorn/no-array-sort -- a list of its own; ES2022 has no toSorted
  views.sort((first, second) => (first.times?.start ?? 0) - (second.times?.start ?? 0));
  return {
    id,
    version: versionOf(board),
    undo: draft && draft.origin !== "restore" ? draft.base : null,
    cases,
    scenes,
    shown,
    draftFile,
    views,
  };
}

/** Index only changed data, using the same dependencies that the direct editor asks the person to confirm. */
function changedFields(before: Direction, next: Direction) {
  const fields = new Map<string, string[]>();
  for (const [name, { values }] of Object.entries(next.cases)) {
    const previous = before.cases[name]?.values;
    if (previous === values) continue;
    for (const [field, value] of Object.entries(values)) {
      if (previous?.[field] === value) continue;
      for (const scene of appearancesOf(next, name, field)) {
        const link = linkOf(scene);
        fields.set(link, [...(fields.get(link) ?? []), field]);
      }
    }
  }
  return fields;
}

/** Use the current cut, playback order and cached pictures, even when trying an older direction. */
export async function impactOf(before: SceneBoard, next: SceneBoard): Promise<SceneImpact[]> {
  const original = new Map(before.scenes.map((scene) => [linkOf(scene), scene]));
  const changes: SceneImpact[] = [];
  const fields = changedFields(before, next);
  const { views } = await boardView(next);
  for (const { link, scene, times, preview } of views) {
    const previous = original.get(link);
    original.delete(link);
    if (previous && !changedParts(basisOf(before, previous, times), basisOf(next, scene, times)).length) continue;
    const state = !times ? "untimed" : !preview ? "missing" : preview.changed.length ? "stale" : "ready";
    changes.push({ link, state, fields: fields.get(link) ?? [] });
  }
  for (const link of original.keys()) changes.push({ link, state: "removed", fields: [] });
  return changes;
}

export async function readScenes(env: Bindings, vid: string): Promise<SceneBoard | null> {
  const stored = await env.VIDEOS.get(scenesKey(vid));
  return stored ? await stored.json<SceneBoard>() : null;
}

/**
 * Changes the scenes over the newest ones, as `changeScript`: `change` may run more than once and has no other effects.
 *
 * @param change the stored board (null when there is none) → the changed one.
 * @throws what `change` threw, or an Error after {@link SAVE_ATTEMPTS} crossed saves.
 */
export async function changeScenes(
  env: Bindings,
  vid: string,
  change: (board: SceneBoard | null) => SceneBoard | Promise<SceneBoard>,
  signature: Signature,
): Promise<SceneBoard> {
  const key = scenesKey(vid);
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
    const stored = await env.VIDEOS.get(key);
    const existing = stored ? await stored.json<SceneBoard>() : null;
    const at = new Date().toISOString();
    const next = { ...(await change(existing && structuredClone(existing))), updatedAt: at };
    const changed = await trackChange(env, "scenes", existing, next, {
      ...signature,
      at,
      previousSavedAt: existing?.updatedAt ?? at,
    });
    const written = await env.VIDEOS.put(key, JSON.stringify(changed), {
      httpMetadata: { contentType: "application/json" },
      onlyIf: stored ? { etagMatches: stored.etag } : { etagDoesNotMatch: "*" },
    });
    if (written) return changed;
    await new Promise((wake) => setTimeout(wake, 5 + Math.random() * 20 * (attempt + 1)));
  }
  throw new Error(
    `changeScenes: no se pudo guardar ${key} después de ${SAVE_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}

/** The scenes with another direction. What belongs to the video and to its voice stays. */
export const boardWithContent = (board: SceneBoard, content: RevisionContent): SceneBoard => ({
  ...board,
  ...cleanDirection(content),
});

export const cleanShown = (sent: unknown) =>
  SHOWN_VIDEOS.find((known) => known === sent) ?? fail(400, "Indicá si el video es el corte o el final.");

/** A visual decision about one scene. */
export interface SceneEdit {
  version: string;
  link: string;
  component?: MessageComponent;
  channel?: string;
  text?: string;
}

/** Another value for a datum, in every scene that shows it. */
export interface ValueEdit {
  version: string;
  case: string;
  field: string;
  value: string;
  /** The scenes the person saw that change with it. */
  links: string[];
}

/** @throws a 409 when the page was not looking at the scenes of now. */
export function refuseOutdated(board: SceneBoard, version: unknown): void {
  if (version !== versionOf(board)) fail(409, CHANGED_MEANWHILE);
}

/** The words of a scene with the same data. Taking one out would change what the video says. */
function editedText(scene: Scene, sent: unknown): string {
  // Each internal line break is a layout decision, including consecutive blank lines.
  const lines =
    typeof sent === "string"
      ? sent
          .trim()
          .split(/\r\n?|\n/)
          .map(oneLine)
          .join("\n")
      : "";
  const text = withinLimit(lines, MAX_TEXT_LENGTH, "El texto de la pantalla");
  if (!text) fail(400, "Escribí el texto de la pantalla.");
  const before = placeholdersIn(scene.screen?.text);
  const after = placeholdersIn(text);
  const missing = before.find((field) => !after.includes(field));
  if (missing !== undefined) fail(400, `Falta {${missing}}. El texto puede cambiar, los datos del caso no.`);
  return text;
}

/** @throws a 400 for what that scene cannot turn into, or a 404 when it is not there. */
export function withSceneEdit(board: SceneBoard, sent: Record<string, unknown>): SceneBoard {
  const found = board.scenes.find((scene) => linkOf(scene) === sent.link);
  if (!found) return fail(404, MISSING_SCENE);
  if (!found.screen || !(found.component in MESSAGE_STATES))
    return fail(400, "Esta escena se cambia desde el borrador. Pedíselo a Claude.");
  let scene = found;
  if (sent.component !== undefined) {
    const component = representationsOf(scene).find((known) => known === sent.component);
    if (!component) return fail(400, "Esta escena perdería parte de lo que muestra. Elegí otra forma.");
    scene = representedAs(scene, component);
  }
  if (sent.channel !== undefined) {
    if (typeof sent.channel !== "string" || !Object.hasOwn(CHANNEL_NAMES, sent.channel))
      return fail(400, `Elegí un canal: ${Object.values(CHANNEL_NAMES).join(", ")}.`);
    scene = { ...scene, screen: { ...scene.screen, channel: sent.channel } };
  }
  if (sent.text !== undefined) scene = { ...scene, screen: { ...scene.screen, text: editedText(scene, sent.text) } };
  checkValues(board.cases, scene);
  return { ...board, scenes: board.scenes.map((known) => (known === found ? scene : known)) };
}

/** @throws a 409 when it reaches scenes the person did not see. */
export function withValueEdit(board: SceneBoard, sent: Record<string, unknown>): SceneBoard {
  const name = String(sent.case);
  const field = String(sent.field);
  const known = Object.hasOwn(board.cases, name) ? board.cases[name]! : null;
  if (!known || !Object.hasOwn(known.values, field)) return fail(404, "Ese dato ya no está en el caso.");
  const label = directionFieldName(`value:${name}:${field}`);
  const value = withinLimit(oneLine(sent.value), MAX_VALUE_LENGTH, label);
  if (!value) return fail(400, `Escribí un valor para «${field}».`);
  const reached = appearancesOf(board, name, field).map(linkOf);
  if (!Array.isArray(sent.links) || canonical([...sent.links].map(String)) !== canonical(reached))
    fail(
      409,
      `«${field}» se ve en ${reached.length === 1 ? "una escena" : `${reached.length} escenas`}. Confirmá el cambio en todas.`,
      {
        scenes: reached,
      },
    );
  return { ...board, cases: { ...board.cases, [name]: { ...known, values: { ...known.values, [field]: value } } } };
}

/** Remembers a picture of a scene. @throws a 409 when it was drawn from what the scene is not any more. */
export async function withPreview(board: SceneBoard, link: string, key: string): Promise<SceneBoard> {
  const scene = board.scenes.find((known) => linkOf(known) === link);
  if (!scene) return fail(404, MISSING_SCENE);
  const basis = basisOf(board, scene, timesOf(board, link));
  if ((await digestOf(basis)) !== key) return fail(409, "La escena cambió mientras se dibujaba. Volvé a dibujarla.");
  const others = board.previews.filter((preview) => preview.link !== link || preview.key !== key);
  return { ...board, previews: [...others, { key, link, basis }] };
}

/** Forgets the scenes and the pictures of a video that left the trash for good. */
export async function deleteScenes(env: Bindings, vid: string): Promise<void> {
  const board = await readScenes(env, vid);
  if (!board) return;
  await deleteHistory(env, "scenes", vid);
  await env.VIDEOS.delete([...board.previews.map(({ key }) => previewKey(vid, key)), scenesKey(vid)]);
}
