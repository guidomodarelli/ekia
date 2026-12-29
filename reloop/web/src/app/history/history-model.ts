/** What the versions of an idea or a script say on the page: names, dates, values and the words as they are read. */
import type { PassageChange } from "../../comun/document-diff.ts";
import { piecesOf, type DocumentPieces, type PieceList } from "../../comun/document-pieces.ts";
import {
  setOf,
  type DocumentHistory,
  type DocumentKind,
  type NumberedCandidate,
  type RevisionAuthor,
  type RevisionContent,
  type RevisionOrigin,
  type RevisionSource,
} from "../../comun/revisions.ts";
import type { VersionMark } from "../../comun/version-marks.ts";
import { CHANNEL_NAMES, COMPONENT_NAMES, directionFieldName } from "../../comun/scenes.ts";
import { plainTextOf } from "../routes/preproduction/script-text.ts";

/** A version to look at: a confirmed one or the open document, with what was not confirmed yet. */
export type VersionRef = number | "now";

/** Private characters around a key word: they are compared as the words are, and the page draws them in bold. */
export const EMPHASIS = { start: "\uE000", end: "\uE001" } as const;

const readable = (stored: string) =>
  plainTextOf(stored.replaceAll("<em>", EMPHASIS.start).replaceAll("</em>", EMPHASIS.end));

function readableDeep(value: unknown): unknown {
  if (typeof value === "string") return readable(value);
  if (Array.isArray(value)) return value.map(readableDeep);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, readableDeep(entry)]));
}

/** The document in pieces, with the words as they are read. The places are the same ones the server uses. */
export function readablePieces(kind: DocumentKind, content: RevisionContent): DocumentPieces {
  const pieces = piecesOf(kind, content);
  return kind !== "scripts" ? pieces : (readableDeep(pieces) as DocumentPieces);
}

export const LIST_NAMES: Record<PieceList, string> = {
  openings: "Ganchos",
  lines: "Guion",
  closings: "Cierres",
  description: "Descripción de la publicación",
  body: "Detalle",
};

const FIELD_NAMES: Record<string, string> = {
  title: "Título",
  tags: "Etiquetas",
  links: "Relaciones con otras ideas",
  raw: "Lo que dijiste",
  merges: "Ideas que se sumaron",
  titulo: "Título",
  falta: "Lo que falta",
  idea: "Idea de origen",
  idea_id: "Vínculo con la idea",
  episodio_id: "Vínculo con el episodio",
  intencion: "Intención",
  forma: "Formato",
  segundos: "Duración pedida",
  pedido: "Pedido del final",
  recursos: "Recursos para compartir",
  estilo: "Estilo",
  ritmo: "Ritmo",
  cierre_como_decirlo: "Cómo decir el cierre",
  tomas: "Tomas",
  placa: "Placa",
  angulo: "Ángulo",
  como_decirlo: "Cómo decirlo",
  formato: "Formato",
  pantalla: "Lo que se ve",
  dato: "Dato",
};
export const fieldName = (field: string) =>
  FIELD_NAMES[field] ?? (field === "scenes" || field.includes(":") ? directionFieldName(field) : field);

const VALUE_NAMES: Record<string, string> = {
  related: "Relacionada",
  variant: "Variante",
  ...CHANNEL_NAMES,
  ...COMPONENT_NAMES,
};

/** A value that is not a phrase, in one line. */
export function valueText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "Vacío";
  if (typeof value === "boolean") return value ? "Sí" : "No";
  if (Array.isArray(value)) return value.length ? value.map(valueText).join(", ") : "Vacío";
  if (typeof value !== "object") return VALUE_NAMES[String(value)] ?? String(value).replaceAll("_", " ");
  if ("idea_id" in value && "idea_revision" in value) return `${value.idea_id} · V${value.idea_revision}`;
  const parts = Object.entries(value)
    .filter(([key, entry]) => key !== "id" && entry !== null && entry !== "" && entry !== undefined)
    .map(([, entry]) => valueText(entry))
    .filter((text) => text !== "Vacío");
  return parts.join(" · ") || "Vacío";
}

const AUTHORS: Record<RevisionAuthor, string> = { person: "Vos", claude: "Faro" };
export const authorName = (author: RevisionAuthor | null) =>
  author ? AUTHORS[author] : "Guardado antes del historial";

/** What made a version, in a few words. */
export function originText({ origin, source }: { origin: RevisionOrigin; source?: RevisionSource }): string {
  if (origin === "proposal") return source?.partial ? "Parte de una propuesta" : "Propuesta aceptada";
  if (origin === "restore")
    return source?.partial ? `Partes recuperadas de V${source.revision}` : `Recuperada de V${source?.revision}`;
  return "Edición";
}

export const versionName = (version: VersionRef) => (version === "now" ? "Ahora" : `V${version}`);

/** «V3 · La del ejemplo corto»: its number and the name the person gave it. */
export const namedVersion = (number: number, mark?: VersionMark) =>
  [versionName(number), mark?.name].filter(Boolean).join(" · ");

/** What is open: the draft over the last version, or the last version when nothing changed since. */
export const openVersion = (history: DocumentHistory): VersionRef =>
  history.draft ? "now" : (history.revisions[0]?.number ?? "now");

/** The version another one started from: what «Ver cambios» compares it with. */
export function previousOf(history: DocumentHistory, version: VersionRef): VersionRef {
  const numbers = history.revisions.map(({ number }) => number);
  const base =
    version === "now" ? history.draft?.base : history.revisions.find(({ number }) => number === version)?.base;
  if (base && numbers.includes(base)) return base;
  const older = numbers.find((number) => version === "now" || number < version);
  return older ?? version;
}

/** The number the next decision gets: what is open and not confirmed takes one first. */
export const nextNumber = (history: DocumentHistory) =>
  (history.revisions[0]?.number ?? 0) + (history.draft ? 1 : 0) + 1;

/** «Opción 2 · Directo al dato», or the version it starts from when it is the only one of its request. */
export const optionTitle = ({ number, of, base, option }: NumberedCandidate) =>
  of > 1
    ? [`Opción ${number}`, option?.approach].filter(Boolean).join(" · ")
    : (option?.approach ?? `Propuesta sobre V${base}`);

/** The proposals without a decision, with the name of their set: an answer with several opens on the ones that are left. Undefined while they are being asked for: an old list would call a new one decided. */
export function pendingProposals(query: {
  data: DocumentHistory | undefined;
  isFetching: boolean;
}): ReadonlySet<string> | undefined {
  return query.data && !query.isFetching
    ? new Set(query.data.candidates.flatMap((one) => [one.id, setOf(one)]))
    : undefined;
}

/** What the button that opens the versions says. */
export function historyLabel(history: DocumentHistory | undefined): string {
  const last = history?.revisions[0]?.number;
  if (!last) return "Versiones";
  return history.draft ? `V${last} con cambios` : `V${last}`;
}

const EXCERPT_LENGTH = 60;
/** The start of a phrase, to name a place. */
export function excerpt(text: string): string {
  const plain = text.replaceAll(/[\uE000\uE001]/g, "").trim();
  return plain.length > EXCERPT_LENGTH ? `${plain.slice(0, EXCERPT_LENGTH).trimEnd()}…` : plain || "(vacío)";
}

/** What identifies a change inside its comparison. */
export const passageKey = (list: PieceList, { from, to }: PassageChange) => `${list}:${from ?? ""}:${to ?? ""}`;
