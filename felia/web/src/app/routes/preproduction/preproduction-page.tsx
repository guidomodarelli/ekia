/**
 * Guiones (`/preproduction`): the person tells the idea (written or dictated) and the page copies the request for
 * Claude's chat, where the `preproduccion` skill writes the script (`tools/preproduction.py`). The new script opens by
 * itself as soon as Claude saves it (the page asks again every 5 s while it waits, and when the person comes back to
 * the tab). Below, «Tus guiones»; the open script is in the address (`#/g/<id>`, the same as the old page, which
 * `preproduction.py open` uses).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";
import { useLocation, useNavigate } from "@tanstack/solid-router";
import { Show, createEffect, createMemo, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ApiError } from "../../api/api-client.ts";
import { useApi } from "../../api/api-context.tsx";
import {
  scaleProjectsQuery,
  scriptKeys,
  scriptListQuery,
  scriptQuery,
  type Script,
  type ScriptEdit,
  type ScriptsAnswer,
  type TrashAnswer,
} from "../../api/queries/scripts.ts";
import { ApiErrorNotice, messageForPerson } from "../../components/api-error-notice.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { copyText } from "../../lib/share.ts";
import { createToaster } from "../library/toaster.tsx";
import { readPreference, savePreference } from "../lite/lite-storage.ts";
import { IdeaComposer } from "./idea-composer.tsx";
import { LengthSheet } from "./length-sheet.tsx";
import {
  DEFAULT_SECONDS,
  MAX_SECONDS,
  MIN_IDEA_WORDS,
  MIN_SECONDS,
  PREPRODUCTION_STORAGE_KEYS,
  RECONNECT_MS,
  REQUEST_CLOCK_SLACK_MS,
  VISIBLE_REFRESH_DELAY_MS,
  WAITING_POLL_MS,
} from "./preproduction-constants.ts";
import { MicrophoneIcon } from "./preproduction-icons.tsx";
import { ScriptEditor, scrollToScript } from "./script-editor.tsx";
import { ScriptBulkBar, ScriptList, createScriptSelection } from "./script-list.tsx";
import { DEFAULT_SPEECH_RATE, countWords, scriptRequest } from "./script-text.ts";
import styles from "./preproduction.module.css";

const PAGE_TITLE = "Guiones | Felia";
const OPEN_SCRIPT_HASH = /^\/g\/([\d-]+)$/;
const WAITING_NOTICE = "Pegalo en el chat de Claude. El guion aparece acá solo cuando lo guarda.";
const COPIED_FOR_CLAUDE = "Copiado: pegalo en el chat de Claude. Lo que escriba aparece acá solo.";
const COPIED_TOAST_MS = 5000;
const COPY_REFUSED = "No se pudo copiar el pedido: el navegador no dejó usar el portapapeles. Probá de nuevo.";
const LONG_TOAST_MS = 6000;

const clampSeconds = (seconds: number) => Math.max(MIN_SECONDS, Math.min(MAX_SECONDS, seconds));

/** A plain copy of what a query holds (its data is reactive: the editor works on its own copy). */
const copyOf = <T,>(data: T): T => JSON.parse(JSON.stringify(data)) as T;

/** Whether the person is typing in one of the script's lines (a refresh then does not replace them). */
const isEditingLine = () => !!(document.activeElement as HTMLElement | null)?.isContentEditable;

/**
 * The page.
 *
 * @returns Guiones with the shared sidebar.
 */
