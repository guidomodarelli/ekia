/**
 * The page of ideas' pure logic: the filters, the status names, the tags typed in one box and the raw ideas (saved as
 * the person said them, waiting for Claude atento to organize them).
 */
import { describeAttentive, type AttentiveResponse, type AttentiveState } from "../../../comun/attentive-status.ts";
import type { Idea, IdeaStatus } from "../../api/queries/ideas.ts";
import { formatScriptDate } from "../preproduction/script-text.ts";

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
/** The states of the «Claude atento» card in which Claude takes a raw idea on its own. */
const ATTENTIVE_STATES_THAT_ORGANIZE: readonly AttentiveState[] = ["vivo", "trab", "arranca"];

/** True while the idea waits for Claude atento to organize it (the server's `isRawIdea`). */
export const isRawIdea = (idea: Idea): boolean => idea.organizedAt === null;

/** True when some idea still waits for Claude (the page asks Reloop again until none does). */
export const hasRawIdeas = (ideas: readonly Idea[]): boolean => ideas.some(isRawIdea);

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
  ATTENTIVE_STATES_THAT_ORGANIZE.includes(describeAttentive(response).estado)
    ? RAW_IDEA_MARKS.organizing
    : RAW_IDEA_MARKS.waiting;

/** The tags as the box shows them («público, pymes»). */
export const tagsText = (tags: readonly string[]): string => tags.join(", ");

/** When the idea was written, as the scripts' list says it («hoy 14:05», «ayer 09:10», «28/11»). */
export const formatIdeaDate = (createdAt: string, now: Date = new Date()): string =>
  formatScriptDate(Date.parse(createdAt) / 1000, now);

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
