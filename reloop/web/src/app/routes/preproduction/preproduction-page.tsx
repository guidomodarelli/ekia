/**
 * Guiones (`/preproduction`), in two views by its address (`script-view.ts`):
 *
 * - **A script** (`#/g/<id>`, the same `preproduction.py open` uses): only the script (`script-editor.tsx`). Entering
 *   Guiones opens one by itself: the last one seen, or the first still to record.
 * - **All of them** (`#/all`): «Tus guiones» and the composer, where the person tells the idea (written or dictated) and
 *   the page copies the request for Claude's chat; the `preproduccion` skill writes the script
 *   (`tools/preproduction.py`). The new script opens by itself as soon as Claude saves it (the page asks again every 5 s
 *   while it waits, and when the person comes back to the tab).
 *
 * «Crear guion» on Ideas comes with `?idea=<id>`: the page reads that idea from the API, puts it in the composer as
 * text for a script (`ideaAsScriptIdea`) and drops the id from the address; the request then carries the id, so the
 * script remembers it (`idea_id`) and the idea shows its script. On a Series episode it is `?episode=<id>`: the composer
 * gets the episode as text (`episodeAsScriptIdea`) and its intention and format (or «Que Claude proponga» for what it has
 * not decided), and the script remembers the episode (`episodio_id`), which then shows its script.
 */
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useSearch } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../../../ui/breadcrumb.tsx";
import { Button } from "../../../ui/button.tsx";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { Notice } from "../../../ui/notice.tsx";
import { Skeleton } from "../../../ui/skeleton.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { ApiError } from "../../api/api-client.ts";
import { RecordingPage } from "../recording/recording-entry.tsx";
import { isRecordingSearch } from "../recording/recording-links.ts";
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
import { ideaKeys, ideaListQuery, type Idea } from "../../api/queries/ideas.ts";
import { seriesKeys, seriesListQuery, type Series } from "../../api/queries/series.ts";
import { ApiErrorNotice, messageForPerson } from "../../components/api-error-notice.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { copyText } from "../../lib/share.ts";
import { readPreference, savePreference } from "../lite/lite-storage.ts";
import { ideaAsScriptIdea } from "../ideas/ideas-model.ts";
import { useFreshListRead } from "./use-fresh-list-read.ts";
import { episodeAsScriptIdea } from "../series/series-model.ts";
import { IdeaComposer } from "./idea-composer.tsx";
import {
  DEFAULT_SECONDS,
  FREE_DURATION,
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
import { isIntent, isShape, type ScriptIntent, type ScriptShape } from "./script-intent-model.ts";
import { SCRIPT_SECTION_ID, ScriptEditor } from "./script-editor.tsx";
import { ScriptBulkBar, ScriptList, useScriptSelection } from "./script-list.tsx";
import { DEFAULT_SPEECH_RATE, countWords, plainTextOf, scriptRequest, type ScriptOrigin } from "./script-text.ts";
import {
  ALL_SCRIPTS_HASH,
  ONLY_THE_SCRIPT,
  scriptHash,
  scriptIdOf,
  scriptToOpen,
  type ScriptUnfolded,
} from "./script-view.ts";

const PAGE_TITLE = "Guiones | Reloop";
const WAITING_NOTICE = "Pegalo en el chat de Claude. El guion aparece acá solo cuando lo guarda.";
const COPIED_FOR_CLAUDE = "Copiado: pegalo en el chat de Claude. Lo que escriba aparece acá solo.";
const COPIED_TOAST_MS = 5000;
const COPY_REFUSED = "No se pudo copiar el pedido: el navegador no dejó usar el portapapeles. Probá de nuevo.";
const SHORT_IDEA = "Contá un poco más de la idea: con dos o tres frases alcanza.";
const SHORT_IDEA_TOAST_MS = 3200;
const LONG_TOAST_MS = 6000;
const MISSING_IDEA = "Esa idea ya no está en Ideas (¿la borraste?): contá la idea acá.";
const MISSING_EPISODE = "Ese episodio ya no está en Series (¿borraste la serie?): contá la idea acá.";

/** The saved origin, or null (none, or a value that is not one: there is no reading of older shapes). */
function savedOrigin(): ScriptOrigin | null {
  try {
    const saved: unknown = JSON.parse(readPreference(PREPRODUCTION_STORAGE_KEYS.ideaOrigin) ?? "null");
    if (!saved || typeof saved !== "object" || !("id" in saved) || !("title" in saved) || !("kind" in saved))
      return null;
    if (saved.kind === "episode")
      return {
        kind: "episode",
        id: String(saved.id),
        title: String(saved.title),
        seriesTitle: "seriesTitle" in saved ? String(saved.seriesTitle) : "",
      };
    if (saved.kind === "idea") return { kind: "idea", id: String(saved.id), title: String(saved.title) };
    return null;
  } catch (parseError) {
    console.warn("preproduction:savedOrigin la idea de origen guardada no es JSON: se ignora", parseError);
    return null;
  }
}

/** What the browser kept of a choice of the composer: a value of its list, or "" («Que Claude proponga»). */
const savedChoice = <Value extends string>(key: string, isValue: (value: unknown) => value is Value): Value | "" => {
  const saved = readPreference(key);
  return isValue(saved) ? saved : "";
};

/** The missing preference starts at 30 seconds. A stored zero is a deliberate choice. */
function savedSeconds(): number {
  const saved = readPreference(PREPRODUCTION_STORAGE_KEYS.seconds);
  if (saved === String(FREE_DURATION)) return FREE_DURATION;
  return Math.max(MIN_SECONDS, Math.min(MAX_SECONDS, Number(saved) || DEFAULT_SECONDS));
}

/**
 * Whether the person is typing in the open script: in one of its lines or in one of the fields on another tab
 * («Palabra clave», «Qué reciben»), which save on leaving. A refresh then does not replace them.
 */
const isEditingOpenScript = () => {
  const focused = document.activeElement as HTMLElement | null;
  if (!focused) return false;
  if (focused.isContentEditable) return true;
  const isTextField = focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement;
  return isTextField && !!focused.closest(`#${SCRIPT_SECTION_ID}`);
};

/**
 * Copies a request for Claude's chat and says so; when the browser does not let it, says that instead.
 *
 * @param request what goes to the chat.
 * @returns whether it was copied.
 */
async function askClaude(request: string): Promise<boolean> {
  if (!(await copyText(request))) {
    notify.error(COPY_REFUSED);
    return false;
  }
  notify.info(COPIED_FOR_CLAUDE, COPIED_TOAST_MS);
  return true;
}

/** The script on screen: `version` changes with each one that comes from the server, so the editor mounts anew. */
interface ShownScript {
  script: Script;
  version: number;
}

/**
 * The page.
 *
 * @returns Guiones with the shared sidebar.
 */
export function PreproductionPage() {
  const recordingId = useLocation({
    select: ({ search, hash }) => (isRecordingSearch(search) ? scriptIdOf(hash) : null),
  });
  return recordingId ? <RecordingPage key={recordingId} id={recordingId} lite={false} /> : <ScriptWorkspace />;
}

function ScriptWorkspace() {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const selection = useScriptSelection();
  const hash = useLocation({ select: (location) => location.hash });
  /**
   * The address is Guiones with nothing chosen. The router changes the address before it takes this page away (or before
   * `useSearch` has the new idea): without looking at all of it, the page would pull back whoever is leaving.
   */
  const isPlainAddress = useLocation({
    select: ({ pathname, search, hash: target }) =>
      pathname === "/preproduction" && !target && !("idea" in search) && !("episode" in search),
  });
  const fromIdea = useSearch({ from: "/preproduction", select: (search) => search.idea ?? null });
  const fromEpisode = useSearch({ from: "/preproduction", select: (search) => search.episode ?? null });
  // an idea or an episode that just arrived goes to the composer, whatever script the address had
  const openId = fromIdea || fromEpisode ? null : scriptIdOf(hash);
  const showsList = !!fromIdea || !!fromEpisode || hash === ALL_SCRIPTS_HASH;
  const [origin, setOrigin] = useState<ScriptOrigin | null>(savedOrigin);

  const [requestedAt, setRequestedAt] = useState(
    () => Number(readPreference(PREPRODUCTION_STORAGE_KEYS.requestedAt)) || 0,
  );
  const waiting = requestedAt > 0;
  const [idea, setIdea] = useState(() => readPreference(PREPRODUCTION_STORAGE_KEYS.idea) ?? "");
  const [notice, setNotice] = useState("");
  const [seconds, setSeconds] = useState(savedSeconds);
  const [intent, setIntent] = useState<ScriptIntent | "">(() =>
    savedChoice(PREPRODUCTION_STORAGE_KEYS.intent, isIntent),
  );
  const [shape, setShape] = useState<ScriptShape | "">(() => savedChoice(PREPRODUCTION_STORAGE_KEYS.shape, isShape));
  const [shown, setShown] = useState<ShownScript | null>(null);
  const [unfolded, setUnfolded] = useState<ScriptUnfolded>(ONLY_THE_SCRIPT);
  // What the effects compare right away: the script on screen (its last saved version), whether it is being read and whether it has something Reloop did not take.
  const onScreen = useRef<{
    id: string | null;
    editado: number | undefined;
    reading: boolean;
    unsaved: boolean;
    version: number;
  }>({
    id: null,
    editado: undefined,
    reading: false,
    unsaved: false,
    version: 0,
  });
  const ideaField = useRef<HTMLTextAreaElement | null>(null);
  /** The composer has to take the focus as soon as its view is on screen. */
  const focusComposer = useRef(false);

  const list = useQuery({
    ...scriptListQuery(api),
    // with Reloop off it tries again every 4 s; while waiting for Claude, every 5 s (only with the tab visible)
    refetchInterval: (query) => (query.state.status === "error" ? RECONNECT_MS : waiting ? WAITING_POLL_MS : false),
  });
  const script = useQuery({ ...scriptQuery(api, openId ?? ""), enabled: !!openId });
  const projects = useQuery(scaleProjectsQuery(api));

  const online = list.isSuccess;
  /** The last list Reloop sent: with Reloop off it stays on screen, as it did on the old page. */
  const lastList: ScriptsAnswer | undefined = list.isSuccess || list.isRefetchError ? list.data : undefined;
  const scripts = lastList?.guiones ?? [];
  const wordsPerSecond = lastList?.ritmo?.valor || lastList?.ritmoPorDefecto || DEFAULT_SPEECH_RATE;
  const projectIdOf = (scriptId: string): string | null =>
    projects.isSuccess ? (projects.data.find((project) => project.guion === scriptId)?.id ?? null) : null;

  const saveScript = useMutation({
    mutationKey: ["scripts", "save"],
    mutationFn: (change: { id: string; edit: ScriptEdit & { editado_base: number | undefined } }): Promise<Script> =>
      api.call(
        api.rpc.api.preproduction[":kind"][":id"].$post({
          param: { kind: "scripts", id: change.id },
          json: change.edit,
        }),
      ),
  });
  const trash = useMutation({
    mutationKey: ["scripts", "trash"],
    mutationFn: (change: { action: "delete" | "restore"; ids: string[] }): Promise<TrashAnswer> => {
      const route = change.action === "delete" ? api.rpc.api.preproduction.delete : api.rpc.api.preproduction.restore;
      return api.call(route.$post({ json: { ids: change.ids } }));
    },
  });

  function show(data: Script): void {
    const current = onScreen.current;
    const isNewScript = data.id !== current.id;
    current.id = data.id;
    current.editado = data.editado;
    current.unsaved = false;
    current.version++;
    setShown({ script: data, version: current.version });
    if (!isNewScript) return;
    setUnfolded(ONLY_THE_SCRIPT);
    savePreference(PREPRODUCTION_STORAGE_KEYS.lastScript, data.id);
    if (data.segundos !== undefined && readPreference(PREPRODUCTION_STORAGE_KEYS.seconds) === null)
      setSeconds(data.segundos);
  }

  function hide(): void {
    onScreen.current.id = null;
    setShown(null);
  }

  function openScript(id: string): void {
    void queryClient.invalidateQueries({ queryKey: scriptKeys.one(id) });
    void navigate({ to: "/preproduction", hash: scriptHash(id) });
  }

  function closeScript(): void {
    hide();
    void navigate({ to: "/preproduction", hash: ALL_SCRIPTS_HASH, replace: true });
  }

  /** Goes to the composer, ready to type. */
  function openComposer(): void {
    focusComposer.current = true;
    void navigate({ to: "/preproduction", hash: ALL_SCRIPTS_HASH });
  }

  function setListScripts(guiones: TrashAnswer["guiones"]): void {
    queryClient.setQueryData<ScriptsAnswer>(scriptKeys.list, (answer) => ({ ...answer, guiones: guiones ?? [] }));
  }

  // Another script (or none) in the address: the one on screen goes away until the new one arrives.
  const onAddressChange = useEffectEvent((id: string | null) => {
    if (onScreen.current.id && id !== onScreen.current.id) hide();
  });
  useEffect(() => onAddressChange(openId), [openId]);

  // Entering Guiones: a script right away, or the place to create one when there is none (or Reloop is off).
  const entering = isPlainAddress && !showsList && !list.isPending;
  const onEnter = useEffectEvent(() => {
    const id = scriptToOpen(scripts, readPreference(PREPRODUCTION_STORAGE_KEYS.lastScript));
    void navigate({ to: "/preproduction", hash: id ? scriptHash(id) : ALL_SCRIPTS_HASH, replace: true });
  });
  useEffect(() => {
    if (entering) onEnter();
  }, [entering]);

  // Each view starts at its top, and the composer takes the focus when the person asked for it.
  useEffect(() => {
    document.documentElement.scrollTop = 0;
    if (!showsList || !focusComposer.current) return;
    focusComposer.current = false;
    ideaField.current?.focus();
  }, [openId, showsList]);

  // The script in the address, each new version from the server (unless the person is typing or reading it).
  const onScriptData = useEffectEvent((id: string | null, data: Script | undefined) => {
    if (!id || !data || data.id !== id) return;
    const current = onScreen.current;
    if (
      data.id === current.id &&
      (data.editado === current.editado || isEditingOpenScript() || current.reading || current.unsaved)
    )
      return;
    show(data);
  });
  useEffect(() => onScriptData(openId, script.data), [openId, script.data]);

  // The open script was deleted elsewhere (from the trash of another tab, or by Claude).
  const onScriptError = useEffectEvent((id: string | null, error: unknown) => {
    if (error instanceof ApiError && error.status === 404 && id && onScreen.current.id === id) {
      notify.info("Este guion se borró (está en la papelera de Guiones).", LONG_TOAST_MS);
      closeScript();
    }
  });
  useEffect(() => onScriptError(openId, script.error), [openId, script.error]);

  // A new script saved after the last request opens by itself.
  const onListData = useEffectEvent((guiones: NonNullable<ScriptsAnswer["guiones"]>) => {
    selection.keepOnly(guiones.map((one) => one.id));
    if (!requestedAt) return;
    const fresh = guiones.find((one) => (one.creado || 0) * 1000 > requestedAt - REQUEST_CLOCK_SLACK_MS);
    if (!fresh) return;
    setRequestedAt(0);
    savePreference(PREPRODUCTION_STORAGE_KEYS.requestedAt, null);
    setNotice("");
    openScript(fresh.id);
  });
  const listGuiones = list.isSuccess ? list.data.guiones : undefined;
  useEffect(() => {
    if (listGuiones) onListData(listGuiones);
  }, [listGuiones]);

  function refresh(): void {
    void queryClient.invalidateQueries({ queryKey: scriptKeys.list });
    if (openId && !isEditingOpenScript() && !onScreen.current.reading)
      void queryClient.invalidateQueries({ queryKey: scriptKeys.one(openId) });
  }

  function changeIdea(text: string): void {
    setIdea(text);
    savePreference(PREPRODUCTION_STORAGE_KEYS.idea, text);
  }

  function changeOrigin(next: ScriptOrigin | null): void {
    setOrigin(next);
    savePreference(PREPRODUCTION_STORAGE_KEYS.ideaOrigin, next ? JSON.stringify(next) : null);
  }

  function markRequested(): void {
    const now = Date.now();
    setRequestedAt(now);
    savePreference(PREPRODUCTION_STORAGE_KEYS.requestedAt, String(now));
    setNotice(WAITING_NOTICE);
  }

  async function submitIdea(): Promise<void> {
    const text = (ideaField.current?.value ?? idea).trim();
    if (countWords(text) < MIN_IDEA_WORDS) {
      ideaField.current?.focus();
      notify.info(SHORT_IDEA, SHORT_IDEA_TOAST_MS);
      return;
    }
    // the idea stays in the box if the request could not be copied
    if (!(await askClaude(scriptRequest(seconds, text, origin, { intent, shape })))) return;
    markRequested();
    changeIdea("");
    changeOrigin(null);
  }

  function bringIdeaBack(text: string): void {
    changeIdea(text);
    openComposer();
  }

  // «Crear guion» on Ideas: the idea goes into the composer, and its id leaves the address
  const onIdeaToScript = useEffectEvent((id: string, all: Idea[]) => {
    const chosen = all.find((one) => one.id === id);
    if (chosen) {
      changeIdea(ideaAsScriptIdea(chosen));
      changeOrigin({ kind: "idea", id: chosen.id, title: chosen.title });
      ideaField.current?.focus();
    } else {
      setNotice(MISSING_IDEA);
    }
    void navigate({ to: "/preproduction", search: {}, hash: ALL_SCRIPTS_HASH, replace: true });
  });
  const onIdeaUnreadable = useEffectEvent((id: string, readError: unknown) => {
    console.error(`preproduction:onIdeaToScript no se pudo traer la lista de ideas para la idea ${id}`, readError);
    setNotice(`No se pudo traer la idea de Ideas: ${messageForPerson(readError)} Volvé a tocar «Crear guion».`);
    void navigate({ to: "/preproduction", search: {}, hash: ALL_SCRIPTS_HASH, replace: true });
  });
  useFreshListRead(
    fromIdea,
    ideaKeys.list,
    () => queryClient.fetchQuery({ ...ideaListQuery(api), staleTime: 0 }),
    onIdeaToScript,
    onIdeaUnreadable,
  );

  // «Crear guion» on a Series episode: its text, intention and format go into the composer, and its id leaves the address
  const onEpisodeToScript = useEffectEvent((id: string, all: Series[]) => {
    const owner = all.find((one) => one.episodes.some((episode) => episode.id === id));
    const chosen = owner?.episodes.find((episode) => episode.id === id);
    if (owner && chosen) {
      changeIdea(episodeAsScriptIdea(owner, chosen));
      changeOrigin({ kind: "episode", id: chosen.id, title: chosen.topic, seriesTitle: owner.title });
      // what the episode has not decided is «Que Claude proponga», not what was chosen for another script
      const episodeIntent = isIntent(chosen.intent) ? chosen.intent : "";
      const episodeShape = isShape(chosen.shape) ? chosen.shape : "";
      setIntent(episodeIntent);
      savePreference(PREPRODUCTION_STORAGE_KEYS.intent, episodeIntent || null);
      setShape(episodeShape);
      savePreference(PREPRODUCTION_STORAGE_KEYS.shape, episodeShape || null);
      ideaField.current?.focus();
    } else {
      setNotice(MISSING_EPISODE);
    }
    void navigate({ to: "/preproduction", search: {}, hash: ALL_SCRIPTS_HASH, replace: true });
  });
  const onEpisodeUnreadable = useEffectEvent((id: string, readError: unknown) => {
    console.error(
      `preproduction:onEpisodeToScript no se pudo traer la lista de series para el episodio ${id}`,
      readError,
    );
    setNotice(`No se pudo traer el episodio de Series: ${messageForPerson(readError)} Volvé a tocar «Crear guion».`);
    void navigate({ to: "/preproduction", search: {}, hash: ALL_SCRIPTS_HASH, replace: true });
  });
  useFreshListRead(
    fromEpisode,
    seriesKeys.list,
    () => queryClient.fetchQuery({ ...seriesListQuery(api), staleTime: 0 }),
    onEpisodeToScript,
    onEpisodeUnreadable,
  );

  async function deleteScripts(ids: string[]): Promise<void> {
    if (!ids.length) return;
    let answer: TrashAnswer;
    try {
      answer = await trash.mutateAsync({ action: "delete", ids });
    } catch (deleteError) {
      notify.error(`No se pudo borrar: ${messageForPerson(deleteError)}`);
      return;
    }
    if (openId && ids.includes(openId)) closeScript();
    selection.keepOnly(selection.ids.filter((id) => !ids.includes(id)));
    setListScripts(answer.guiones);
    const count = answer.borrados ?? 0;
    if (!count) {
      notify.info("Ese guion ya no estaba.");
      return;
    }
    notify.undoable(
      count === 1
        ? "Borraste el guion. Se elimina del todo en 7 días."
        : `Borraste ${count} guiones. Se eliminan del todo en 7 días.`,
      () => restoreScripts(ids),
    );
  }

  async function restoreScripts(ids: string[]): Promise<void> {
    try {
      const answer = await trash.mutateAsync({ action: "restore", ids });
      setListScripts(answer.guiones);
      notify.info(answer.restaurados === 1 ? "Volvió el guion." : `Volvieron ${answer.restaurados ?? 0} guiones.`);
    } catch (restoreError) {
      notify.error(`No se pudo recuperar: ${messageForPerson(restoreError)}`);
    }
  }

  // with a selection: Escape clears it, Delete (or Backspace) deletes it
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!selection.ids.length || !showsList) return;
    const target = event.target as HTMLElement | null;
    if (event.key === "Escape") {
      event.preventDefault();
      selection.clear();
    } else if (
      (event.key === "Backspace" || event.key === "Delete") &&
      !target?.closest?.("input, textarea, [contenteditable]")
    ) {
      event.preventDefault();
      void deleteScripts([...selection.ids]);
    }
  });
  const onRefreshDue = useEffectEvent(() => refresh());
  useEffect(() => {
    document.title = PAGE_TITLE;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    // what Claude saves while the person is in the chat shows up when they come back to this tab
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => onRefreshDue(), VISIBLE_REFRESH_DELAY_MS);
    };
    const listenKeys = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("keydown", listenKeys);
    return () => {
      clearTimeout(refreshTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("keydown", listenKeys);
    };
  }, []);

  const selecting = showsList && selection.ids.length > 0;
  const opened = shown?.script;

  const offNotice = list.isError ? (
    <Notice tone="warning" title="Reloop está apagado." className="mb-6">
      Abrilo con doble clic en "Abrir Reloop", en tu carpeta Editar con IA, o pedíselo a Claude. Esta página se conecta
      sola.
    </Notice>
  ) : null;

  return (
    <SidebarLayout
      sidebar={{ active: "preproduction" }}
      header={
        showsList ? (
          <span className="text-sm font-medium">Guiones</span>
        ) : (
          <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
            <Breadcrumb aria-label="Ruta del guion" className="min-w-0">
              <BreadcrumbList className="flex-nowrap">
                <BreadcrumbItem className="shrink-0">
                  <BreadcrumbLink asChild>
                    <Link to="/preproduction" hash={ALL_SCRIPTS_HASH}>
                      Tus guiones{scripts.length ? ` (${scripts.length})` : ""}
                    </Link>
                  </BreadcrumbLink>
                </BreadcrumbItem>
                {opened ? (
                  <>
                    <BreadcrumbSeparator className="max-sm:hidden" />
                    <BreadcrumbItem className="min-w-0 max-sm:hidden">
                      <BreadcrumbPage className="truncate">{plainTextOf(opened.titulo) || "Tu guion"}</BreadcrumbPage>
                    </BreadcrumbItem>
                  </>
                ) : null}
              </BreadcrumbList>
            </Breadcrumb>
            <Button variant="outline" size="sm" className="shrink-0" onClick={openComposer}>
              <Plus aria-hidden="true" />
              Nuevo guion
            </Button>
          </div>
        )
      }
    >
      {showsList ? (
        <main
          className="group/page mx-auto flex min-h-[calc(100svh-61px)] max-w-[760px] flex-col px-4 pt-[30px] sm:px-6 sm:pt-11"
          data-selecting={selecting ? "" : undefined}
        >
          {offNotice}
          <h1 className="mt-1 display-title text-[40px] leading-none sm:text-5xl">Tu próximo guion</h1>
          <p className="mt-2.5 text-[15px] leading-[1.55] text-muted-foreground">
            Contá tu idea abajo y tocá la flecha para copiar el pedido. Pegalo en el chat de Claude y tu guion va a
            aparecer acá, listo para grabar a tu ritmo.
          </p>
          {list.isSuccess && !scripts.length ? (
            <EmptyState
              title="Contá tu idea abajo"
              icon={<MicrophoneIcon />}
              className="mx-auto mt-10 mb-6 max-w-[340px] py-6"
            >
              Escribila o dictala con el micrófono: el tema, a quién le hablás y algún dato real. Después tocá la flecha
              y pegá el pedido en el chat de Claude.
            </EmptyState>
          ) : null}
          <ScriptList
            scripts={scripts}
            selection={selection}
            onOpen={openScript}
            onDelete={(ids) => void deleteScripts(ids)}
          />
          <IdeaComposer
            idea={idea}
            onIdeaChange={changeIdea}
            seconds={seconds}
            wordsPerSecond={wordsPerSecond}
            onSecondsChange={(value) => {
              setSeconds(value);
              savePreference(PREPRODUCTION_STORAGE_KEYS.seconds, String(value));
            }}
            intent={intent}
            onIntentChange={(value) => {
              setIntent(value);
              savePreference(PREPRODUCTION_STORAGE_KEYS.intent, value || null);
            }}
            shape={shape}
            onShapeChange={(value) => {
              setShape(value);
              savePreference(PREPRODUCTION_STORAGE_KEYS.shape, value || null);
            }}
            online={online}
            notice={notice}
            onNotice={setNotice}
            origin={origin}
            onDropOrigin={() => changeOrigin(null)}
            onSubmit={() => void submitIdea()}
            textareaRef={ideaField}
          />
        </main>
      ) : (
        <main className="mx-auto max-w-[760px] px-4 pt-6 sm:px-6 sm:pt-8">
          {offNotice}
          {waiting && notice ? (
            <p
              role="status"
              aria-label="Pedido a Claude"
              className="mt-0 mb-4 text-[13.5px] leading-snug text-muted-foreground"
            >
              {notice}
            </p>
          ) : null}
          {opened && shown ? (
            <ScriptEditor
              key={shown.version}
              script={opened}
              wordsPerSecond={wordsPerSecond}
              online={online}
              projectId={projectIdOf(opened.id)}
              send={(id, edit) => saveScript.mutateAsync({ id, edit })}
              onSaved={(saved) => {
                onScreen.current.editado = saved.editado;
                queryClient.setQueryData(scriptKeys.one(saved.id), saved);
                void queryClient.invalidateQueries({ queryKey: scriptKeys.list });
              }}
              onConflict={async () => {
                try {
                  show(await queryClient.fetchQuery({ ...scriptQuery(api, opened.id), staleTime: 0 }));
                } catch (fetchError) {
                  notify.error(`No se pudo traer la versión de ahora: ${messageForPerson(fetchError)}`);
                }
              }}
              onAnotherVersion={(request) =>
                void askClaude(request).then((copied) => {
                  if (copied) markRequested();
                })
              }
              askClaude={(request) => void askClaude(request)}
              onUseIdea={bringIdeaBack}
              onReadingChange={(open) => {
                onScreen.current.reading = open;
              }}
              onUnsavedChange={(unsaved) => {
                onScreen.current.unsaved = unsaved;
              }}
              onDelete={() => void deleteScripts([opened.id])}
              unfolded={unfolded}
              onUnfold={(change) => setUnfolded((current) => ({ ...current, ...change }))}
            />
          ) : openId && script.isError ? (
            <ApiErrorNotice
              title="No se pudo abrir el guion."
              error={script.error}
              onRetry={() => void script.refetch()}
            />
          ) : (
            <div aria-busy="true" aria-label="Abriendo el guion" className="grid gap-4">
              <Skeleton className="h-9 w-2/3" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          )}
        </main>
      )}
      {selecting ? (
        <ScriptBulkBar
          selection={selection}
          allIds={scripts.map((one) => one.id)}
          onDelete={(ids) => void deleteScripts(ids)}
        />
      ) : null}
    </SidebarLayout>
  );
}