export function PreproductionPage(): JSX.Element {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { toaster, ToastHost } = createToaster();
  const selection = createScriptSelection();
  const hash = useLocation({ select: (location) => location.hash });
  const openId = createMemo(() => OPEN_SCRIPT_HASH.exec(hash() ?? "")?.[1] ?? null);

  let requestedAt = Number(readPreference(PREPRODUCTION_STORAGE_KEYS.requestedAt)) || 0;
  const [waiting, setWaiting] = createSignal(requestedAt > 0);
  const [idea, setIdea] = createSignal(readPreference(PREPRODUCTION_STORAGE_KEYS.idea) ?? "");
  const [notice, setNotice] = createSignal("");
  const [seconds, setSeconds] = createSignal(
    clampSeconds(Number(readPreference(PREPRODUCTION_STORAGE_KEYS.seconds)) || DEFAULT_SECONDS),
  );
  const [lengthOpen, setLengthOpen] = createSignal(false);
  const [shown, setShown] = createSignal<Script | null>(null);
  let shownId: string | null = null;
  let shownEditado: number | undefined;
  let readingOpen = false;
  let ideaField: HTMLTextAreaElement | undefined;

  const list = useQuery(() => {
    const polling = waiting();
    return {
      ...scriptListQuery(api),
      // with Felia off it tries again every 4 s; while waiting for Claude, every 5 s (only with the tab visible)
      refetchInterval: (query: { state: { status: string } }) =>
        query.state.status === "error" ? RECONNECT_MS : polling ? WAITING_POLL_MS : false,
    };
  });
  const script = useQuery(() => ({ ...scriptQuery(api, openId() ?? ""), enabled: !!openId() }));
  const projects = useQuery(() => scaleProjectsQuery(api));

  const online = () => list.isSuccess;
  /** The last list Felia sent: with Felia off it stays on screen, as it did on the old page. */
  const lastList = (): ScriptsAnswer | undefined => (list.isSuccess || list.isRefetchError ? list.data : undefined);
  const scripts = () => lastList()?.guiones ?? [];
  const wordsPerSecond = () => lastList()?.ritmo?.valor || lastList()?.ritmoPorDefecto || DEFAULT_SPEECH_RATE;
  const projectIdOf = (scriptId: string): string | null =>
    projects.isSuccess ? (projects.data.find((project) => project.guion === scriptId)?.id ?? null) : null;

  const saveScript = useMutation(() => ({
    mutationKey: ["scripts", "save"],
    mutationFn: (change: { id: string; edit: ScriptEdit & { editado_base: number | undefined } }): Promise<Script> =>
      api.call(
        api.rpc.api.preproduction[":kind"][":id"].$post({
          param: { kind: "scripts", id: change.id },
          json: change.edit,
        }),
      ),
  }));
  const trash = useMutation(() => ({
    mutationKey: ["scripts", "trash"],
    mutationFn: (change: { action: "delete" | "restore"; ids: string[] }): Promise<TrashAnswer> => {
      const route = change.action === "delete" ? api.rpc.api.preproduction.delete : api.rpc.api.preproduction.restore;
      return api.call(route.$post({ json: { ids: change.ids } }));
    },
  }));

  function show(data: Script): void {
    const isNewScript = data.id !== shownId;
    shownId = data.id;
    shownEditado = data.editado;
    setShown(data);
    if (isNewScript && data.segundos) setSeconds(data.segundos);
  }

  function openScript(id: string): void {
    void queryClient.invalidateQueries({ queryKey: scriptKeys.one(id) });
    void navigate({ to: "/preproduction", hash: `/g/${id}`, replace: true });
    scrollToScript();
  }

  function closeScript(): void {
    shownId = null;
    setShown(null);
    void navigate({ to: "/preproduction", hash: "", replace: true });
  }

  function setListScripts(guiones: TrashAnswer["guiones"]): void {
    queryClient.setQueryData<ScriptsAnswer>(scriptKeys.list, (answer) => ({ ...answer, guiones: guiones ?? [] }));
  }

  // The script in the address, each new version from the server (unless the person is typing or reading it).
  createEffect(
    () => ({ id: openId(), data: openId() && script.isSuccess ? copyOf(script.data) : null }),
    ({ id, data }) => {
      if (!data || data.id !== id) return;
      if (data.id === shownId && (data.editado === shownEditado || isEditingLine() || readingOpen)) return;
      show(data);
    },
  );
  // Another script (or none) in the address: the one on screen goes away until the new one arrives.
  createEffect(openId, (id) => {
    if (shownId && id !== shownId) {
      shownId = null;
      setShown(null);
    }
  });
  // The open script was deleted elsewhere (from the trash of another tab, or by Claude).
  createEffect(
    () => ({ id: openId(), error: openId() && script.isError ? script.error : null }),
    ({ id, error }) => {
      if (error instanceof ApiError && error.status === 404 && shownId === id) {
        toaster.show("Este guion se borró (está en la papelera de Guiones).", LONG_TOAST_MS);
        closeScript();
      }
    },
  );
  // A new script saved after the last request opens by itself.
  createEffect(
    () => (list.isSuccess ? copyOf(list.data.guiones ?? []) : null),
    (guiones) => {
      if (!guiones) return;
      selection.keepOnly(guiones.map((one) => one.id));
      if (!requestedAt) return;
      const fresh = guiones.find((one) => (one.creado || 0) * 1000 > requestedAt - REQUEST_CLOCK_SLACK_MS);
      if (!fresh) return;
      requestedAt = 0;
      savePreference(PREPRODUCTION_STORAGE_KEYS.requestedAt, null);
      setWaiting(false);
      setNotice("");
      openScript(fresh.id);
    },
  );

  function refresh(): void {
    void queryClient.invalidateQueries({ queryKey: scriptKeys.list });
    const id = openId();
    if (id && !isEditingLine() && !readingOpen) void queryClient.invalidateQueries({ queryKey: scriptKeys.one(id) });
  }

  function changeIdea(text: string): void {
    setIdea(text);
    savePreference(PREPRODUCTION_STORAGE_KEYS.idea, text);
  }

  function markRequested(): void {
    requestedAt = Date.now();
    savePreference(PREPRODUCTION_STORAGE_KEYS.requestedAt, String(requestedAt));
    setWaiting(true);
    setNotice(WAITING_NOTICE);
  }

  /** Copies a request for Claude's chat and says so; when the browser does not let it, says that instead. */
  async function askClaude(request: string): Promise<boolean> {
    if (!(await copyText(request))) {
      toaster.error(COPY_REFUSED);
      return false;
    }
    toaster.show(COPIED_FOR_CLAUDE, COPIED_TOAST_MS);
    return true;
  }

  async function submitIdea(): Promise<void> {
    const text = (ideaField?.value ?? idea()).trim();
    if (countWords(text) < MIN_IDEA_WORDS) {
      ideaField?.focus();
      toaster.show("Contá un poco más de la idea: con dos o tres frases alcanza.", 3200);
      return;
    }
    // the idea stays in the box if the request could not be copied
    if (!(await askClaude(scriptRequest(seconds(), text)))) return;
    markRequested();
    changeIdea("");
  }

  function useIdea(text: string): void {
    changeIdea(text);
    ideaField?.focus();
  }

  async function deleteScripts(ids: string[]): Promise<void> {
    if (!ids.length) return;
    let answer: TrashAnswer;
    try {
      answer = await trash.mutate({ action: "delete", ids });
    } catch (deleteError) {
      toaster.error(`No se pudo borrar: ${messageForPerson(deleteError)}`);
      return;
    }
    const current = openId();
    if (current && ids.includes(current)) closeScript();
    selection.keepOnly(selection.ids().filter((id) => !ids.includes(id)));
    setListScripts(answer.guiones);
    const count = answer.borrados ?? 0;
    if (!count) {
      toaster.show("Ese guion ya no estaba.");
      return;
    }
    toaster.undoable(
      count === 1
        ? "Borraste el guion. Se elimina del todo en 7 días."
        : `Borraste ${count} guiones. Se eliminan del todo en 7 días.`,
      () => void restoreScripts(ids),
    );
  }

  async function restoreScripts(ids: string[]): Promise<void> {
    try {
      const answer = await trash.mutate({ action: "restore", ids });
      setListScripts(answer.guiones);
      toaster.show(answer.restaurados === 1 ? "Volvió el guion." : `Volvieron ${answer.restaurados ?? 0} guiones.`);
    } catch (restoreError) {
      toaster.error(`No se pudo recuperar: ${messageForPerson(restoreError)}`);
    }
  }

  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  // what Claude saves while the person is in the chat shows up when they come back to this tab
  const onVisibility = () => {
    if (document.visibilityState !== "visible") return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, VISIBLE_REFRESH_DELAY_MS);
  };
  // with a selection: Escape clears it, Delete (or Backspace) deletes it
  const onKeyDown = (event: KeyboardEvent) => {
    if (!selection.ids().length || readingOpen) return;
    const target = event.target as HTMLElement | null;
    if (event.key === "Escape") {
      event.preventDefault();
      selection.clear();
    } else if (
      (event.key === "Backspace" || event.key === "Delete") &&
      !target?.closest?.("input, textarea, [contenteditable]")
    ) {
      event.preventDefault();
      void deleteScripts(selection.ids());
    }
  };
  onSettled(() => {
    document.title = PAGE_TITLE;
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(refreshTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("keydown", onKeyDown);
    };
  });

  const selecting = () => selection.ids().length > 0;

  return (
    <SidebarLayout
      sidebar={{ active: "preproduction" }}
      header={
        <div class={styles.header}>
          <span class={styles.headerLabel}>Guiones</span>
          <span class={[styles.chip, online() ? styles.chipOk : list.isError ? styles.chipWarn : undefined]}>
            {online() ? "● En tu compu" : list.isError ? "Felia apagada" : "Conectando…"}
          </span>
        </div>
      }
    >
      <main class={styles.page} data-selecting={selecting() ? "" : undefined}>
        <h1 class={styles.title}>Tu próximo guion</h1>
        <p class={styles.how}>
          Contá tu idea abajo y tocá la flecha: se copia el pedido para el chat de Claude, que te arma el guion en
          líneas cortas, listas para decir. Aparece acá solo.
        </p>
        <Show when={list.isError}>
          <div class={styles.offNotice} role="alert">
            <span class={styles.offIcon} aria-hidden="true">
              i
            </span>
            <div>
              <b>Felia está apagada.</b>
              <br />
              Abrila con doble clic en "Abrir Felia", en tu carpeta Editar con IA, o pedíselo a Claude. Esta página se
              conecta sola.
            </div>
          </div>
        </Show>
        <Show when={!shown() && !openId() && !list.isError}>
          <div class={styles.empty}>
            <span class={styles.emptyIcon}>
              <MicrophoneIcon />
            </span>
            <b>Contá tu idea abajo</b>
            Escribila o dictala con el micrófono: el tema, a quién le hablás y algún dato real. Después tocá la flecha y
            pegá el pedido en el chat de Claude.
          </div>
        </Show>
        <Show
          when={shown()}
          keyed
          fallback={
            <Show when={openId() && script.isError}>
              <div class={styles.scriptSection}>
                <ApiErrorNotice
                  title="No se pudo abrir el guion."
                  error={script.error}
                  onRetry={() => script.refetch()}
                />
              </div>
            </Show>
          }
        >
          {(opened) => (
            <ScriptEditor
              script={opened}
              wordsPerSecond={wordsPerSecond()}
              online={online()}
              projectId={projectIdOf(opened.id)}
              send={(id, edit) => saveScript.mutate({ id, edit })}
              onSaved={(saved) => {
                shownEditado = saved.editado;
                queryClient.setQueryData(scriptKeys.one(saved.id), saved);
                void queryClient.invalidateQueries({ queryKey: scriptKeys.list });
              }}
              onConflict={async () => {
                try {
                  show(copyOf(await queryClient.fetchQuery({ ...scriptQuery(api, opened.id), staleTime: 0 })));
                } catch (fetchError) {
                  toaster.error(`No se pudo traer la versión de ahora: ${messageForPerson(fetchError)}`);
                }
              }}
              onAnotherVersion={(request) =>
                void askClaude(request).then((copied) => {
                  if (copied) markRequested();
                })
              }
              askClaude={(request) => void askClaude(request)}
              onUseIdea={useIdea}
              toast={(text, durationMs) => toaster.show(text, durationMs)}
              toastError={(text) => toaster.error(text)}
              onReadingChange={(open) => (readingOpen = open)}
            />
          )}
        </Show>
        <ScriptList
          scripts={scripts()}
          openId={openId()}
          selection={selection}
          onOpen={openScript}
          onDelete={(ids) => void deleteScripts(ids)}
        />
        <IdeaComposer
          idea={idea()}
          onIdeaChange={changeIdea}
          seconds={seconds()}
          online={online()}
          notice={notice()}
          onNotice={setNotice}
          onOpenLength={() => setLengthOpen(true)}
          onSubmit={() => void submitIdea()}
          toast={(text, durationMs) => toaster.show(text, durationMs)}
          textareaRef={(element) => (ideaField = element)}
        />
      </main>
      <Show when={selecting()}>
        <ScriptBulkBar
          selection={selection}
          allIds={scripts().map((one) => one.id)}
          onDelete={(ids) => void deleteScripts(ids)}
        />
      </Show>
      <ToastHost raised={selecting()} />
      <Show when={lengthOpen()}>
        <LengthSheet
          seconds={seconds()}
          wordsPerSecond={wordsPerSecond()}
          onChange={(value) => {
            setSeconds(value);
            savePreference(PREPRODUCTION_STORAGE_KEYS.seconds, String(value));
          }}
          onClose={() => setLengthOpen(false)}
        />
      </Show>
    </SidebarLayout>
  );
}
