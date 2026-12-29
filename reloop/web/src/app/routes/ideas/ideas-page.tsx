/**
 * Ideas (`/ideas`): where the person keeps the ideas they tell Claude (content, videos, audience) or write here, to come
 * back to them. Above, one box to write or dictate one (⌃ Control); below, the list as rows, the ones to do first (the
 * done and discarded ones have their own filter, so they never hide the new ones). What the box saves is raw: Claude
 * atento organizes it (`tools/ideas.py organize`) and, while some idea is raw, the page asks Reloop again every few
 * seconds, so it shows up organized by itself. Ideas Claude saves show up when the person comes back to the tab.
 *
 * Each organized idea has its conversation with Faro (✨, `DocumentChat`) at the bottom of the page: the person writes or
 * dictates what to change and Faro edits the idea and answers (`ideas.py reply`); while a message waits, the list is
 * asked again the same way.
 *
 * The status and deleting change the list at once and go back if Reloop refuses; a new idea, an edit and a message wait
 * for Reloop (it cleans the texts), with the button saying so.
 */
import { useLocation } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lightbulb } from "lucide-react";
import { cn } from "cn";
import { providerOf } from "../../../comun/assistant-provider.ts";
import { newContentId } from "../../../comun/content-id.ts";
import { useConfirm } from "../../../ui/confirm-dialog.tsx";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { Skeleton } from "../../../ui/skeleton.tsx";
import { SegmentedControl } from "../../../ui/tabs.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { ApiError } from "../../api/api-client.ts";
import type { ProposalRequest } from "../../history/creative-paths.tsx";
import { DocumentHistoryDialog } from "../../history/document-history-dialog.tsx";
import { historyLabel, pendingProposals } from "../../history/history-model.ts";
import { historyKeys, historyQuery } from "../../history/history-queries.ts";
import { activeThread, readDraft, readActiveIdea, saveActiveIdea } from "../../document-chat/chat-draft.ts";
import { CHAT_TEXTS, DocumentChat } from "../../document-chat/document-chat.tsx";
import { useReadingPosition } from "../../document-chat/use-reading-position.ts";
import { useApi } from "../../api/api-context.tsx";
import { ideaKeys, ideaListQuery, type Idea, type IdeaChanges, type IdeaDraft } from "../../api/queries/ideas.ts";
import { scriptListQuery } from "../../api/queries/scripts.ts";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { IdeaRow, ideaChatId, ideaRowId, ideaVersionsId } from "./idea-row.tsx";
import {
  IDEA_FILTERS,
  countInFilter,
  hasIdeasWaitingForClaude,
  ideaRelations,
  ideaName,
  isRawIdea,
  ideaVersion,
  ideasInFilter,
  rawIdeaMark,
  type IdeaFilter,
} from "./ideas-model.ts";
import { NewIdeaBox } from "./new-idea-box.tsx";

const PAGE_TITLE = "Ideas | Reloop";
const CHAT_BOX_ID = "idea-chat-message";
/** How often the list is asked again while some idea waits for Claude atento (raw, or a message not answered). */
const WAITING_IDEAS_POLL_MS = 3000;
/** How long a row stays highlighted after a relation took the person to it. */
const HIGHLIGHT_MS = 2500;
/** What the list says when the filter has none (and there are ideas in others). */
const EMPTY_FILTER_TEXT: Record<IdeaFilter, string> = {
  active: "No te queda ninguna por hacer: mirá las hechas o anotá una nueva.",
  done: "Todavía no marcaste ninguna como hecha.",
  discarded: "No descartaste ninguna.",
  all: "No hay ideas.",
};

/** A change of one idea, with what the list had before (to go back when Reloop refuses). */
interface IdeaChange {
  id: string;
  changes: IdeaChanges;
}

/**
 * The page.
 *
 * @returns Ideas with the shared sidebar.
 */
