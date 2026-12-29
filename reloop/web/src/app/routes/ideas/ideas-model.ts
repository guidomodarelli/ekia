/**
 * The page of ideas' pure logic: the filters, the status names, the tags typed in one box, the raw ideas (saved as
 * the person said them, waiting for Claude atento to organize them) and the conversation with Claude about an idea.
 */
import { describeNextAssistant, type AttentiveResponse, type AttentiveState } from "../../../comun/attentive-status.ts";
import type { Idea, IdeaStatus } from "../../api/queries/ideas.ts";
import { formatScriptDate } from "../preproduction/script-text.ts";

/** The ideas linked to one, on either side (each link is kept once, on the idea that declared it). */
export interface IdeaRelations {
  /** The idea it is a variant of. */
  mother: Idea | null;
  /** The ideas that are variants of it. */
  variants: Idea[];
  /** The ideas related to it (declared by it or by them). */
  related: Idea[];
}

type LinkKind = Idea["links"][number]["kind"];

/**
 * The relations of an idea as the page shows them: on both ideas, and only with ideas that are still there.
 *
 * @param idea the idea.
 * @param ideas every idea.
 */
export function ideaRelations(idea: Idea, ideas: readonly Idea[]): IdeaRelations {
  const byId = new Map(ideas.map((other) => [other.id, other]));
  const pointsHere = (other: Idea, kind: LinkKind) =>
    other.links.some((link) => link.id === idea.id && link.kind === kind);
  const declared = (kind: LinkKind) =>
    idea.links.filter((link) => link.kind === kind).flatMap((link) => byId.get(link.id) ?? []);
  return {
    mother: declared("variant")[0] ?? null,
    variants: ideas.filter((other) => pointsHere(other, "variant")),
    related: [...declared("related"), ...ideas.filter((other) => pointsHere(other, "related"))],
  };
}

/** An emoji (and its spaces) at the start of a title or a heading. */
const LEADING_EMOJI = /^(?:\p{Extended_Pictographic}|️|‍)+\s*/u;
/** The section of Claude's questions to the person: they have no answer yet, so a script does not take them. */
const QUESTIONS_HEADING = /preguntas para vos/i;

/** A line of Markdown as plain text: no emphasis marks, links as their text, a heading as «Título:». */
function plainLine(line: string): string | null {
  const text = line
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|_|`)/g, "")
    .trimEnd();
  const heading = /^#{1,6}\s+(.*)$/.exec(text);
  if (!heading) return text;
  const title = heading[1]!.replace(LEADING_EMOJI, "").trim();
  return title ? `${title}:` : null;
}

/**
 * The idea as an idea for a script («Crear guion»): its title and its detail as plain text (no Markdown marks, each
 * `##` part as «Parte:»), without «Preguntas para vos» (Claude's questions with no answer would end up in the script
 * as if they were decided). The rest stays: what it is, how it would look, why it works and what to watch out for are
 * what the script needs.
 *
 * @param idea the idea; a raw one goes with everything the person said, as it is.
 * @returns the text for Guiones' composer.
 */
export function ideaAsScriptIdea(idea: Idea): string {
  if (isRawIdea(idea)) return idea.raw.trim();
  const lines: string[] = [];
  let skipping = false;
  for (const line of idea.body.split("\n")) {
    if (/^#{1,6}\s/.test(line)) skipping = QUESTIONS_HEADING.test(line);
    if (skipping) continue;
    const plain = plainLine(line);
    if (plain !== null) lines.push(plain);
  }
  const detail = lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const title = idea.title.replace(LEADING_EMOJI, "").trim();
  return detail ? `${title}\n\n${detail}` : title;
}

/** What the list shows: the ones to do (new and in progress), the done, the discarded, or all. */
export type IdeaFilter = "active" | "done" | "discarded" | "all";

/** The filters, in the order the page shows them. */
export const IDEA_FILTERS: readonly { value: IdeaFilter; label: string }[] = [
  { value: "active", label: "Por hacer" },
  { value: "done", label: "Hechas" },
  { value: "discarded", label: "Descartadas" },
  { value: "all", label: "Todas" },
];

/** The statuses as the person reads them. */
export const IDEA_STATUS_LABELS: Record<IdeaStatus, string> = {
  new: "Nueva",
  doing: "En curso",
  done: "Hecha",
  discarded: "Descartada",
};

const STATUSES_IN_FILTER: Record<IdeaFilter, readonly IdeaStatus[]> = {
  active: ["new", "doing"],
  done: ["done"],
  discarded: ["discarded"],
  all: ["new", "doing", "done", "discarded"],
};

/** The ideas the filter shows, in the order they came. */
export const ideasInFilter = (ideas: readonly Idea[], filter: IdeaFilter): Idea[] =>
  ideas.filter((idea) => STATUSES_IN_FILTER[filter].includes(idea.status));

/** How many ideas the filter shows. */
export const countInFilter = (ideas: readonly Idea[], filter: IdeaFilter): number =>
  ideasInFilter(ideas, filter).length;

/**
 * The tags typed in one box, separated by commas: trimmed, without empty or repeated ones.
 *
 * @param text what the box has.
 * @returns the tags.
 */
export function parseTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(",")
        .map((tag) => tag.replace(/\s+/g, " ").trim())
        .filter(Boolean),
    ),
  ];
}

