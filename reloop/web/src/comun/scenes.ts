/**
 * What each phrase of a video shows: the direction (`cases` and `scenes` of the kit's `draft.json`,
 * `tools/director/concepts.md`) with the picture the kit drew of each scene.
 *
 * The direction is the text of the document and has versions. The times of the voice and the pictures are not: they come
 * from a cut, so going back to an older direction never brings old times. A picture is worth as long as what it was drawn
 * from is the same ({@link basisOf}), and that is how a change reaches only the scenes that show it.
 */
import { canonical } from "./document-diff.ts";
import type { DraftStamp, RevisionContent } from "./revisions.ts";

/** Its default state goes first. The kit's list is `COMPONENTS` in `tools/director/screens.py`. */
export const MESSAGE_STATES = {
  comment: ["published", "pending", "answered"],
  message: ["received", "unread", "pending", "sent", "delivered", "read"],
  reply: ["published", "pending"],
  notice: ["unread", "read"],
  post: ["published", "draft"],
} as const satisfies Record<string, readonly string[]>;
export type MessageComponent = keyof typeof MESSAGE_STATES;

export const CHANNEL_NAMES = {
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  tiktok: "TikTok",
  facebook: "Facebook",
  email: "Correo",
  web: "Sitio web",
} as const;
export type Channel = keyof typeof CHANNEL_NAMES;

export const COMPONENT_NAMES: Readonly<Record<string, string>> = {
  comment: "Comentario",
  message: "Mensaje directo",
  reply: "Respuesta",
  notice: "Aviso",
  post: "Publicación",
  form: "Formulario",
  document: "Documento",
  quote: "Cotización",
  calendar: "Calendario",
};

export interface SceneCase {
  concept: string;
  values: Record<string, string>;
  entity?: string;
  [field: string]: unknown;
}

export interface Scene {
  phrase: string;
  /** Which time the phrase is said, from 1. Absent for the first one. */
  occurrence?: number;
  case?: string;
  shows?: Record<string, string>;
  component: string;
  screen?: Record<string, unknown>;
  [field: string]: unknown;
}

export interface Direction {
  cases: Record<string, SceneCase>;
  scenes: Scene[];
}

/** When the voice says a phrase in the cut of now, as the kit resolved it. */
export interface SceneTimes {
  link: string;
  start: number;
  end: number;
  /** When the phrase ends. The scene may stay longer. */
  said: number;
  /** When the voice names each value. */
  at: Record<string, number>;
  /** Fingerprint of the start and end of every spoken word, including pauses inside the phrase. */
  rhythm: string;
  /** Changes with whatever else is drawn around the scene: the title, the captions, the style, a picture of its own. */
  look: string;
}

/** What a picture was drawn from, by what can change. */
export interface PreviewBasis {
  screen: unknown;
  data: unknown;
  time: unknown;
  look: string;
}
export type BasisPart = keyof PreviewBasis;
export const BASIS_NAMES: Record<BasisPart, string> = {
  screen: "la pantalla",
  data: "los datos",
  time: "los tiempos de la voz",
  look: "el estilo o lo que la rodea",
};

/** The pictures affected by a proposed direction, before anything is saved or drawn. */
export interface SceneImpact {
  link: string;
  /** The changed values that this scene actually shows. */
  fields: string[];
  state: "stale" | "ready" | "missing" | "untimed" | "removed";
}

export interface ScenePreview {
  key: string;
  link: string;
  basis: PreviewBasis;
}

/** What the uploaded video is: the cut without its scenes, or the final render. */
export const SHOWN_VIDEOS = ["cut", "render"] as const;
export type ShownVideo = (typeof SHOWN_VIDEOS)[number];

/** Where a phrase was in the video when it was uploaded, and the picture its scene had then. */
export interface FilmedScene {
  start: number;
  said: number;
  rhythm: string;
  key: string;
}

/** `scenes/<vid>.json`. */
export interface SceneBoard extends Direction {
  id: string;
  shown: ShownVideo;
  /** The `draft.json` on the computer it came from. */
  draftFile: string;
  times: SceneTimes[];
  previews: ScenePreview[];
  /** The uploaded video never changes: this is what it has, by the link of each scene. */
  film: Record<string, FilmedScene>;
  draft?: DraftStamp;
  createdAt: string;
  updatedAt: string;
}