export function IdeasPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [filter, setFilter] = useState<IdeaFilter>("active");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [chatId, setChatId] = useState(readActiveIdea);
  /** The person has just asked to write, so the box takes the keyboard. */
  const [writing, setWriting] = useState(false);
  const [versionsId, setVersionsId] = useState<string | null>(null);
  /** The proposal the versions open on. */
  const [openProposal, setOpenProposal] = useState<string | null>(null);
  /** The version they open on, when it is not the last one. */
  const [openRevision, setOpenRevision] = useState<number | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [newIdea, setNewIdea] = useState("");
  const list = useQuery({
    ...ideaListQuery(api),
    refetchInterval: (query) => (hasIdeasWaitingForClaude(query.state.data ?? []) ? WAITING_IDEAS_POLL_MS : false),
  });
  const response = useAttentiveResponse();
  const rawMark = rawIdeaMark(response);
  // the scripts made from each idea («Guion: …»): until they arrive nothing says an idea has none nor offers «Crear
  // guion» (null), and the ideas show anyway
  const scriptList = useQuery(scriptListQuery(api));
  const scripts = scriptList.data?.guiones ?? null;

  useEffect(() => {
    document.title = PAGE_TITLE;
  }, []);

  const selectedId = useLocation({ select: (location) => location.hash.replace(/^#?idea-/, "") });
  const requested = list.data?.find((idea) => idea.id === selectedId)?.id;
  // a link to an idea decides where the page is
  useReadingPosition("ideas", list.data && !selectedId ? "list" : null);
  useEffect(() => {
    if (!requested) return;
    setFilter("all");
    setHighlightId(requested);
  }, [requested]);

  // a relation took the person to an idea: it comes into view, highlighted for a moment
  useEffect(() => {
    if (!highlightId) return;
    document.getElementById(ideaRowId(highlightId))?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    const timer = setTimeout(() => setHighlightId(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlightId]);

  const setIdeas = (change: (ideas: Idea[]) => Idea[]) =>
    queryClient.setQueryData<Idea[]>(ideaKeys.list, (ideas) => change(ideas ?? []));
  const replaceIdea = (saved: Idea) => setIdeas((ideas) => ideas.map((idea) => (idea.id === saved.id ? saved : idea)));
  /** Stops a refetch in flight (it would bring the list from before) and keeps the list to go back to. */
  async function holdList(): Promise<Idea[] | undefined> {
    await queryClient.cancelQueries({ queryKey: ideaKeys.list });
    return queryClient.getQueryData<Idea[]>(ideaKeys.list);
  }
  const refreshList = () => void queryClient.invalidateQueries({ queryKey: ideaKeys.list });

  const create = useMutation({
    mutationKey: ["ideas", "create"],
    mutationFn: (raw: string) => api.call(api.rpc.api.ideas.$post({ json: { raw } })),
    onSuccess: (idea) => {
      setIdeas((ideas) => [idea, ...ideas.filter((one) => one.id !== idea.id)]);
      setNewIdea("");
      if (filter !== "active" && filter !== "all") setFilter("active");
    },
    onError: (error) => notify.error(`No se pudo guardar la idea: ${reasonForPerson(error)}`),
  });

  const edit = useMutation({
    mutationKey: ["ideas", "edit"],
    mutationFn: ({ id, changes }: IdeaChange) =>
      api.call(api.rpc.api.ideas[":id"].$patch({ param: { id }, json: changes })),
    onSuccess: replaceIdea,
  });

  const changeStatus = useMutation({
    mutationKey: ["ideas", "status"],
    mutationFn: ({ id, changes }: IdeaChange) =>
      api.call(api.rpc.api.ideas[":id"].$patch({ param: { id }, json: changes })),
    onMutate: async ({ id, changes }) => {
      const before = await holdList();
      setIdeas((ideas) => ideas.map((idea) => (idea.id === id ? { ...idea, ...changes } : idea)));
      return { before };
    },
    onSuccess: replaceIdea,
    onError: (error, _change, context) => {
      if (context?.before) queryClient.setQueryData(ideaKeys.list, context.before);
      notify.error(`No se pudo cambiar el estado: ${reasonForPerson(error)}`);
    },
    onSettled: refreshList,
  });

  const messagesRoute = api.rpc.api.ideas[":id"].messages;
  /** What Reloop answers is newer than any list already on its way. */
  async function talked(answer: Promise<Idea>): Promise<void> {
    const saved = await answer;
    await queryClient.cancelQueries({ queryKey: ideaKeys.list });
    replaceIdea(saved);
  }

  /** «Pedir otra» from the versions of an idea: the conversation opens with what was asked. */
  async function askFromVersions(idea: Idea, text: string, source?: ProposalRequest): Promise<boolean> {
    if (!response) {
      notify.error(CHAT_TEXTS.unknown);
      return false;
    }
    try {
      const mode = source ? ("explore" as const) : ("edit" as const);
      const json = {
        ...activeThread(readDraft({ kind: "ideas", id: idea.id }), idea.messages),
        id: newContentId(),
        text,
        mode,
        provider: providerOf(response),
        ...source,
      };
      await talked(api.call(messagesRoute.$post({ param: { id: idea.id }, json })));
    } catch (sendError) {
      notify.error(`No se pudo mandar el mensaje: ${reasonForPerson(sendError)}`);
      return false;
    }
    setChat(idea.id);
    return true;
  }

  function setChat(id: string | null): void {
    setChatId(id);
    saveActiveIdea(id);
  }

  function openChat(id: string): void {
    setWriting(true);
    setChat(id);
    if (id === chatId) document.getElementById(CHAT_BOX_ID)?.focus();
  }

  function openVersions(id: string, proposal: string | null = null, revision: number | null = null): void {
    setOpenProposal(proposal);
    setOpenRevision(revision);
    setVersionsId(id);
  }

  /** Back to the button that opened it. */
  function closeChat(id: string): void {
    setChat(null);
    document.getElementById(ideaChatId(id))?.focus();
  }

  const unlink = useMutation({
    mutationKey: ["ideas", "unlink"],
    mutationFn: ({ id, other }: { id: string; other: string }) =>
      api.call(api.rpc.api.ideas[":id"].links[":other"].$delete({ param: { id, other } })),
    onSuccess: ({ ideas: saved }) => queryClient.setQueryData(ideaKeys.list, saved),
    onError: (error) => notify.error(`No se pudo quitar la relación: ${reasonForPerson(error)}`),
  });

  /** Takes the person to another idea, showing every idea when the filter hides it. */
  function goTo(id: string): void {
    const target = ideas.find((idea) => idea.id === id);
    if (target && !ideasInFilter([target], filter).length) setFilter("all");
    setHighlightId(id);
  }

  const remove = useMutation({
    mutationKey: ["ideas", "delete"],
    mutationFn: (id: string) => api.call(api.rpc.api.ideas[":id"].$delete({ param: { id } })),
    onMutate: async (id) => {
      const before = await holdList();
      setIdeas((ideas) => ideas.filter((idea) => idea.id !== id));
      return { before };
    },
    onSuccess: () => notify.info("Borraste la idea."),
    onError: (error, _id, context) => {
      if (context?.before) queryClient.setQueryData(ideaKeys.list, context.before);
      notify.error(`No se pudo borrar la idea: ${reasonForPerson(error)}`);
    },
    onSettled: refreshList,
  });

  async function saveEdit(id: string, draft: IdeaDraft, version: string): Promise<string | null> {
    try {
      await edit.mutateAsync({ id, changes: { ...draft, version } });
    } catch (saveError) {
      notify.error(`No se pudo guardar el cambio: ${reasonForPerson(saveError)}`);
      if (!(saveError instanceof ApiError && saveError.status === 409)) return version;
      // the person was told and what the idea had is in its history: saving again goes over the text of now
      const { data } = await list.refetch();
      return ideaVersion(data?.find((idea) => idea.id === id));
    }
    setEditingId(null);
    return null;
  }

  async function deleteIdea(idea: Idea): Promise<void> {
    const confirmed = await confirm({
      title: `¿Borrar «${ideaName(idea)}»?`,
      description: "Se borra del todo: no va a una papelera.",
      confirmLabel: "Borrar",
    });
    if (confirmed) remove.mutate(idea.id);
  }

  const ideas = list.data ?? [];
  const shown = ideasInFilter(ideas, filter);
  const chatIdea = ideas.find((idea) => idea.id === chatId && !isRawIdea(idea)) ?? null;
  const versionsOf = ideas.find((idea) => idea.id === versionsId);
  const chatVersions = useQuery({
    ...historyQuery(api, { kind: "ideas", id: chatIdea?.id ?? "" }),
    enabled: !!chatIdea,
  });
  const chatText = chatIdea?.updatedAt;
  useEffect(() => {
    if (chatText) void queryClient.invalidateQueries({ queryKey: historyKeys.list({ kind: "ideas", id: chatId! }) });
  }, [queryClient, chatId, chatText]);

  return (
    <SidebarLayout
      sidebar={{ active: "ideas" }}
      header={<span className="text-xs font-medium text-muted-foreground">Ideas</span>}
    >
      <main className="mx-auto flex min-h-[calc(100svh-61px)] max-w-[760px] flex-col px-4 pt-[30px] sm:px-6 sm:pt-11">
        <h1 className="mt-1 display-title text-[40px] leading-none sm:text-5xl">Tus ideas</h1>

        <NewIdeaBox
          value={newIdea}
          onChange={setNewIdea}
          saving={create.isPending}
          onSave={() => create.mutate(newIdea)}
          controlKey={!chatIdea && !versionsOf}
        />

        <section aria-label="Tus ideas" className={cn("mt-10", chatIdea ? "pb-6" : "pb-16")}>
          {/* a failed refetch keeps the last list on screen, under the notice */}
          {list.isError ? (
            <div className="mb-6">
              <ApiErrorNotice
                title="No se pudieron traer tus ideas."
                error={list.error}
                onRetry={() => void list.refetch()}
              />
            </div>
          ) : null}
          {/* a failed refresh keeps the scripts it had, under the notice; with the ideas failing too (Reloop off) one notice is enough */}
          {scriptList.isError && !list.isError ? (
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
              <div aria-busy="true" aria-label="Cargando tus ideas" className="flex flex-col gap-6">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            )
          ) : !ideas.length ? (
            <EmptyState title="Todavía no anotaste ideas" icon={<Lightbulb />} className="mx-auto max-w-[360px] py-6" />
          ) : (
            <>
              <SegmentedControl
                label="Qué ideas ver"
                value={filter}
                onValueChange={setFilter}
                fill
                options={IDEA_FILTERS.map((option) => ({
                  value: option.value,
                  label: (
                    <>
                      {option.label}
                      <span className="text-muted-foreground tabular-nums">{countInFilter(ideas, option.value)}</span>
                    </>
                  ),
                }))}
              />
              {shown.length ? (
                <ul aria-label="Tus ideas" className="mt-2">
                  {shown.map((idea) => (
                    <IdeaRow
                      key={idea.id}
                      idea={idea}
                      relations={ideaRelations(idea, ideas)}
                      scripts={scripts && scripts.filter((script) => script.idea_id === idea.id)}
                      rawMark={rawMark}
                      editing={editingId === idea.id}
                      highlighted={highlightId === idea.id}
                      onGoTo={goTo}
                      onUnlink={(other) => unlink.mutate({ id: idea.id, other: other.id })}
                      onEdit={() => setEditingId(idea.id)}
                      onChat={() => openChat(idea.id)}
                      onVersions={(revision) => openVersions(idea.id, null, revision)}
                      onCancelEdit={() => setEditingId(null)}
                      onSave={(draft, version) => saveEdit(idea.id, draft, version)}
                      onStatusChange={(status) => changeStatus.mutate({ id: idea.id, changes: { status } })}
                      onDelete={() => void deleteIdea(idea)}
                    />
                  ))}
                </ul>
              ) : (
                <p className="mt-6 text-[15px] text-muted-foreground">{EMPTY_FILTER_TEXT[filter]}</p>
              )}
            </>
          )}
        </section>
        {versionsOf ? (
          <DocumentHistoryDialog
            open
            onOpenChange={(open) => setVersionsId(open ? versionsOf.id : null)}
            proposal={openProposal}
            revision={openRevision}
            target={{ kind: "ideas", id: versionsOf.id }}
            documentName={ideaName(versionsOf)}
            approved={false}
            openerId={ideaVersionsId(versionsOf.id)}
            onChanged={async () => {
              await list.refetch();
            }}
            {...(isRawIdea(versionsOf)
              ? {}
              : {
                  onAsk: (request: string) => askFromVersions(versionsOf, request),
                  onVariant: (request: string, source: ProposalRequest) => askFromVersions(versionsOf, request, source),
                })}
          />
        ) : null}
        {chatIdea ? (
          <DocumentChat
            key={chatIdea.id}
            document={{ kind: "ideas", id: chatIdea.id }}
            title={chatIdea.title}
            version={historyLabel(chatVersions.data)}
            regionId={ideaRowId(chatIdea.id)}
            openText={{ stamp: ideaVersion(chatIdea), stored: { title: chatIdea.title, body: chatIdea.body } }}
            content={{ title: chatIdea.title, body: chatIdea.body }}
            proposals={{
              pending: pendingProposals(chatVersions),
              onOpen: (proposal) => openVersions(chatIdea.id, proposal),
              onVersion: (revision) => openVersions(chatIdea.id, null, revision),
              onVersions: () => openVersions(chatIdea.id),
            }}
            messages={chatIdea.messages}
            controlKey={!versionsOf}
            autoFocus={writing}
            boxId={CHAT_BOX_ID}
            onClose={() => closeChat(chatIdea.id)}
            actions={{
              send: (json) => talked(api.call(messagesRoute.$post({ param: { id: chatIdea.id }, json }))),
              cancel: (thread) =>
                talked(
                  api.call(messagesRoute.cancel.$post({ query: thread ? { thread } : {}, param: { id: chatIdea.id } })),
                ),
              askAgain: (provider, thread) =>
                talked(
                  api.call(
                    messagesRoute.retry.$post({
                      query: thread ? { thread } : {},
                      param: { id: chatIdea.id },
                      json: { provider },
                    }),
                  ),
                ),
              refresh: refreshList,
            }}
          />
        ) : null}
      </main>
    </SidebarLayout>
  );
}
