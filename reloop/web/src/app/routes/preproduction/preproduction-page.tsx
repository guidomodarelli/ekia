/**
 * Guiones (`/preproduction`), in two views by its address (`script-view.ts`):
 *
 * - **A script** (`#/g/<id>`, the same `preproduction.py open` uses): only the script (`script-editor.tsx`). Entering
 *   Guiones opens one by itself: the last one seen, or the first still to record.
 * - **All of them** (`#/all`): «Tus guiones» and the composer, where the person tells the idea (written or dictated) and
 *   the page asks Claude for the script (`useClaudeRequest`): where it stands, what Claude asks and the answer stay there,
 *   and the new script opens by itself. What is asked from a script (another version or hook, its plan, its resources)
 *   shows its state above that script.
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
import { CalendarRange, Plus } from "lucide-react";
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
import { DocumentHistoryDialog } from "../../history/document-history-dialog.tsx";
import type { PassageNote } from "../../history/version-comparison.tsx";
import { versionStamp } from "../../../comun/document-selection.ts";
import { historyLabel, pendingProposals } from "../../history/history-model.ts";
import { useConfirm } from "../../../ui/confirm-dialog.tsx";
import { historyKeys, historyQuery, revisionQuery } from "../../history/history-queries.ts";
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
import { PullToRefresh } from "../../components/pull-to-refresh.tsx";
import { SCRIPT_STATE } from "../../../comun/script-review.ts";
import type { Job } from "../../../comun/production/jobs.ts";
import { useClaudeRequest } from "../production/use-claude-request.tsx";
import { readPreference, savePreference } from "../../lib/preferences.ts";
import { ideaAsScriptIdea, ideaName } from "../ideas/ideas-model.ts";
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
  VISIBLE_REFRESH_DELAY_MS,
} from "./preproduction-constants.ts";
import { isShortText } from "../../../server/storage/short-text.ts";
import { useReadingPosition } from "../../document-chat/use-reading-position.ts";
import { ScriptChat, useAskScriptChat } from "./script-chat.tsx";
import { ScriptListeningParts } from "./script-listening.tsx";
import { ListenMenu } from "../../listening/listen-menu.tsx";
import { useScriptListening } from "../../listening/use-script-listening.ts";
import { SCRIPT_VERSIONS_ID } from "./script-actions.tsx";
import { MicrophoneIcon } from "./preproduction-icons.tsx";
import { isIntent, isShape, type ScriptIntent, type ScriptShape } from "./script-intent-model.ts";
import { SCRIPT_SECTION_ID, ScriptEditor } from "./script-editor.tsx";
import { filterScripts, rememberScript, savedFilter, type ScriptFilter } from "./script-filters.ts";
import { ScriptBulkBar, ScriptList, useScriptSelection } from "./script-list.tsx";
import {
  DEFAULT_SPEECH_RATE,
  countWords,
  extraHookRequest,
  plainTextOf,
  scriptRequest,
  timeLimitOf,
  type ScriptOrigin,
} from "./script-text.ts";
import {
  ALL_SCRIPTS_HASH,
  ONLY_THE_SCRIPT,
  opensHooks,
  scriptHash,
  scriptIdOf,
  scriptToOpen,
  type ScriptUnfolded,
} from "./script-view.ts";

const PAGE_TITLE = "Guiones | Reloop";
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
    if (saved.kind === "idea")
      return {
        kind: "idea",
        id: String(saved.id),
        title: String(saved.title),
        ...("draft" in saved && typeof saved.draft === "string" ? { draft: saved.draft } : {}),
      };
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
  return recordingId ? <RecordingPage key={recordingId} id={recordingId} /> : <ScriptWorkspace />;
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
  const confirm = useConfirm();
  const composerVersion = useRef(0);
  const [origin, setOrigin] = useState<ScriptOrigin | null>(savedOrigin);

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
    // with Reloop off it tries again every 4 s (only with the tab visible)
    refetchInterval: (query) => (query.state.status === "error" ? RECONNECT_MS : false),
  });
  const script = useQuery({ ...scriptQuery(api, openId ?? ""), enabled: !!openId });
  const versions = useQuery({
    ...historyQuery(api, { kind: "scripts", id: openId ?? "" }),
    enabled: !!openId,
  });
  const [versionsOpen, setVersionsOpen] = useState(false);
  /** The proposal the versions open on. */
  const [openProposal, setOpenProposal] = useState<string | null>(null);
  /** The version they open on, when it is not the last one. */
  const [openRevision, setOpenRevision] = useState<number | null>(null);
  /** What a reading said about that version. */
  const [openNote, setOpenNote] = useState<PassageNote | null>(null);
  function openVersions(proposal: string | null = null, revision: number | null = null): void {
    listening.close();
    setOpenNote(null);
    setOpenProposal(proposal);
    setOpenRevision(revision);
    setVersionsOpen(true);
  }
  const scriptSettled = useRef<(() => Promise<unknown>) | null>(null);
  const projects = useQuery(scaleProjectsQuery(api));

  const online = list.isSuccess;
  /** The last list Reloop sent: with Reloop off it stays on screen, as it did on the old page. */
  const lastList: ScriptsAnswer | undefined = list.isSuccess || list.isRefetchError ? list.data : undefined;
  const scripts = lastList?.guiones ?? [];
  const [preferredFilter, setPreferredFilter] = useState(savedFilter);
  const { activeFilter, counts, listed } = filterScripts(scripts, preferredFilter);

  function setFilter(filter: ScriptFilter | null) {
    setPreferredFilter(filter);
    savePreference(PREPRODUCTION_STORAGE_KEYS.filter, filter);
  }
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
    setUnfolded({ ...ONLY_THE_SCRIPT, hooks: opensHooks(hash) });
    savePreference(PREPRODUCTION_STORAGE_KEYS.lastScript, data.id);
    rememberScript(data.id);
    if (data.segundos !== undefined && readPreference(PREPRODUCTION_STORAGE_KEYS.seconds) === null)
      setSeconds(data.segundos);
  }

  function refreshVersions(): void {
    if (openId) void queryClient.invalidateQueries({ queryKey: historyKeys.list({ kind: "scripts", id: openId }) });
  }

  /** Shows the script Reloop has now, in place of the one on screen. */
  async function showCurrent(id: string): Promise<void> {
    try {
      show(await queryClient.fetchQuery({ ...scriptQuery(api, id), staleTime: 0 }));
    } catch (fetchError) {
      notify.error(`No se pudo traer la versión de ahora: ${messageForPerson(fetchError)}`);
    }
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

  /** The script a finished request left that is not the one on screen, or none. */
  const newScriptOf = (job: Job): string | undefined =>
    job.outputs
      .filter((ref) => ref.startsWith("script:"))
      .map((ref) => ref.slice("script:".length))
      .filter((id) => id !== openId)
      .at(-1);
  const newScript = useClaudeRequest({
    kind: "script",
    onSaved: refresh,
    onDone: (job) => {
      // reading or correcting another script, the notice is enough
      const id = newScriptOf(job);
      if (id && showsList) openScript(id);
    },
  });
  // what is asked from a script: another hook or its plan change it, another version is a new one that opens
  const aboutScript = useClaudeRequest({
    kind: "script",
    resource: openId ? `script:${openId}` : "script:",
    onSaved: refresh,
    onDone: (job) => {
      const id = newScriptOf(job);
      // writing or reading this one, the notice is enough
      const busy = isEditingOpenScript() || onScreen.current.reading || onScreen.current.unsaved;
      if (id && !busy) openScript(id);
    },
  });

  const askInChat = useAskScriptChat(openId);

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
  function showIfNewer(id: string | null, data: Script | undefined) {
    if (!id || !data || data.id !== id) return;
    const current = onScreen.current;
    if (
      data.id === current.id &&
      ((current.editado !== undefined && data.editado <= current.editado) ||
        isEditingOpenScript() ||
        current.reading ||
        current.unsaved)
    )
      return;
    show(data);
  }
  const onScriptData = useEffectEvent(showIfNewer);
  useEffect(() => {
    onScriptData(openId, script.data);
  }, [openId, script.data]);

  // The open script was deleted elsewhere (from the trash of another tab, or by Claude).
  const onScriptError = useEffectEvent((id: string | null, error: unknown) => {
    if (error instanceof ApiError && error.status === 404 && id && onScreen.current.id === id) {
      notify.info("Este guion se borró (está en la papelera de Guiones).", LONG_TOAST_MS);
      closeScript();
    }
  });
  useEffect(() => onScriptError(openId, script.error), [openId, script.error]);

  // The selection only keeps scripts that are still there.
  const onListData = useEffectEvent(() => {
    selection.keepOnly(listed.map((summary) => summary.id));
    if (preferredFilter && !activeFilter) setFilter(null);
  });
  const listGuiones = list.isSuccess ? list.data.guiones : undefined;
  useEffect(() => {
    if (listGuiones) onListData();
  }, [listGuiones]);

  function refresh(): void {
    void queryClient.invalidateQueries({ queryKey: scriptKeys.list });
    refreshVersions();
    if (openId && !isEditingOpenScript() && !onScreen.current.reading)
      void queryClient.invalidateQueries({ queryKey: scriptKeys.one(openId) });
  }

  function changeIdea(text: string): void {
    composerVersion.current++;
    setIdea(text);
    savePreference(PREPRODUCTION_STORAGE_KEYS.idea, text);
  }

  function changeOrigin(next: ScriptOrigin | null): void {
    composerVersion.current++;
    setOrigin(next);
    savePreference(PREPRODUCTION_STORAGE_KEYS.ideaOrigin, next ? JSON.stringify(next) : null);
  }

  const pinIdea = useMutation({
    mutationFn: async ({ id, draft }: { id: string; draft: string }) => {
      const request = { param: { kind: "ideas", id }, query: { draft } };
      return api.call(api.rpc.api.history[":kind"][":id"].$post(request));
    },
  });

  async function submitIdea(): Promise<void> {
    const text = (ideaField.current?.value ?? idea).trim();
    if (countWords(text) < MIN_IDEA_WORDS) {
      ideaField.current?.focus();
      notify.info(SHORT_IDEA, SHORT_IDEA_TOAST_MS);
      return;
    }
    // the idea stays in the box if Reloop did not take the request, and so does what was written meanwhile
    const version = composerVersion.current;
    let source = origin;
    if (origin?.kind === "idea" && origin.draft) {
      if (pinIdea.isPending) return;
      try {
        const revision = await pinIdea.mutateAsync({ id: origin.id, draft: origin.draft });
        source = {
          kind: "idea",
          id: origin.id,
          title: origin.title,
          ...(revision.draftId ? { draft: revision.draftId } : {}),
        };
      } catch (error) {
        setNotice(`No se pudo confirmar la idea de origen: ${messageForPerson(error)}`);
        return;
      }
    }
    if (composerVersion.current !== version) return;
    if (!(await newScript.send(scriptRequest(seconds, text, source, { intent, shape })))) return;
    setNotice("");
    if (composerVersion.current !== version || (ideaField.current?.value ?? "").trim() !== text) return;
    changeIdea("");
    changeOrigin(null);
  }

  async function canReplaceRequest(): Promise<boolean> {
    if (!idea.trim() && !origin) return true;
    const version = composerVersion.current;
    const accepted = await confirm({
      title: "¿Reemplazar el pedido pendiente?",
      description: "Si aceptás, vas a perder el pedido que tenés sin enviar.",
      confirmLabel: "Reemplazar pedido",
    });
    return accepted && composerVersion.current === version;
  }

  async function bringIdeaBack(text: string, sourceScript: Script): Promise<void> {
    const version = composerVersion.current;
    if (!(await canReplaceRequest())) return;
    let source: ScriptOrigin | null = null;
    if (sourceScript.idea_id && sourceScript.idea_revision) {
      try {
        const revision = await queryClient.fetchQuery(
          revisionQuery(api, { kind: "ideas", id: sourceScript.idea_id }, sourceScript.idea_revision),
        );
        if (revision.draftId) {
          source = {
            kind: "idea",
            id: sourceScript.idea_id,
            title: String(revision.content.title || "Idea sin título"),
            draft: revision.draftId,
          };
        }
      } catch (error) {
        notify.error(`No se pudo recuperar la idea de origen. ${messageForPerson(error)}`);
        return;
      }
    }
    if (onScreen.current.id !== sourceScript.id || composerVersion.current !== version) return;
    changeOrigin(source);
    changeIdea(text);
    openComposer();
  }

  // «Crear guion» on Ideas: the idea goes into the composer, and its id leaves the address
  const onIdeaToScript = useEffectEvent(async (id: string, all: Idea[]) => {
    const chosen = all.find((one) => one.id === id);
    if (chosen && (await canReplaceRequest())) {
      changeIdea(ideaAsScriptIdea(chosen));
      changeOrigin({
        kind: "idea",
        id: chosen.id,
        title: ideaName(chosen),
        ...(chosen.draft ? { draft: chosen.draft.id } : {}),
      });
      ideaField.current?.focus();
    } else if (!chosen) {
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
  const onEpisodeToScript = useEffectEvent(async (id: string, all: Series[]) => {
    const owner = all.find((one) => one.episodes.some((episode) => episode.id === id));
    const chosen = owner?.episodes.find((episode) => episode.id === id);
    if (owner && chosen && (await canReplaceRequest())) {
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
    } else if (!chosen) {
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
  useReadingPosition("scripts", opened?.id ?? null);
  const listening = useScriptListening(SCRIPT_SECTION_ID, opened?.ritmo || wordsPerSecond);
  const [comparingOpenings, setComparingOpenings] = useState(false);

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
          <div className="flex flex-1 items-center justify-between gap-2">
            <span className="text-sm font-medium">Guiones</span>
            <Button variant="outline" size="sm" asChild>
              <Link to="/series">
                <CalendarRange aria-hidden="true" />
                Series
              </Link>
            </Button>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
            <Breadcrumb aria-label="Ruta del guion" className="min-w-0">
              <BreadcrumbList className="flex-nowrap">
                <BreadcrumbItem className="shrink-0">
                  <BreadcrumbLink asChild>
                    <Link to="/preproduction" hash={ALL_SCRIPTS_HASH}>
                      Tus guiones{" "}
                      {scripts.length ? <span className="max-[370px]:sr-only">({scripts.length})</span> : null}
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
          {!selecting && <PullToRefresh onRefresh={() => list.refetch()} />}
          {offNotice}
          <h1 className="mt-1 display-title text-[40px] leading-none sm:text-5xl">Tu próximo guion</h1>
          {list.isSuccess && !scripts.length ? (
            <EmptyState
              title="Contá tu idea abajo"
              icon={<MicrophoneIcon />}
              className="mx-auto mt-10 mb-6 max-w-[340px] py-6"
            >
              El tema, a quién le hablás y algún dato real.
            </EmptyState>
          ) : null}
          {newScript.status}
          <ScriptList
            scripts={listed}
            counts={counts}
            activeFilter={activeFilter}
            toggleFilter={(filter) => {
              selection.clear();
              setFilter(filter === activeFilter ? null : filter);
            }}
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
            sending={newScript.sending || pinIdea.isPending}
            notice={notice}
            onNotice={setNotice}
            origin={origin}
            onDropOrigin={() => changeOrigin(null)}
            onSubmit={() => void submitIdea()}
            textareaRef={ideaField}
          />
        </main>
      ) : (
        <main className="mx-auto flex min-h-[calc(100svh-61px)] max-w-[760px] flex-col px-4 pt-6 sm:px-6 sm:pt-8 xl:max-w-[70rem] [--summary-width:20rem] [--summary-gap:2.5rem] [&>*]:min-w-0">
          {offNotice}
          {aboutScript.status}
          {opened ? (
            <ScriptListeningParts
              // the chat next to it already has the id of the script as its key
              key={`listening-${opened.id}`}
              script={script.data ?? opened}
              listening={listening}
              comparing={comparingOpenings}
              onComparingChange={setComparingOpenings}
              settledRef={scriptSettled}
              ask={askInChat}
              onAskOpening={() => void aboutScript.send(extraHookRequest(opened.titulo))}
              onShowOpenings={() => setUnfolded((current) => ({ ...current, hooks: true }))}
            />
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
                void queryClient.cancelQueries({ queryKey: scriptKeys.one(saved.id), exact: true });
                queryClient.setQueryData(scriptKeys.one(saved.id), saved);
                void queryClient.invalidateQueries({ queryKey: scriptKeys.list });
                refreshVersions();
              }}
              onConflict={() => showCurrent(opened.id)}
              versionsLabel={historyLabel(versions.data)}
              listen={
                <ListenMenu
                  listening={listening}
                  onCompare={
                    (script.data ?? opened).variantes?.length
                      ? () => {
                          listening.close();
                          setComparingOpenings(true);
                        }
                      : undefined
                  }
                />
              }
              onVersions={(asked) => {
                listening.close();
                setOpenProposal(null);
                setOpenRevision(asked?.revision ?? null);
                setOpenNote(asked?.note ?? null);
                setVersionsOpen(true);
              }}
              settledRef={scriptSettled}
              verifyForReading={async () => {
                // staleTime alone would reuse a refresh started before the request to read.
                const query = scriptQuery(api, opened.id);
                await queryClient.cancelQueries({ queryKey: query.queryKey, exact: true });
                return queryClient.fetchQuery({ ...query, staleTime: 0 });
              }}
              askClaude={(request) => void aboutScript.send(request)}
              askingClaude={aboutScript.sending}
              onUseIdea={(text) => void bringIdeaBack(text, opened)}
              onReadingChange={(open) => {
                onScreen.current.reading = open;
                // two voices at once are not understood
                if (open) listening.close();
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
          {opened ? (
            <ScriptChat
              key={opened.id}
              id={opened.id}
              title={plainTextOf(opened.titulo) || "Tu guion"}
              version={historyLabel(versions.data)}
              stamp={versionStamp("scripts", script.data ?? opened)}
              content={{ ...(script.data ?? opened) }}
              limit={timeLimitOf(script.data ?? opened, wordsPerSecond)}
              settledRef={scriptSettled}
              onListen={isShortText(opened.forma) ? undefined : listening.listenSelection}
              proposals={{
                pending: pendingProposals(versions),
                onOpen: (proposal) => openVersions(proposal),
                onVersion: (revision) => openVersions(null, revision),
                onVersions: () => openVersions(),
              }}
            />
          ) : null}
        </main>
      )}
      {opened ? (
        <DocumentHistoryDialog
          open={versionsOpen}
          onOpenChange={setVersionsOpen}
          proposal={openProposal}
          revision={openRevision}
          note={openNote}
          target={{ kind: "scripts", id: opened.id }}
          documentName={plainTextOf(opened.titulo)}
          approved={(script.data ?? opened).estado !== SCRIPT_STATE.review}
          openerId={SCRIPT_VERSIONS_ID}
          onChanged={async () => {
            await showCurrent(opened.id);
            void queryClient.invalidateQueries({ queryKey: scriptKeys.list });
          }}
          onAsk={aboutScript.send}
          onVariant={askInChat}
        />
      ) : null}
      {selecting ? (
        <ScriptBulkBar
          selection={selection}
          allIds={listed.map((one) => one.id)}
          onDelete={(ids) => void deleteScripts(ids)}
        />
      ) : null}
    </SidebarLayout>
  );
}
