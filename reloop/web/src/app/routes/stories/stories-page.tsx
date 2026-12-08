/**
 * Historias (`/stories`): short sequences of screens for Instagram stories. Above, «Nueva historia» (one to fill in by
 * hand) and «Pedile ideas a Claude» (the request is copied for Claude's chat; Claude saves the sequences with
 * `tools/stories.py` and they show up here by itself). Below, the list as rows, filtered by what is left to publish, the
 * published and the discarded; a row opens the story to correct its screens, upload their photos and videos and, once
 * published or discarded, write what happened (Claude reads that before proposing others).
 *
 * A story Claude saves shows up when the person comes back to the tab, and every few seconds while a request waits. A
 * deleted story goes to the trash for 7 days, with «Deshacer». The saving of each story is `useStoryEditor`.
 */
import { useEffect, useEffectEvent, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Lightbulb, Plus, Smartphone } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { Skeleton } from "../../../ui/skeleton.tsx";
import { SegmentedControl } from "../../../ui/tabs.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import { scriptListQuery, type ScriptSummary } from "../../api/queries/scripts.ts";
import { storiesKeys, storiesListQuery, storyQuery, type Story, type StoryChanges } from "../../api/queries/stories.ts";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { copyText } from "../../lib/share.ts";
import { putStoryInCaches } from "./story-cache.ts";
import { StoryEditor } from "./story-editor.tsx";
import { StoryRequestBox, type StoriesAsk } from "./story-request-box.tsx";
import { StoryRow } from "./story-row.tsx";
import {
  NEW_STORY_FIRST_SCREEN,
  NEW_STORY_TITLE,
  STORY_FILTERS,
  WEEK_GUIDE,
  countsByFilter,
  newFrame,
  newFrameId,
  storiesInGroups,
  storiesRequest,
  type StoryFilter,
  type StoryGroup,
} from "./stories-model.ts";

const PAGE_TITLE = "Historias | Reloop";
/** While a request waits for Claude, the list is asked again this often. */
const WAITING_POLL_MS = 5000;
/** A story saved up to this long before the request still counts as the answer (clocks differ a little). */
const REQUEST_CLOCK_SLACK_MS = 2000;
const WAITING_NOTICE = "Pegalo en el chat de Claude. Las historias aparecen acá solas cuando las guarde.";
const COPIED_FOR_CLAUDE = "Copiado: pegalo en el chat de Claude. Las historias aparecen acá solas.";
const COPY_REFUSED = "No se pudo copiar el pedido: el navegador no dejó usar el portapapeles. Probá de nuevo.";
const NOTICE_MS = 5000;
const DELETED_NOTICE = "Borraste la historia. Se elimina del todo en 7 días.";

/**
 * The page.
 *
 * @returns Historias with the shared sidebar.
 */
