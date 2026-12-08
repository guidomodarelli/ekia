/**
 * One story in the list, as a row (no card): its title, its status, its kind (the group is the list's heading), how many screens it has and the
 * script that goes with it (a link, outside the button that opens the row). The row opens the story for editing.
 */
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { StatusBadge, type StatusTone } from "../../../ui/status.tsx";
import { STORY_KINDS, STORY_STATUSES } from "../../../server/storage/stories-limits.ts";
import type { ScriptSummary } from "../../api/queries/scripts.ts";
import type { Story } from "../../api/queries/stories.ts";
import { plainTextOf } from "../preproduction/script-text.ts";

/** The status's color. */
const STATUS_TONES: Record<string, StatusTone> = {
  idea: "review",
  ready: "redo",
  published: "approved",
  discarded: "none",
};

/**
 * The row.
 *
 * @param props the story, its script (or null when it has none or the scripts did not arrive), whether the script is
 *   known to be gone, and what to do on open.
 * @returns the list item.
 */
export function StoryRow({
  story,
  script,
  scriptMissing,
  onOpen,
}: {
  story: Story;
  script: ScriptSummary | null;
  scriptMissing: boolean;
  onOpen: () => void;
}) {
  const kind = Object.hasOwn(STORY_KINDS, story.kind) ? STORY_KINDS[story.kind as keyof typeof STORY_KINDS].label : "";
  const status = STORY_STATUSES[story.status as keyof typeof STORY_STATUSES] ?? story.status;
  return (
    <li className="border-b border-border py-3 last:border-b-0">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Abrir la historia «${story.title}»`}
        className="flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-sm text-left outline-offset-4"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-[16px] leading-snug font-medium [overflow-wrap:anywhere]">{story.title}</span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
            <StatusBadge tone={STATUS_TONES[story.status] ?? "none"}>{status}</StatusBadge>
            {kind ? <span>{kind}</span> : null}
            <span>
              {story.frames.length} {story.frames.length === 1 ? "pantalla" : "pantallas"}
            </span>
          </span>
        </span>
        <ChevronRight aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
      </button>
      {script ? (
        <p className="mt-1 text-[13px] text-muted-foreground">
          Con el guion{" "}
          <Link
            to="/preproduction"
            hash={`/g/${script.id}`}
            className="font-medium text-primary [overflow-wrap:anywhere] hover:underline"
          >
            {plainTextOf(script.titulo) || "Guion sin título"}
          </Link>
        </p>
      ) : scriptMissing ? (
        <p className="mt-1 text-[13px] text-muted-foreground">Su guion ya no existe.</p>
      ) : null}
    </li>
  );
}
