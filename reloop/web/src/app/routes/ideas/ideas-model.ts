/** The page of ideas' pure logic: the filters, the status names and the tags typed in one box. */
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

/** The tags as the box shows them («público, pymes»). */
export const tagsText = (tags: readonly string[]): string => tags.join(", ");

/** When the idea was written, as the scripts' list says it («hoy 14:05», «ayer 09:10», «28/11»). */
export const formatIdeaDate = (createdAt: string, now: Date = new Date()): string =>
  formatScriptDate(Date.parse(createdAt) / 1000, now);