export function StoriesPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const [requestedAt, setRequestedAt] = useState(0);
  const [filter, setFilter] = useState<StoryFilter>("pending");
  const navigate = useNavigate();
  // the address says which story is open: opening one puts it there, going back takes it out, and the browser's back,
  // a link and a reload all see the same thing
  const openId = useSearch({ from: "/stories", select: (search) => search.open ?? null });
  const openStory = (id: string) => void navigate({ to: "/stories", search: { open: id } });
  const closeStory = (options: { replace?: boolean; ignoreBlocker?: boolean } = {}) =>
    void navigate({ to: "/stories", search: {}, ...options });
  const waiting = requestedAt > 0;
  const list = useQuery({
    ...storiesListQuery(api),
    refetchInterval: waiting ? WAITING_POLL_MS : false,
  });
  // the scripts that go with the stories: until they arrive nothing is said about them (null)
  const scriptList = useQuery(scriptListQuery(api));
  const scripts = scriptList.data?.guiones ?? null;
  const online = !list.isError;
  const stories = list.data ?? [];

  useEffect(() => {
    document.title = PAGE_TITLE;
  }, []);

  // opening a story (or going back to the list) starts at the top, not where the list was scrolled to
  useEffect(() => {
    if (typeof window.scrollTo === "function") window.scrollTo({ top: 0 });
  }, [openId]);

  // the story Claude saved after the request: the wait is over
  const onListData = useEffectEvent((all: Story[]) => {
    if (!requestedAt) return;
    const fresh = all.find((one) => Date.parse(one.createdAt) > requestedAt - REQUEST_CLOCK_SLACK_MS);
    if (!fresh) return;
    setRequestedAt(0);
    notify.info(`Claude guardó «${fresh.title}».`, NOTICE_MS);
  });
  useEffect(() => {
    if (list.data) onListData(list.data);
  }, [list.data]);

  const save = useMutation({
    mutationKey: ["stories", "save"],
    mutationFn: ({ id, changes }: { id: string; changes: StoryChanges }) =>
      api.call(api.rpc.api.stories[":id"].$patch({ param: { id }, json: changes })),
  });
  const create = useMutation({
    mutationKey: ["stories", "create"],
    mutationFn: () =>
      api.call(
        api.rpc.api.stories.$post({
          json: { title: NEW_STORY_TITLE, frames: [newFrame(newFrameId(), NEW_STORY_FIRST_SCREEN)] },
        }),
      ),
  });
  const remove = useMutation({
    mutationKey: ["stories", "delete"],
    mutationFn: (id: string) => api.call(api.rpc.api.stories[":id"].$delete({ param: { id } })),
  });
  const restore = useMutation({
    mutationKey: ["stories", "restore"],
    mutationFn: (id: string) => api.call(api.rpc.api.stories[":id"].restore.$post({ param: { id } })),
  });

  /** A story came from Reloop: the list takes it unless it already has a newer one. */
  function takeStory(saved: Story): void {
    putStoryInCaches(queryClient, saved);
  }

  async function ask(input: StoriesAsk): Promise<boolean> {
    if (!(await copyText(storiesRequest(input)))) {
      notify.error(COPY_REFUSED);
      return false;
    }
    notify.info(COPIED_FOR_CLAUDE, NOTICE_MS);
    setRequestedAt(Date.now());
    return true;
  }

  async function createStory(): Promise<void> {
    try {
      const created = await create.mutateAsync();
      queryClient.setQueryData<Story[]>(storiesKeys.list, (current) => [created, ...(current ?? [])]);
      setFilter("pending");
      openStory(created.id);
    } catch (createError) {
      console.error("StoriesPage:createStory no se pudo crear la historia", createError);
      notify.error(`No se pudo crear la historia: ${reasonForPerson(createError)}`);
    }
  }

  async function deleteStory(target: Story): Promise<void> {
    let deleted = false;
    try {
      await remove.mutateAsync(target.id);
      deleted = true;
      // the story is gone: there is nothing left to lose, so leaving does not ask about what was half written
      closeStory({ replace: true, ignoreBlocker: true });
    } catch (deleteError) {
      notify.error(`No se pudo borrar la historia: ${reasonForPerson(deleteError)}`);
    }
    await queryClient.invalidateQueries({ queryKey: storiesKeys.list });
    if (deleted) notify.undoable(DELETED_NOTICE, () => restoreStory(target.id));
  }

  async function restoreStory(id: string): Promise<void> {
    try {
      await restore.mutateAsync(id);
    } catch (restoreError) {
      notify.error(`No se pudo recuperar la historia: ${reasonForPerson(restoreError)}`);
    }
    await queryClient.invalidateQueries({ queryKey: storiesKeys.list });
  }

  const scriptOf = (story: Story) =>
    story.scriptId && scripts ? (scripts.find((one) => one.id === story.scriptId) ?? null) : null;
  const scriptMissing = (story: Story) => !!story.scriptId && !!scripts && !scriptOf(story);
  const open = openId ? (stories.find((one) => one.id === openId) ?? null) : null;
  const groups = storiesInGroups(stories, filter);
  const counts = countsByFilter(stories);

  return (
    <SidebarLayout
      sidebar={{ active: "stories" }}
      header={<span className="text-xs font-medium text-muted-foreground">Historias</span>}
    >
      <main className="mx-auto flex min-h-[calc(100svh-61px)] max-w-[760px] flex-col px-4 pt-[30px] pb-16 sm:px-6 sm:pt-11">
        {/* a failed refetch keeps the last list on screen, under the notice */}
        {open ? (
          <>
            {list.isError ? (
              <div className="mb-4">
                <ApiErrorNotice
                  title="No se pudieron traer tus historias."
                  error={list.error}
                  onRetry={() => void list.refetch()}
                />
              </div>
            ) : null}
            <StoryEditor
              key={open.id}
              story={open}
              script={scriptOf(open)}
              scriptMissing={scriptMissing(open)}
              online={online}
              send={(id, changes) => save.mutateAsync({ id, changes })}
              fetchCurrent={(id) => queryClient.fetchQuery({ ...storyQuery(api, id), staleTime: 0 })}
              onStory={takeStory}
              onBack={() => closeStory()}
              onDelete={() => deleteStory(open)}
            />
          </>
        ) : (
          <>
            <h1 className="mt-1 font-serif text-[40px] leading-none tracking-[-0.01em] sm:text-5xl">Tus historias</h1>
            <p className="mt-2.5 text-[15px] leading-[1.55] text-muted-foreground">
              Secuencias cortas de pantallas para las historias de Instagram. Armalas a mano o pedile ideas a Claude,
              subí las fotos y los videos de cada pantalla y, cuando las publiques, anotá cómo te fue.
            </p>

            <div className="mt-6">
              <Button disabled={!online || create.isPending} onClick={() => void createStory()}>
                <Plus aria-hidden />
                Nueva historia
              </Button>
            </div>

            <StoryRequestBox online={online} notice={waiting ? WAITING_NOTICE : ""} onAsk={ask} />

            <WeekGuide />

            <div className="mt-8">
              {list.isError ? (
                <div className="mb-6">
                  <ApiErrorNotice
                    title="No se pudieron traer tus historias."
                    error={list.error}
                    onRetry={() => void list.refetch()}
                  />
                </div>
              ) : null}
              {scriptList.isError ? (
                <div className="mb-6">
                  <ApiErrorNotice
                    title="No se pudieron traer tus guiones."
                    error={scriptList.error}
                    onRetry={() => void scriptList.refetch()}
                  />
                </div>
              ) : null}
              {list.data === undefined ? (
                list.isError ? null : (
                  <div aria-busy="true" aria-label="Cargando tus historias" className="flex flex-col gap-6">
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                )
              ) : !stories.length ? (
                <EmptyState
                  title="Todavía no tenés historias"
                  icon={<Smartphone />}
                  className="mx-auto max-w-[360px] py-6"
                >
                  Armá la primera con «Nueva historia» o pedile ideas a Claude arriba: las ves acá.
                </EmptyState>
              ) : (
                <>
                  <SegmentedControl
                    label="Qué historias ver"
                    value={filter}
                    onValueChange={setFilter}
                    fill
                    options={STORY_FILTERS.map((option) => ({
                      value: option.value,
                      label: (
                        <>
                          {option.label}
                          <span className="text-muted-foreground tabular-nums">{counts[option.value]}</span>
                        </>
                      ),
                    }))}
                  />
                  {groups.map((group) => (
                    <StoryGroupSection
                      key={group.purpose || "none"}
                      group={group}
                      online={online}
                      scriptOf={scriptOf}
                      scriptMissing={scriptMissing}
                      onOpen={openStory}
                      onAskIdeas={(purpose) => void ask({ topic: "", purpose })}
                    />
                  ))}
                </>
              )}
            </div>
          </>
        )}
      </main>
    </SidebarLayout>
  );
}

