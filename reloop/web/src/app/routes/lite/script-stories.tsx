/**
 * The stories that go with a script on the phone (the ones whose `scriptId` is the script's), inside their sheet
 * (`script-extras.tsx`): each a link to publish it. A list that did not load says so here with a retry, never on the
 * script: the stories are a complement.
 */
import type { UseQueryResult } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Skeleton } from "../../../ui/skeleton.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import type { Story } from "../../api/queries/stories.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { STORY_STATUS_TONES, storyStatusLabel } from "../stories/stories-model.ts";

/**
 * The list.
 *
 * @param props the script's stories as `script-extras.tsx` reads them (`storiesOfScriptQuery`).
 * @returns the stories, the error or what is loading.
 */
export function ScriptStories({ stories }: { stories: UseQueryResult<Story[]> }) {
  if (stories.isPending) return <Skeleton className="h-14 w-full" />;
  return (
    <div className="grid gap-3">
      {/* a refresh that fails keeps the stories that were on screen, with the error above them */}
      {stories.isError ? (
        <ApiErrorNotice
          title="No se pudieron traer las historias del guion."
          error={stories.error}
          onRetry={() => void stories.refetch()}
        />
      ) : null}
      {stories.data?.length ? (
        <div className="border-y">
          {stories.data.map((story) => (
            <Link
              key={story.id}
              to="/lite/h/$id"
              params={{ id: story.id }}
              className="flex items-center gap-3 py-3 text-foreground no-underline not-first:border-t active:bg-muted"
            >
              <span className="min-w-0 flex-1">
                <b className="line-clamp-2 text-[15.5px] leading-[1.3] font-semibold [overflow-wrap:anywhere]">
                  {story.title}
                </b>
                <small className="mt-1 flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted-foreground">
                  <StatusBadge tone={STORY_STATUS_TONES[story.status] ?? "none"}>
                    {storyStatusLabel(story.status)}
                  </StatusBadge>
                  <span>
                    {story.frames.length} {story.frames.length === 1 ? "pantalla" : "pantallas"}
                  </span>
                </small>
              </span>
              <ChevronRight className="size-4 flex-none text-muted-foreground" strokeWidth={2.4} aria-hidden="true" />
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
