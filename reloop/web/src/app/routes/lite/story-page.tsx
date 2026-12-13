/**
 * One story on the phone (`/lite/h/<id>`), where it is PUBLISHED: its screens in order, each with its photo or video, the
 * text with «Copiar texto» and «Guardar» / «Compartir» for the file, and at the bottom «Marcar como publicada». Once it is
 * published (or discarded) the person writes how many answered and what worked: Claude reads it before proposing others.
 * The screens are not edited here (that is on the computer, in Historias). A save Reloop does not take keeps what was
 * written, says so and sends it again on «Guardar de nuevo» (`useStoryEditor`), and leaving with something not saved asks
 * first (`useLeaveGuard`).
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useRef } from "react";
import { Button } from "../../../ui/button.tsx";
import { Notice } from "../../../ui/notice.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import { useApi } from "../../api/api-context.tsx";
import { storyQuery, type Feedback, type Story, type StoryChanges } from "../../api/queries/stories.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { useLeaveGuard } from "../../lib/use-leave-guard.ts";
import {
  STORY_STATUS_TONES,
  frameClipboardText,
  storyKindLabel,
  storyPurposeLabel,
  storyStatusLabel,
} from "../stories/stories-model.ts";
import { putStoryInCaches } from "../stories/story-cache.ts";
import { StoryFeedback } from "../stories/story-feedback.tsx";
import { StoryFrameView } from "../stories/story-frame-view.tsx";
import { useStoryEditor } from "../stories/use-story-editor.ts";
import { BackButton } from "./back-button.tsx";
import { BOTTOM_SAFE_AREA, TOP_BAR, TOP_BAR_TITLE } from "./lite-classes.ts";
import { isLayerOpen, useLiteUi } from "./lite-ui.tsx";
import { LoadingMascot } from "./loading-mascot.tsx";
import { PullToRefresh } from "./pull-to-refresh.tsx";
import { copyAndSay } from "./share.ts";
import { StoryFileActions } from "./story-file-actions.tsx";

/** The preview of a photo or video on the phone: as tall as the screen allows, never cut. */
const PREVIEW = "max-h-[55svh] w-full object-contain";

/**
 * The story screen.
 *
 * @param props the story's id.
 * @returns the screen.
 */