export interface SceneView {
  link: string;
  scene: Scene;
  times: SceneTimes | null;
  /** The picture it needs now. */
  key: string;
  /** The last picture there is of it, and what changed since when it is not the one it needs. */
  preview: { key: string; changed: BasisPart[] } | null;
  /** Where the video says the phrase. Null when it does not. */
  heard: { from: number; to: number } | null;
  /** The final video shows the scene as it was before. Never in a cut, which has no scenes. */
  outOfVideo: boolean;
  /** The voice of the draft is not the one of the video. */
  otherVoice: boolean;
}

/** What `GET /api/scenes/:vid` answers. */
export interface BoardView extends Direction {
  id: string;
  /** Changes with the direction: whoever writes says which one was on screen. */
  version: string;
  /** The version the last change started from, to undo it. Null when there is nothing to undo. */
  undo: number | null;
  shown: ShownVideo;
  draftFile: string;
  views: SceneView[];
}

/** What identifies a scene: the phrase it goes with. Two scenes never share one, because they would be over each other. */
export const linkOf = ({ phrase, occurrence = 1 }: Pick<Scene, "phrase" | "occurrence">): string =>
  occurrence > 1 ? `${phrase} (${occurrence})` : phrase;

const PLACEHOLDER = /\{([^{}]+)\}/g;
/** The names of the data that the texts of a screen write, in order and with the repeated ones. */
export function placeholdersIn(value: unknown): string[] {
  if (typeof value === "string") return [...value.matchAll(PLACEHOLDER)].map(([, name]) => name!);
  return value && typeof value === "object" ? Object.values(value).flatMap(placeholdersIn) : [];
}

/** The data of its case that a scene writes or names. */
const usedValues = (scene: Scene): string[] => [
  ...new Set([...Object.keys(scene.shows ?? {}), ...placeholdersIn(scene.screen)]),
];

/** The scenes that show a value, in the order they are written. */
export const appearancesOf = ({ scenes }: Direction, caseName: string, field: string): Scene[] =>
  scenes.filter((scene) => scene.case === caseName && usedValues(scene).includes(field));

/** Everything a picture of the scene depends on, and nothing else: a note for the editor never makes it old. */
export function basisOf({ cases }: Direction, scene: Scene, times: SceneTimes | null): PreviewBasis {
  const used = scene.case === undefined ? undefined : cases[scene.case];
  return {
    screen: { component: scene.component, screen: scene.screen ?? null },
    data: used
      ? {
          entity: used.entity ?? null,
          values: Object.fromEntries(usedValues(scene).map((field) => [field, used.values[field] ?? null])),
        }
      : null,
    time: times ? { start: times.start, said: times.said, rhythm: times.rhythm, at: times.at } : null,
    look: times?.look ?? "",
  };
}

export const changedParts = (before: PreviewBasis, now: PreviewBasis): BasisPart[] =>
  (Object.keys(BASIS_NAMES) as BasisPart[]).filter((part) => canonical(before[part]) !== canonical(now[part]));

/** What a screen can turn into without losing anything that is written on it. */
export function representationsOf({ component, screen }: Scene): MessageComponent[] {
  if (!screen || !(component in MESSAGE_STATES)) return [];
  const kept: MessageComponent[] =
    screen.quoted !== undefined ? ["message"] : screen.image ? [] : ["comment", "message", "notice", "post"];
  const own = component as MessageComponent;
  return kept.includes(own) ? kept : [own, ...kept];
}

/** The same scene through another piece. A state the new one does not have goes back to its usual one. */
export function representedAs(scene: Scene, component: MessageComponent): Scene {
  const { state, ...screen } = scene.screen ?? {};
  const allowed: readonly unknown[] = MESSAGE_STATES[component];
  return { ...scene, component, screen: { ...screen, ...(allowed.includes(state) ? { state } : {}) } };
}

/*
 * The direction as fields, one per decision, for its history: what a proposal says about the words of a scene can go in
 * without its channel.
 */
