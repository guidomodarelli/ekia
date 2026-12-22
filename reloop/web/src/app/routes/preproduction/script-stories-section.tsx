/**
 * «Historias para acompañarlo», the last tab of an open script: the Instagram story sequences that go
 * with the video (the stories whose `scriptId` is the script's: the script keeps nothing about them). Each one shows its
 * title, group, kind and status and, folded until asked for, its screens to read (what is seen, the text with «Copiar
 * texto», the sticker and the file); editing is on Historias (`/stories?open=<id>`). From here the person can create a story already linked to the script
 * or ask Claude for them (`useClaudeRequest`: its proposals and the answer stay here). With no stories the section is one line and the two buttons; while the list loads it
 * says so, and a list that did not load is an error with «Probar de nuevo», never an empty list.
 */
import { useMutation, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Pencil, Plus, Sparkles } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { Skeleton } from "../../../ui/skeleton.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import { storiesKeys, type Story } from "../../api/queries/stories.ts";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { copyText } from "../../lib/share.ts";
import { useClaudeRequest } from "../production/use-claude-request.tsx";
import {
  NEW_STORY_FIRST_SCREEN,
  NEW_STORY_TITLE,
  STORY_STATUS_TONES,
  frameClipboardText,
  newFrame,
  newFrameId,
  storiesRequest,
  storyKindLabel,
  storyPurposeLabel,
  storyStatusLabel,
} from "../stories/stories-model.ts";
import { StoryFrameView } from "../stories/story-frame-view.tsx";
import { StoryMediaLinks } from "../stories/story-media.tsx";
import { plainTextOf } from "./script-text.ts";

const COPIED_TEXT = "Texto copiado.";
const COPIED_TEXT_MS = 3000;
const COPY_TEXT_REFUSED = "No se pudo copiar el texto: el navegador no dejó usar el portapapeles.";

/** Copies a screen's text and says whether it could. */
async function copyFrameText(text: string): Promise<void> {
  if (await copyText(text)) notify.info(COPIED_TEXT, COPIED_TEXT_MS);
  else notify.error(COPY_TEXT_REFUSED);
}

/**
 * One story of the script: its line and its screens.
 *
 * @param props the story.
 * @returns the article.
 */
function ScriptStory({ story }: { story: Story }) {
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const meta = [storyPurposeLabel(story.purpose), storyKindLabel(story.kind)].filter(Boolean);
  return (
    <article
      aria-labelledby={headingId}
      className="mt-6 border-t border-border pt-4 first:mt-0 first:border-t-0 first:pt-0"
    >
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <h4 id={headingId} className="m-0 text-[16px] leading-snug font-medium [overflow-wrap:anywhere]">
            {story.title}
          </h4>
          <p className="m-0 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
            <StatusBadge tone={STORY_STATUS_TONES[story.status] ?? "none"}>
              {storyStatusLabel(story.status)}
            </StatusBadge>
            {meta.map((part) => (
              <span key={part}>{part}</span>
            ))}
            <span>
              {story.frames.length} {story.frames.length === 1 ? "pantalla" : "pantallas"}
            </span>
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/stories" search={{ open: story.id }} aria-label={`Abrir «${story.title}» en Historias`}>
            <Pencil aria-hidden="true" />
            Abrir y editar
          </Link>
        </Button>
      </div>
      <Collapsible
        label={
          <span>
            Ver {story.frames.length === 1 ? "la pantalla" : "las pantallas"}{" "}
            <span className="sr-only">de «{story.title}»</span>
          </span>
        }
        open={open}
        onOpenChange={setOpen}
        className="mt-1"
      >
        <ol aria-label={`Pantallas de «${story.title}»`} className="m-0 mt-1 list-none p-0">
          {story.frames.map((frame, index) => (
            <StoryFrameView
              key={frame.id}
              storyId={story.id}
              frame={frame}
              position={index + 1}
              onCopyText={() => void copyFrameText(frameClipboardText(frame))}
              fileActions={
                frame.media ? <StoryMediaLinks storyId={story.id} position={index + 1} media={frame.media} /> : null
              }
            />
          ))}
        </ol>
      </Collapsible>
    </article>
  );
}

/**
 * The section.
 *
 * @param props the script's id and title, its stories as the editor reads them (`storiesOfScriptQuery`) and whether
 *   Reloop is on.
 * @returns the section.
 */
export function ScriptStoriesSection({
  scriptId,
  scriptTitle,
  stories,
  online,
}: {
  scriptId: string;
  scriptTitle: string;
  stories: UseQueryResult<Story[]>;
  online: boolean;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const headingId = useId();
  const claude = useClaudeRequest({
    kind: "stories",
    resource: `script:${scriptId}`,
    onDone: () => void queryClient.invalidateQueries({ queryKey: storiesKeys.all }),
  });
  const create = useMutation({
    mutationKey: ["stories", "create-for-script"],
    mutationFn: () =>
      api.call(
        api.rpc.api.stories.$post({
          json: { title: NEW_STORY_TITLE, scriptId, frames: [newFrame(newFrameId(), NEW_STORY_FIRST_SCREEN)] },
        }),
      ),
  });

  async function createStory(): Promise<void> {
    try {
      const created = await create.mutateAsync();
      await queryClient.invalidateQueries({ queryKey: storiesKeys.all });
      await navigate({ to: "/stories", search: { open: created.id } });
    } catch (createError) {
      console.error(`ScriptStoriesSection:createStory no se pudo crear la historia del guion ${scriptId}`, createError);
      notify.error(`No se pudo crear la historia: ${reasonForPerson(createError)}`);
    }
  }

  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className="sr-only">
        Historias para acompañarlo
      </h3>
      {stories.isPending ? (
        <div aria-busy="true" aria-label="Cargando las historias del guion" className="mt-3 flex flex-col gap-3">
          <Skeleton className="h-10 w-full" />
        </div>
      ) : (
        <>
          {/* a refresh that fails keeps the stories that were on screen, with the error above them */}
          {stories.isError ? (
            <div className="mt-3">
              <ApiErrorNotice
                title="No se pudieron traer las historias del guion."
                error={stories.error}
                onRetry={() => void stories.refetch()}
              />
            </div>
          ) : null}
          {stories.data?.length ? (
            <div>
              {stories.data.map((story) => (
                <ScriptStory key={story.id} story={story} />
              ))}
            </div>
          ) : stories.isError ? null : (
            <p className="mt-2 mb-0 text-[15px] text-muted-foreground">Todavía no hay historias para este guion.</p>
          )}
        </>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" disabled={!online || create.isPending} onClick={() => void createStory()}>
          <Plus aria-hidden />
          Crear una historia para este guion
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!online || claude.sending}
          onClick={() =>
            void claude.send(
              storiesRequest({ topic: "", purpose: "", script: { id: scriptId, title: plainTextOf(scriptTitle) } }),
            )
          }
        >
          <Sparkles aria-hidden="true" />
          Pedirle historias a Claude
        </Button>
      </div>
      {claude.status}
    </section>
  );
}
