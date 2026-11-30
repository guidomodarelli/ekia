/**
 * Ideas (`/ideas`): where the person keeps the ideas they tell Claude (content, videos, audience) or write here, to come
 * back to them. Above, the boxes to write one; below, the list as rows, the ones to do first (the done and discarded ones
 * have their own filter, so they never hide the new ones). Claude saves ideas with `tools/ideas.py`: they show up here
 * when the person comes back to the tab.
 *
 * The status and deleting change the list at once and go back if Reloop refuses; a new idea and an edit wait for Reloop
 * (it cleans the texts), with the button saying so.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lightbulb } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { useConfirm } from "../../../ui/confirm-dialog.tsx";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { Skeleton } from "../../../ui/skeleton.tsx";
import { SegmentedControl } from "../../../ui/tabs.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ideaKeys, ideaListQuery, type Idea, type IdeaChanges, type IdeaDraft } from "../../api/queries/ideas.ts";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { EMPTY_IDEA_FIELDS, IdeaFields, draftOf, type IdeaFieldsValue } from "./idea-fields.tsx";
import { IdeaRow } from "./idea-row.tsx";
import { IDEA_FILTERS, countInFilter, ideasInFilter, type IdeaFilter } from "./ideas-model.ts";

const PAGE_TITLE = "Ideas | Reloop";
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
  const [newFields, setNewFields] = useState<IdeaFieldsValue>(EMPTY_IDEA_FIELDS);
  const list = useQuery(ideaListQuery(api));

  useEffect(() => {
    document.title = PAGE_TITLE;
  }, []);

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
    mutationFn: (draft: IdeaDraft) => api.call(api.rpc.api.ideas.$post({ json: draft })),
    onSuccess: (idea) => {
      setIdeas((ideas) => [idea, ...ideas.filter((one) => one.id !== idea.id)]);
      setNewFields(EMPTY_IDEA_FIELDS);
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

  async function saveEdit(id: string, draft: IdeaDraft): Promise<boolean> {
    try {
      await edit.mutateAsync({ id, changes: draft });
    } catch (saveError) {
      notify.error(`No se pudo guardar el cambio: ${reasonForPerson(saveError)}`);
      return false;
    }
    setEditingId(null);
    return true;
  }

  async function deleteIdea(idea: Idea): Promise<void> {
    const confirmed = await confirm({
      title: `¿Borrar «${idea.title}»?`,
      description: "Se borra del todo: no va a una papelera.",
      confirmLabel: "Borrar",
    });
    if (confirmed) remove.mutate(idea.id);
  }

  const newDraft = draftOf(newFields);
  const ideas = list.data ?? [];
  const shown = ideasInFilter(ideas, filter);

  return (
    <SidebarLayout
      sidebar={{ active: "ideas" }}
      header={<span className="text-xs font-medium text-muted-foreground">Ideas</span>}
    >
      <main className="mx-auto flex min-h-[calc(100svh-61px)] max-w-[760px] flex-col px-4 pt-[30px] pb-16 sm:px-6 sm:pt-11">
        <h1 className="mt-1 font-serif text-[40px] leading-none tracking-[-0.01em] sm:text-5xl">Tus ideas</h1>
        <p className="mt-2.5 text-[15px] leading-[1.55] text-muted-foreground">
          Anotá acá lo que se te ocurre para tu contenido, tus videos o tu público, o contáselo a Claude y pedile que la
          guarde. Quedan todas juntas para cuando quieras grabar.
        </p>

        <form
          aria-label="Nueva idea"
          className="mt-8"
          onSubmit={(event) => {
            event.preventDefault();
            if (newDraft.title && !create.isPending) create.mutate(newDraft);
          }}
        >
          <IdeaFields value={newFields} onChange={setNewFields} disabled={create.isPending}>
            <div className="flex justify-end">
              <Button type="submit" disabled={!newDraft.title || create.isPending}>
                {create.isPending ? "Guardando…" : "Guardar idea"}
              </Button>
            </div>
          </IdeaFields>
        </form>

        <section aria-label="Tus ideas" className="mt-10">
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
          {list.data === undefined ? (
            list.isError ? null : (
              <div aria-busy="true" aria-label="Cargando tus ideas" className="flex flex-col gap-6">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            )
          ) : !ideas.length ? (
            <EmptyState title="Todavía no anotaste ideas" icon={<Lightbulb />} className="mx-auto max-w-[360px] py-6">
              Escribí la primera arriba, o contásela a Claude y pedile «guardá esta idea».
            </EmptyState>
          ) : (
            <>
              <SegmentedControl
                label="Qué ideas ver"
                value={filter}
                onValueChange={setFilter}
                className="max-w-full flex-wrap"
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
                      editing={editingId === idea.id}
                      onEdit={() => setEditingId(idea.id)}
                      onCancelEdit={() => setEditingId(null)}
                      onSave={(draft) => saveEdit(idea.id, draft)}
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
      </main>
    </SidebarLayout>
  );
}