const ORDER = "scenes";
const SCENE = "scene:";
const CASE = "case:";
const VALUE = "value:";
const SCREEN = "screen.";

export function directionFields({ cases, scenes }: Direction): Record<string, unknown> {
  const fields: Record<string, unknown> = { [ORDER]: scenes.map(linkOf) };
  for (const [name, { values, ...rest }] of Object.entries(cases)) {
    for (const [field, value] of Object.entries(values)) fields[`${VALUE}${name}:${field}`] = value;
    for (const [field, value] of Object.entries(rest)) fields[`${CASE}${name}:${field}`] = value;
  }
  for (const scene of scenes) {
    const { screen, ...rest } = scene;
    const own = `${SCENE}${linkOf(scene)}:`;
    for (const [field, value] of Object.entries(rest)) fields[own + field] = value;
    for (const [field, value] of Object.entries(screen ?? {})) fields[own + SCREEN + field] = value;
  }
  return fields;
}

/** The owner and the property of a field. The property never has a colon and the owner may. */
function ownerOf(field: string, prefix: string): [owner: string, property: string] | null {
  if (!field.startsWith(prefix)) return null;
  const cut = field.lastIndexOf(":");
  return [field.slice(prefix.length, cut), field.slice(cut + 1)];
}

export function directionFrom(fields: Readonly<Record<string, unknown>>): Direction {
  const cases: Record<string, SceneCase> = {};
  const found = new Map<string, Scene>();
  const caseOf = (name: string) => (cases[name] ??= { concept: "", values: {} });
  for (const [field, value] of Object.entries(fields)) {
    const datum = ownerOf(field, VALUE);
    const detail = ownerOf(field, CASE);
    const part = ownerOf(field, SCENE);
    if (datum) caseOf(datum[0]).values[datum[1]] = value as string;
    if (detail) caseOf(detail[0])[detail[1]] = value;
    if (!part) continue;
    const [link, property] = part;
    const scene = found.get(link) ?? ({} as Scene);
    if (property.startsWith(SCREEN)) scene.screen = { ...scene.screen, [property.slice(SCREEN.length)]: value };
    else scene[property] = value;
    found.set(link, scene);
  }
  const order = Array.isArray(fields[ORDER]) ? (fields[ORDER] as string[]) : [];
  return { cases, scenes: order.map((link) => found.get(link) ?? ({} as Scene)) };
}

const PROPERTY_NAMES: Readonly<Record<string, string>> = {
  component: "cómo se muestra",
  case: "caso",
  shows: "datos que nombra la voz",
  purpose: "para qué está",
  action: "qué pasa",
  result: "qué se entiende",
  hold: "cuánto sigue después de la frase",
  phrase: "frase",
  occurrence: "cuál de las repeticiones",
  "screen.channel": "canal",
  "screen.text": "texto",
  "screen.name": "quién escribe o título",
  "screen.state": "estado",
  "screen.avatar": "foto de perfil",
  "screen.quoted": "lo que se responde",
  "screen.image": "imagen",
  "screen.fields": "datos escritos",
  "screen.total": "total",
  "screen.day": "día",
  "screen.time": "hora",
  "screen.date": "fecha",
  concept: "qué representa",
  origin: "si es un ejemplo o un caso real",
  source: "de dónde sale",
  identified: "cómo se reconoce el ejemplo",
  illustrative: "datos de ejemplo",
  entity: "de quién son los datos",
  changes: "datos que cambian",
};

/** How the history names a field of the direction. */
export function directionFieldName(field: string): string {
  if (field === ORDER) return "Escenas del video";
  const [owner, property] = ownerOf(field, SCENE) ?? ownerOf(field, CASE) ?? ownerOf(field, VALUE) ?? [field, ""];
  if (field.startsWith(SCENE)) return `${owner} · ${PROPERTY_NAMES[property] ?? property}`;
  return `Caso ${owner} · ${PROPERTY_NAMES[property] ?? property}`;
}

export const contentAsDirection = (content: RevisionContent): Direction => ({
  cases: (content.cases ?? {}) as Direction["cases"],
  scenes: (content.scenes ?? []) as Scene[],
});
