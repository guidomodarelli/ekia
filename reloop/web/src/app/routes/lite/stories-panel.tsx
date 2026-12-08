/**
 * Historias: the stories left to publish (ideas and ready ones, the newest first), to open one and publish it from the
 * phone. While the list is on screen it asks again every 15 s, so a story Claude just saved shows up by itself. A list
 * that is still loading says so, one that did not load is an error with a retry, and only an empty answer says there is
 * nothing to publish.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Smartphone } from "lucide-react";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import { useApi } from "../../api/api-context.tsx";
import { storiesListQuery, type Story } from "../../api/queries/stories.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { STORY_STATUS_TONES, storiesWithFilter, storyKindLabel, storyStatusLabel } from "../stories/stories-model.ts";
import { STORIES_REFRESH_MS } from "./lite-constants.ts";
import { LoadingMascot } from "./loading-mascot.tsx";

/** One story as a row: its title, its status, its kind and how many screens it has. */
function StoryRow({ story }: { story: Story }) {
  const kind = storyKindLabel(story.kind);
  return (
    <Link
      to="/lite/h/$id"
      params={{ id: story.id }}
      className="flex items-center gap-3 px-4 py-3 text-foreground no-underline outline-none transition-colors duration-200 not-first:border-t focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset active:bg-muted"
    >
      <span className="min-w-0 flex-1">
        <b className="line-clamp-2 text-[15.5px] leading-[1.3] font-semibold [overflow-wrap:anywhere]">{story.title}</b>
        <small className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
          <StatusBadge tone={STORY_STATUS_TONES[story.status] ?? "none"}>{storyStatusLabel(story.status)}</StatusBadge>
          {kind ? <span>{kind}</span> : null}
          <span>
            {story.frames.length} {story.frames.length === 1 ? "pantalla" : "pantallas"}
          </span>
        </small>
      </span>
      <ChevronRight className="size-4 flex-none text-muted-foreground" strokeWidth={2.4} aria-hidden="true" />
    </Link>
  );
}

/**
 * The stories panel.
 *
 * @returns the panel.
 */
export function StoriesPanel() {
  const api = useApi();
  const stories = useQuery({ ...storiesListQuery(api), refetchInterval: STORIES_REFRESH_MS });
  if (stories.isPending) return <LoadingMascot text="Cargando tus historias…" />;
  // a refresh that fails keeps the list that was on screen, with the error above it: only without a list is it the error
  const failure = stories.isError ? (
    <div className="px-4 pb-3">
      <ApiErrorNotice
        title="No se pudieron cargar tus historias."
        error={stories.error}
        onRetry={() => void stories.refetch()}
      />
    </div>
  ) : null;
  if (!stories.data) return failure;
  const toPublish = storiesWithFilter(stories.data, "pending");
  if (!toPublish.length)
    return (
      <>
        {failure}
        <EmptyState title="No tenés historias por publicar" icon={<Smartphone aria-hidden="true" />}>
          Las arma Claude en la compu, o vos en Historias: aparecen acá solas, para publicarlas desde el celu.
        </EmptyState>
      </>
    );
  return (
    <>
      {failure}
      <div className="overflow-hidden border-y">
        {toPublish.map((story) => (
          <StoryRow key={story.id} story={story} />
        ))}
      </div>
    </>
  );
}