export function StoryPage({ id }: { id: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const story = useQuery(storyQuery(api, id));
  return (
    <section
      className="min-h-svh pt-[env(safe-area-inset-top,0px)] select-text"
      style={{ paddingBottom: `calc(120px + ${BOTTOM_SAFE_AREA})` }}
    >
      <header className={TOP_BAR}>
        <BackButton fallback="/lite/historias" />
        <h1 className={TOP_BAR_TITLE}>{story.data?.title ?? ""}</h1>
      </header>
      <PullToRefresh
        onRefresh={() => queryClient.refetchQueries({ queryKey: storyQuery(api, id).queryKey })}
        enabled={() => !isLayerOpen()}
      >
        {story.data ? (
          <>
            {story.isError ? (
              <div className="px-4">
                <ApiErrorNotice
                  title="No se pudo actualizar la historia."
                  error={story.error}
                  onRetry={() => void story.refetch()}
                />
              </div>
            ) : null}
            <StoryBody story={story.data} />
          </>
        ) : story.isPending ? (
          <LoadingMascot text="Abriendo la historia…" />
        ) : (
          <div className="px-4">
            <ApiErrorNotice
              title="No se pudo abrir la historia."
              error={story.error}
              onRetry={() => void story.refetch()}
            />
          </div>
        )}
      </PullToRefresh>
    </section>
  );
}

/**
 * The open story: what is on screen is the editor's draft, so a save that fails does not lose what the person did.
 *
 * @param props the story as Reloop has it now.
 * @returns the screens, the feedback and the publish button.
 */
function StoryBody({ story }: { story: Story }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const ui = useLiteUi();
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const editor = useStoryEditor({
    story,
    send: (id, changes: StoryChanges) => api.call(api.rpc.api.stories[":id"].$patch({ param: { id }, json: changes })),
    fetchCurrent: (id) => queryClient.fetchQuery({ ...storyQuery(api, id), staleTime: 0 }),
    onStory: (saved) => putStoryInCaches(queryClient, saved),
    sectionRef,
  });
  // «Volver», a link, the swipe back and closing the tab ask before losing a note that was not saved
  useLeaveGuard({ settled: editor.settled, hasUnsavedWork: editor.hasUnsavedWork });
  const { status, feedback } = editor.shown;
  const published = status === "published";
  const meta = [storyPurposeLabel(story.purpose), storyKindLabel(story.kind)].filter(Boolean);

  function saveFeedback(next: Feedback): void {
    const kept = editor.committed().feedback;
    if (next.replies === kept.replies && next.note === kept.note) editor.type({ feedback: kept });
    else editor.change({ feedback: next });
    editor.leftField();
  }

  return (
    <div ref={sectionRef}>
      <div className="px-[22px] pb-3">
        <h2 className="m-0 display-title text-[26px] leading-tight [overflow-wrap:anywhere]">{story.title}</h2>
        <p className="m-0 mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
          <StatusBadge tone={STORY_STATUS_TONES[status] ?? "none"}>{storyStatusLabel(status)}</StatusBadge>
          {meta.map((part) => (
            <span key={part}>{part}</span>
          ))}
          <span>
            {story.frames.length} {story.frames.length === 1 ? "pantalla" : "pantallas"}
          </span>
        </p>
        {story.why.trim() ? (
          <p className="m-0 mt-2 text-[14px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
            {story.why}
          </p>
        ) : null}
        {story.scriptId ? (
          <p className="m-0 mt-2 text-[14px]">
            <Link to="/lite/g/$id" params={{ id: story.scriptId }} className="font-medium text-primary">
              Ver el guion
            </Link>
          </p>
        ) : null}
      </div>
      {editor.unsaved ? (
        <div className="px-4 pb-3">
          <Notice
            tone="warning"
            title="Esto todavía no se guardó. Lo que escribiste sigue acá."
            action={
              <Button variant="outline" size="sm" onClick={() => editor.retry()}>
                Guardar de nuevo
              </Button>
            }
          />
        </div>
      ) : null}
      <ol aria-label={`Pantallas de «${story.title}»`} className="m-0 mx-4 list-none border-t border-border p-0">
        {story.frames.map((frame, index) => (
          <StoryFrameView
            key={frame.id}
            storyId={story.id}
            frame={frame}
            position={index + 1}
            previewClassName={PREVIEW}
            onCopyText={() => void copyAndSay(frameClipboardText(frame), ui, "Texto copiado")}
            fileActions={
              frame.media ? <StoryFileActions storyId={story.id} position={index + 1} media={frame.media} /> : null
            }
          />
        ))}
      </ol>
      {status === "published" || status === "discarded" ? (
        <div className="px-4">
          <StoryFeedback
            published={published}
            feedback={feedback}
            online
            onType={(next) => editor.type({ feedback: next })}
            onSave={saveFeedback}
          />
        </div>
      ) : null}
      <div
        className="fixed inset-x-0 bottom-0 z-(--layer-page-floating) flex flex-col gap-[9px] bg-linear-to-b from-background/0 to-background to-[26%] px-4 pt-[18px]"
        style={{ paddingBottom: BOTTOM_SAFE_AREA }}
      >
        {published ? (
          <Button variant="outline" size="lg" className="w-full" onClick={() => editor.change({ status: "ready" })}>
            Volver a «Por publicar»
          </Button>
        ) : (
          <Button size="lg" className="w-full" onClick={() => editor.change({ status: "published" })}>
            Marcar como publicada
          </Button>
        )}
      </div>
    </div>
  );
}