/** How long the name of a raw idea is, at most (its start, on one line). */
const RAW_NAME_LENGTH = 60;
/** What a raw idea says next to it: Claude atento is organizing it, or nothing is listening to do it. */
export const RAW_IDEA_MARKS = { organizing: "Ordenando…", waiting: "Sin ordenar" } as const;
/** The states of the «Claude atento» card in which Claude takes an idea's job on its own. */
const ATTENTIVE_STATES_THAT_WORK: readonly AttentiveState[] = ["vivo", "trab", "arranca"];

/** True while the idea waits for Claude atento to organize it (the server's `isRawIdea`). */
export const isRawIdea = (idea: Idea): boolean => idea.organizedAt === null;

/** True while the last message of the idea's conversation is the person's (the server's `awaitsClaude`). */
export const awaitsClaude = (idea: Idea): boolean => idea.messages[idea.messages.length - 1]?.author === "person";

/**
 * True when some idea still waits for Claude: raw, or with a message of the person not answered yet (the page asks
 * Reloop again until none does).
 */
export const hasIdeasWaitingForClaude = (ideas: readonly Idea[]): boolean =>
  ideas.some((idea) => isRawIdea(idea) || awaitsClaude(idea));

/** True while Claude atento is on and can work (listening, working or starting). */
const attentiveCanWork = (response: AttentiveResponse | null): boolean =>
  ATTENTIVE_STATES_THAT_WORK.includes(describeNextAssistant(response).estado);

/**
 * The idea's name for its row, its buttons and the confirmation: its title or, while it is raw, the start of what the
 * person said, on one line.
 */
export function ideaName(idea: Idea): string {
  if (!isRawIdea(idea)) return idea.title;
  const said = idea.raw.replace(/\s+/g, " ").trim();
  return said.length > RAW_NAME_LENGTH ? `${said.slice(0, RAW_NAME_LENGTH).trimEnd()}…` : said;
}

/**
 * What a raw idea says: «Ordenando…» while Claude atento is on and can work (listening, working or starting), «Sin
 * ordenar» otherwise (off, not running, or Claude needs a step).
 *
 * @param response the last `GET /api/watch` (null while there is none).
 */
export const rawIdeaMark = (response: AttentiveResponse | null): string =>
  attentiveCanWork(response) ? RAW_IDEA_MARKS.organizing : RAW_IDEA_MARKS.waiting;

/** What the conversation says while a message of the person waits for Claude. */
export const CHAT_WAIT_TEXTS = {
  editing: "Faro está editando…",
  off: "Faro está apagado: prendelo para que te responda.",
} as const;

/** Una sesión vencida se recupera desde el asistente, aunque el interruptor ya esté encendido. */
export function chatWaitText(response: AttentiveResponse | null): string {
  const { estado, detalle } = describeNextAssistant(response);
  if (estado === "off") return CHAT_WAIT_TEXTS.off;
  if (estado === "arranca" && response?.provider === "codex") return detalle;
  return ATTENTIVE_STATES_THAT_WORK.includes(estado) ? CHAT_WAIT_TEXTS.editing : detalle;
}

/** The tags as the box shows them («público, pymes»). */
export const tagsText = (tags: readonly string[]): string => tags.join(", ");

/** When the idea was written, as the scripts' list says it («hoy 14:05», «ayer 09:10», «28/11»). */
export const formatIdeaDate = (createdAt: string, now: Date = new Date()): string =>
  formatScriptDate(Date.parse(createdAt) / 1000, now);

/** Which text an idea has: it changes with its title, its detail and its tags. */
export const ideaVersion = (idea: Idea | undefined): string => idea?.draft?.id ?? "";

/** How many lines with text the list shows of an idea's detail before «Ver más». */
export const PREVIEW_LINES = 3;

/**
 * The start of the idea's detail for the list, cut on whole lines of its Markdown (a title, a bullet) so it still
 * reads well: the first {@link PREVIEW_LINES} lines with text, with the blank lines between them.
 *
 * @param body the detail, in Markdown.
 * @returns what the list shows and whether there is more to see.
 */
export function bodyPreview(body: string): { preview: string; truncated: boolean } {
  const lines = body.split("\n");
  const lastShown = lines
    .map((line) => line.trim() !== "")
    .reduce<number[]>((withText, hasText, index) => (hasText ? [...withText, index] : withText), []);
  const cutAt = lastShown[PREVIEW_LINES - 1];
  if (cutAt === undefined || lastShown.length === PREVIEW_LINES) return { preview: body, truncated: false };
  return { preview: lines.slice(0, cutAt + 1).join("\n"), truncated: true };
}
