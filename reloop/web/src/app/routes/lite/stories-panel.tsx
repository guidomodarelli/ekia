/**
 * Historias: pending stories first, with the archive one tap away. The URL keeps the chosen list on return from a
 * story. While the list is on screen it asks again every 15 s, so a story Claude just saved shows up by itself. A list
 * that is still loading says so, one that did not load is an error with a retry, and only an empty answer says there is
 * nothing to publish.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronRight, Smartphone } from "lucide-react";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import { useApi } from "../../api/api-context.tsx";
import { storiesListQuery, type Story } from "../../api/queries/stories.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import {
  STORY_STATUS_TONES,
  storiesWithFilter,
  storyKindLabel,
  storyStatusLabel,
  type StoryFilter,
} from "../stories/stories-model.ts";
import { StoryFilters } from "../stories/story-filters.tsx";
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
  const navigate = useNavigate();
  const filter = useSearch({ strict: false, select: (search) => search.filter ?? "pending" });
  const changeFilter = (next: StoryFilter) =>
    void navigate({
      to: "/lite/historias",
      search: next === "pending" ? {} : { filter: next },
      replace: true,
    });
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
  const shown = storiesWithFilter(stories.data, filter);
  return (
    <>
      {failure}
      {stories.data.length ? (
        <div className="px-4 pb-3">
          <StoryFilters stories={stories.data} filter={filter} onFilterChange={changeFilter} />
        </div>
      ) : null}
      {shown.length ? (
        <div className="overflow-hidden border-y">
          {shown.map((story) => (
            <StoryRow key={story.id} story={story} />
          ))}
        </div>
      ) : (
        <EmptyState
          title={
            filter === "published"
              ? "Todavía no publicaste historias"
              : filter === "discarded"
                ? "No tenés historias descartadas"
                : "No tenés historias por publicar"
          }
          icon={<Smartphone aria-hidden="true" />}
        >
          {stories.data.length
            ? null
            : "Las historias que armes en la compu o con Claude aparecen acá para publicarlas desde el celu."}
        </EmptyState>
      )}
    </>
  );
}
