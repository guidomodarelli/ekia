/**
 * «Historias para publicar» on a script's phone page: the stories that go with it (the stories whose `scriptId` is the
 * script's), each a link to publish it. Without stories the part does not show, as «Para grabar» does not: a script that
 * has none opens as it always did. While the list loads there is nothing to say; a list that did not load says so with a
 * retry, because leaving it out would look like having none.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { StatusBadge } from "../../../ui/status.tsx";
import { useApi } from "../../api/api-context.tsx";
import { storiesOfScriptQuery } from "../../api/queries/stories.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { STORY_STATUS_TONES, storyStatusLabel } from "../stories/stories-model.ts";

const SECTION_TITLE = "px-[22px] pb-1 text-[13px] font-semibold tracking-[0.04em] text-muted-foreground uppercase";

/**
 * The part.
 *
 * @param props the script's id.
 * @returns the stories, the error or nothing.
 */
export function ScriptStories({ scriptId }: { scriptId: string }) {
  const api = useApi();
  const stories = useQuery(storiesOfScriptQuery(api, scriptId));
  if (stories.isPending || (!stories.isError && !stories.data?.length)) return null;
  return (
    <section aria-labelledby="lite-script-stories" className="mb-5">
      <h3 id="lite-script-stories" className={SECTION_TITLE}>
        Historias para publicar
      </h3>
      {/* a refresh that fails keeps the stories that were on screen, with the error above them */}
      {stories.isError ? (
        <div className="px-4 pb-3">
          <ApiErrorNotice
            title="No se pudieron traer las historias del guion."
            error={stories.error}
            onRetry={() => void stories.refetch()}
          />
        </div>
      ) : null}
      {stories.data?.length ? (
        <div className="mx-4 border-y">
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
    </section>
  );
}