/** The week's guide, folded: what kind of story goes each day (a guide, not a rule; no dates). */
function WeekGuide() {
  return (
    <details className="mt-8 text-[14px]">
      <summary className="w-fit cursor-pointer text-[15px] font-medium">Cómo repartirlas en la semana</summary>
      <dl className="mt-3 grid max-w-[28rem] grid-cols-[6rem_1fr] gap-x-4 gap-y-1.5">
        {WEEK_GUIDE.map((entry) => (
          <div key={entry.day} className="contents">
            <dt className="text-muted-foreground">{entry.day}</dt>
            <dd className="m-0">{entry.plan}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[13px] text-muted-foreground">Es una guía, no una regla.</p>
    </details>
  );
}

/**
 * One group of the list: its name and what it is for, then its rows; an empty group stays short, with «Pedir ideas».
 *
 * @param props the group, whether Reloop is on, how to find each story's script, what to do on open and on «Pedir ideas».
 * @returns the section.
 */
function StoryGroupSection({
  group,
  online,
  scriptOf,
  scriptMissing,
  onOpen,
  onAskIdeas,
}: {
  group: StoryGroup;
  online: boolean;
  scriptOf: (story: Story) => ScriptSummary | null;
  scriptMissing: (story: Story) => boolean;
  onOpen: (id: string) => void;
  onAskIdeas: (purpose: string) => void;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="mt-8 first:mt-6">
      <h2 id={headingId} className="text-[19px] leading-tight font-medium">
        {group.label}
      </h2>
      <p className="mt-0.5 text-[13.5px] text-muted-foreground">{group.hint}</p>
      {group.stories.length ? (
        <ul aria-label={`Historias ${group.label}`} className="mt-1">
          {group.stories.map((story) => (
            <StoryRow
              key={story.id}
              story={story}
              script={scriptOf(story)}
              scriptMissing={scriptMissing(story)}
              onOpen={() => onOpen(story.id)}
            />
          ))}
        </ul>
      ) : (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[14px] text-muted-foreground">
          <span>Todavía no hay historias acá.</span>
          {group.purpose ? (
            <Button
              variant="outline"
              size="xs"
              disabled={!online}
              aria-label={`Pedir ideas de ${group.label}`}
              onClick={() => onAskIdeas(group.purpose)}
            >
              <Lightbulb aria-hidden />
              Pedir ideas
            </Button>
          ) : null}
        </p>
      )}
    </section>
  );
}
