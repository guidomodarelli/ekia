/**
 * The state and actions of Variantes de video, shared by the page's pieces through {@link ScaleContext}: which project
 * is open, its board with the Reloop videos matched and the render queue as the kit sees it, the drafts of each
 * builder, the tab, the pins, and everything that changes Reloop (projects, «Generar con Claude», the queue). The
 * rules live in `scale-model.ts`; this file only reads the queries and writes through the API.
 */
import { CUTS_ONLY, JOB_NAME_LENGTH, SCALE_TITLE } from "../../../comun/scale-labels.ts";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ProjectChangeSent } from "../../../server/routes/scale.ts";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import { LIBRARY_KEYS, foldersQuery, videosQuery, type Folder } from "../../api/queries/library.ts";
import {
  SCALE_KEYS,
  VIDEOS_POLL_MS,
  boardQuery,
  helperQuery,
  jobsQuery,
  projectsQuery,
  renderBatch,
  renderOne,
  stylesQuery,
  type Board,
  type ProjectSummary,
  type ProjectUpdateAnswer,
  type RenderBatchAnswer,
  type RenderJob,
  type RenderQueue,
  type VideoStyle,
} from "../../api/queries/scale.ts";
import { messageForPerson, reasonForPerson } from "../../components/api-error-notice.tsx";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import { describeNextAssistant } from "../../../comun/attentive-status.ts";
import { useProjectDialogs } from "../../components/project-dialogs.tsx";
import { useConfirm } from "../../../ui/confirm-dialog.tsx";
import { animateArrival } from "./arrival.ts";
import { copyToClipboard } from "./clipboard.ts";
import { confirmForClaudeContent, confirmRepeatedContent, renderAllContent } from "./confirm-contents.tsx";
import type { AskName } from "../../../ui/prompt-dialog.tsx";
import type { ScaleConfirm } from "./scale-confirm.tsx";
import {
  PROJECT_GROUPS,
  alreadyDone,
  chooseProject,
  itemKey,
  itemsOfVideo,
  jobGroupOf,
  jobActive,
  kitJob,
  matchReloopVideos,
  needsManualWork,
  otherStyleBatch,
  pieceIdsOf,
  piecesOf,
  projectGroupOf,
  projectRequestText,
  renderAllPlan,
  sourceById,
  styleName,
  videoByCode,
  whyNotRenderable,
  type AttentiveNow,
  type DraftItem,
  type ReloopVideoRow,
  type KitJob,
  type ProjectGroupId,
  type ScaleData,
} from "./scale-model.ts";
import {
  AS_ALWAYS,
  STORAGE_KEYS,
  readDraft,
  readDraftStyle,
  readStored,
  writeDraft,
  writeDraftStyle,
  writeStored,
} from "./scale-storage.ts";

/** A projects group's name. */
const groupName = (id: string) => PROJECT_GROUPS.find((group) => group.id === id)?.name ?? id;

/** The least the mascot stays, so sending does not flash. */
const MIN_SENDING_MS = 750;
const MIN_BATCH_SENDING_MS = 950;
/** How long «Mandado a Claude» stays under the builder. */
const NOTICE_MS = 60e3;
/** A board id as the address and the API accept it. */
const BOARD_ID_PATTERN = /^[a-z0-9-]{2,40}$/;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The page's search params, already checked. */
export interface ScaleSearch {
  p?: string;
  elegir?: boolean;
}

/** What the page passes in. */
export interface ScaleControllerDeps {
  search: ScaleSearch;
  /** Changes the address's project (and drops `elegir`). */
  setAddress: (projectId: string | null) => void;
  /** The page's own confirmation (with the mascot while it sends). */
  confirm: ScaleConfirm;
  /** Asks for a name (renaming a project). */
  askName: AskName;
}

/** «Mandado a Claude» under a builder: which request. */
interface BuilderNotice {
  jobId: string;
}

/**
 * Creates the page's state and actions. Call it once, in the page's component.
 *
 * @param deps the address and the page's dialogs.
 * @returns the controller the pieces read with {@link useScale}.
 */
export function useScaleController(deps: ScaleControllerDeps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const attentiveResponse = useAttentiveResponse();
  const projectDialogs = useProjectDialogs();
  const askToConfirm = useConfirm();

  // ---- projects
  const projects = useQuery(projectsQuery(api));
  const projectList: ProjectSummary[] = projects.isSuccess ? projects.data : [];
  const [lastProject, setLastProject] = useState(() => readStored(STORAGE_KEYS.project) ?? "");
  const projectId = projects.isSuccess ? chooseProject(projects.data, deps.search.p, lastProject) : null;
  const [showAll, setShowAllState] = useState(() => readStored(STORAGE_KEYS.showAll) === "1");

  // ---- the open board and what it reads
  const board = useQuery({ ...boardQuery(api, projectId ?? ""), enabled: !!projectId });
  const boardData: Board | null = board.isSuccess ? board.data : null;
  const hasBuilder = !!boardData?.armador;
  const videos = useQuery({ ...videosQuery(api), refetchInterval: VIDEOS_POLL_MS });
  const folders = useQuery(foldersQuery(api));
  const styles = useQuery(stylesQuery(api));
  const videoList: ReloopVideoRow[] = videos.data ?? [];
  const folderList: Folder[] = folders.data ?? [];
  const styleList: VideoStyle[] = styles.isSuccess ? styles.data : [];
  const jobs = useQuery({
    ...jobsQuery(api, projectId ?? "", (list) => list.some(jobActive)),
    enabled: !!projectId && hasBuilder,
  });
  const rawJobs = jobs.data?.trabajos ?? [];
  const libraryIds = new Set(videoList.map((video) => video.vid));
  const finishedNotListed = videos.data
    ? rawJobs.flatMap((job) => (job.vid && !libraryIds.has(job.vid) ? [job.vid] : [])).join(",")
    : "";
  const hasActiveJobs = rawJobs.some(jobActive);
  const watchBoard = hasBuilder && finishedNotListed && !hasActiveJobs ? projectId : null;
  const helper = useQuery({
    ...helperQuery(api, watchBoard),
    enabled: hasBuilder && !!videos.data && !!jobs.data,
    // The worker's status is shared, the queue version belongs only to the requested board.
    placeholderData: (previous) => previous && { alive: previous.alive },
  });
  const helperAlive = helper.isSuccess && helper.data.alive;
  const queueVersion = jobs.data?.queueVersion;
  // Ignore the cached heartbeat from before the most recent queue read.
  const observedVersion = helper.dataUpdatedAt > jobs.dataUpdatedAt ? helper.data?.queueVersion : undefined;
  // A missing query is not an empty library. Keep the last good result if a refresh fails.
  const ready = videos.data && folders.data && (!hasBuilder || (jobs.data && (!hasActiveJobs || !helper.isPending)));
  const syncError = [videos, folders, ...(hasBuilder ? [jobs] : []), ...(watchBoard ? [helper] : [])].find(
    (query) => query.isError,
  );

  // ---- other boards: the pieces imported into a draft and the importer's list
  const [wantedBoards, setWantedBoards] = useState<string[]>([]);
  const otherQueries = useQueries({
    queries: wantedBoards.map((id) => ({ ...boardQuery(api, id), refetchInterval: false as const })),
  });
  const otherBoards: Record<string, Board> = {};
  for (const result of otherQueries)
    if (result.isSuccess && result.data.fuentes.length) otherBoards[result.data.id] = result.data;
  const otherBoardsLoading = otherQueries.some((result) => result.isPending);
  const otherBoardsError = otherQueries.find((result) => result.isError)?.error ?? null;
  const wantBoards = (ids: readonly (string | undefined)[]) => {
    const valid = [...new Set(ids.filter((id): id is string => !!id && BOARD_ID_PATTERN.test(id)))];
    if (!valid.length) return;
    setWantedBoards((current) => {
      const missing = valid.filter((id) => !current.includes(id));
      return missing.length ? [...current, ...missing] : current;
    });
  };

  const reloop = boardData ? matchReloopVideos(boardData, videoList, folderList, rawJobs) : {};
  /** «Now» for the queue: when it (or the helper's state) was read last, so a render stays pure. */
  const queueReadAt = Math.max(jobs.dataUpdatedAt, helper.dataUpdatedAt);
  const data: ScaleData | null =
    boardData && ready
      ? {
          board: boardData,
          otherBoards,
          reloop,
          jobs: rawJobs.map((job) => kitJob(job, helperAlive, queueReadAt)),
        }
      : null;
  const folderName = folderList.find((folder) => folder.id === boardData?.carpeta)?.name ?? "tu carpeta";
  const updatedAt = videos.isSuccess && videos.dataUpdatedAt ? videos.dataUpdatedAt : null;

  // The library may not have listed a fresh delivery yet.
  useEffect(() => {
    if (finishedNotListed) void queryClient.invalidateQueries({ queryKey: LIBRARY_KEYS.videos });
  }, [finishedNotListed, queryClient]);

  // A trashed delivery stops polling, but another device can request a replacement at any time.
  useEffect(() => {
    if (watchBoard && observedVersion !== undefined && observedVersion !== queueVersion)
      void queryClient.invalidateQueries({ queryKey: SCALE_KEYS.jobs(watchBoard) });
  }, [watchBoard, observedVersion, queueVersion, queryClient]);

  // ---- «Claude atento»: the same state as the floating button
  const assistantStatus = describeNextAssistant(attentiveResponse);
  const attentive: AttentiveNow = {
    on: !!attentiveResponse?.enabled,
    listening: assistantStatus.estado === "vivo",
    working: !!attentiveResponse?.working,
    unavailable:
      assistantStatus.estado === "falta" || assistantStatus.estado === "arranca" || assistantStatus.estado === "sin"
        ? assistantStatus.detalle
        : "",
    progress: attentiveResponse?.progress ?? null,
  };

  // ---- drafts: one per sheet, kept in this browser
  const [drafts, setDrafts] = useState<Record<string, DraftItem[]>>({});
  /** The drafts as the last handler left them (two taps in a row read each other's change before a render). */
  const latestDrafts = useRef<Record<string, DraftItem[]>>({});
  const draftKey = (sourceId: string) => `${projectId ?? ""}/${sourceId}`;
  const loadedSources = boardData ? boardData.fuentes.map((source) => source.id).join("|") : "";
  const loadedBoardId = boardData?.id ?? "";
  useEffect(() => {
    if (!loadedBoardId) return;
    const next: Record<string, DraftItem[]> = {};
    for (const sourceId of loadedSources.split("|").filter(Boolean))
      next[`${loadedBoardId}/${sourceId}`] = readDraft(loadedBoardId, sourceId);
    latestDrafts.current = { ...latestDrafts.current, ...next };
    setDrafts((all) => ({ ...all, ...next }));
    const imported = Object.values(next).flatMap((items) => items.map((item) => item.de));
    const valid = [...new Set(imported.filter((id): id is string => !!id && BOARD_ID_PATTERN.test(id)))];
    if (valid.length)
      setWantedBoards((current) => {
        const missing = valid.filter((id) => !current.includes(id));
        return missing.length ? [...current, ...missing] : current;
      });
  }, [loadedBoardId, loadedSources]);
  /** The draft shown now (while rendering). */
  const draftOf = (sourceId: string): DraftItem[] => drafts[draftKey(sourceId)] ?? [];
  /** The draft as it is right now (in a handler, after an earlier change of the same tap). */
  const currentDraftOf = (sourceId: string): DraftItem[] => latestDrafts.current[draftKey(sourceId)] ?? [];
  const [builderErrors, setBuilderErrors] = useState<Record<string, string>>({});
  const setDraft = (sourceId: string, items: DraftItem[]) => {
    if (!projectId) return;
    const key = `${projectId}/${sourceId}`;
    latestDrafts.current = { ...latestDrafts.current, [key]: items };
    setDrafts((all) => ({ ...all, [key]: items }));
    writeDraft(projectId, sourceId, items);
    // what Reloop refused was the variant as it was
    setBuilderErrors((all) => (all[sourceId] ? { ...all, [sourceId]: "" } : all));
    wantBoards(items.map((item) => item.de));
  };
  const [draftStyles, setDraftStyles] = useState<Record<string, string>>({});
  const draftStyle = (sourceId: string): string => {
    const chosen = draftStyles[draftKey(sourceId)];
    if (chosen !== undefined) return chosen;
    return boardData ? readDraftStyle(boardData.id, sourceId, boardData.modo, boardData.estilo) : AS_ALWAYS;
  };
  const setDraftStyle = (sourceId: string, value: string) => {
    if (!projectId) return;
    setDraftStyles((all) => ({ ...all, [`${projectId}/${sourceId}`]: value }));
    writeDraftStyle(projectId, sourceId, value);
  };

  // ---- what the page shows
  const [filter, setFilterState] = useState(() => readStored(STORAGE_KEYS.filter) || "todo");
  const activeFilter = (() => {
    if (!boardData || filter === "todo") return "todo";
    if (boardData.grupos.some((group) => group.id === filter)) return filter;
    if (filter === "renderizando" && boardData.armador) return filter;
    return "todo"; // the saved tab belonged to another board
  })();
  const setFilter = (value: string) => {
    setFilterState(value);
    writeStored(STORAGE_KEYS.filter, value);
  };
  const [expanded, setExpanded] = useState<string | null>(null);
  const [pinned, setPinned] = useState(() => ({
    sheet: readStored(STORAGE_KEYS.pinSheet) === "1",
    builder: readStored(STORAGE_KEYS.pinBuilder) === "1",
  }));
  const togglePin = (which: "sheet" | "builder") => {
    const next = { ...pinned, [which]: !pinned[which] };
    setPinned(next);
    writeStored(which === "sheet" ? STORAGE_KEYS.pinSheet : STORAGE_KEYS.pinBuilder, next[which] ? "1" : "0");
  };
  const [sending, setSending] = useState<string | null>(null);
  const [notices, setNotices] = useState<Record<string, BuilderNotice>>({});
  const [hiddenJob, setHiddenJob] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  /** The sheet whose variant the preview plays, and the one the importer adds to. */
  const [previewSource, setPreviewSource] = useState<string | null>(null);
  const [importerSource, setImporterSource] = useState<string | null>(null);

  // ---- the queue in the cache
  const putJobs = (changed: readonly RenderJob[], removed: readonly string[] = []) => {
    if (!projectId) return;
    queryClient.setQueryData<RenderQueue>(SCALE_KEYS.jobs(projectId), (queue) => {
      const next = (queue?.trabajos ?? []).filter((job) => !removed.includes(job.id));
      for (const job of changed) {
        const index = next.findIndex((existing) => existing.id === job.id);
        if (index >= 0) next[index] = job;
        else next.push(job);
      }
      return { trabajos: next, queueVersion: queue?.queueVersion ?? null };
    });
  };

  // ---- projects
  function goToProject(id: string) {
    writeStored(STORAGE_KEYS.project, id);
    setLastProject(id);
    setExpanded(null);
    deps.setAddress(id);
  }

  /** Saves a project's changes and puts the answer in the caches. It throws what Reloop said. */
  async function saveProject(id: string, changes: ProjectChangeSent): Promise<ProjectUpdateAnswer> {
    const answer: ProjectUpdateAnswer = await api.call(
      api.rpc.api.scale[":board"].$patch({ param: { board: id }, json: changes }),
    );
    const saved = answer.tablero;
    queryClient.setQueryData<ProjectSummary[]>(SCALE_KEYS.projects, (list) =>
      (list ?? []).map((project) =>
        project.id === id
          ? {
              ...project,
              nombre: saved.nombre,
              grupo: saved.grupo ?? null,
              oculto: !!saved.oculto,
              modo: saved.modo ?? null,
              estilo: saved.estilo ?? null,
              pedido: saved.pedido ? (saved.pedido.estado ?? null) : (project.pedido ?? null),
            }
          : project,
      ),
    );
    queryClient.setQueryData<Board>(SCALE_KEYS.board(id), (current) =>
      current
        ? {
            ...current,
            nombre: saved.nombre,
            grupo: saved.grupo ?? null,
            oculto: !!saved.oculto,
            modo: saved.modo ?? null,
            estilo: saved.estilo ?? null,
            ...(saved.pedido ? { pedido: saved.pedido } : {}),
          }
        : current,
    );
    return answer;
  }

  async function updateProject(id: string, changes: ProjectChangeSent, okText?: string) {
    try {
      const answer = await saveProject(id, changes);
      if (okText) notify.info(okText);
      return answer;
    } catch (updateError) {
      console.error(`scale:updateProject no se pudo guardar el proyecto ${id}`, updateError);
      notify.error(`No se pudo guardar: ${messageForPerson(updateError)}`);
      return null;
    }
  }

  function moveProject(project: ProjectSummary, group: ProjectGroupId) {
    if (projectGroupOf(project) === group) return;
    void updateProject(project.id, { grupo: group }, `Movido a ${groupName(group)}`);
  }

  async function renameProject(project: ProjectSummary) {
    await deps.askName({
      title: "Nombre del proyecto",
      confirmLabel: "Guardar",
      value: project.nombre,
      // the dialog stays open with the name if Reloop refuses it
      check: async (candidate) => {
        if (!candidate) return "Poné un nombre para el proyecto";
        if (candidate === project.nombre) return null;
        try {
          await saveProject(project.id, { nombre: candidate });
        } catch (renameError) {
          console.error(`scale:renameProject no se pudo cambiar el nombre del proyecto ${project.id}`, renameError);
          return reasonForPerson(renameError);
        }
        notify.info("Listo, le cambiaste el nombre");
        return null;
      },
    });
  }

  async function deleteProject(project: ProjectSummary) {
    const yes = await askToConfirm({
      title: `¿Eliminar "${project.nombre}"?`,
      description: "La grabación y sus variantes quedan en la Biblioteca.",
      confirmLabel: "Eliminar",
    });
    if (!yes) return;
    try {
      await api.call(api.rpc.api.scale[":board"].$delete({ param: { board: project.id } }));
      queryClient.setQueryData<ProjectSummary[]>(SCALE_KEYS.projects, (list) =>
        (list ?? []).filter((candidate) => candidate.id !== project.id),
      );
      if (projectId === project.id) {
        writeStored(STORAGE_KEYS.project, "");
        setLastProject("");
        deps.setAddress(null);
      }
      notify.info(`Eliminado: ${project.nombre}`);
      void queryClient.invalidateQueries({ queryKey: SCALE_KEYS.projects });
    } catch (deleteError) {
      console.error(`scale:deleteProject no se pudo eliminar el proyecto ${project.id}`, deleteError);
      notify.error(`No se pudo eliminar: ${messageForPerson(deleteError)}`);
    }
  }

  function newProject() {
    projectDialogs.openProject({ origin: "escala" });
  }

  function folderToProject(folder: Folder, group?: ProjectGroupId) {
    projectDialogs.openProject({ folder, origin: "carpeta", ...(group ? { group } : {}) });
  }

  function setShowAll(value: boolean) {
    setShowAllState(value);
    writeStored(STORAGE_KEYS.showAll, value ? "1" : "0");
  }

  // ---- a new project: the raw video, how Claude works it, the request
  function loadRaw() {
    if (!boardData) return;
    const current = boardData;
    projectDialogs.openProject({
      projectId: current.id,
      rawFolderId: current.crudosCarpeta || current.carpeta || null,
      stayOnPage: true,
    });
  }

  async function chooseProjectMode(current: Board | null = boardData) {
    if (!current) return;
    const choice = await projectDialogs.chooseMode({
      title: "¿Cómo lo trabaja Faro?",
      current: { mode: current.modo ?? null, style: current.estilo ?? null },
      confirmLabel: current.fuentes.length ? "Listo" : "Listo, que lo arme",
      text: "Podés combinar las mejores tomas o pedir un video por gancho con el estilo que elijas. Podés cambiarlo después.",
    });
    if (!choice) return;
    const answer = await updateProject(current.id, {
      modo: choice.mode,
      ...(choice.style ? { estilo: choice.style } : {}),
    });
    if (answer?.tablero.pedido?.estado === "aclaude")
      notify.info(
        attentive.listening
          ? "Listo: Faro ya lo toma"
          : attentive.working
            ? "Listo: Faro lo toma cuando termine lo que está haciendo"
            : "Listo: empieza cuando Faro esté prendido",
      );
  }

  // arrived from Guiones (or from «Nuevo proyecto») with the raw video loaded: ask how Claude works it, once
  const arrivedBoard = deps.search.elegir && boardData && deps.search.p === boardData.id ? boardData : null;
  const handledArrival = useRef<string | null>(null);
  useEffect(() => {
    if (!arrivedBoard || handledArrival.current === arrivedBoard.id) return;
    handledArrival.current = arrivedBoard.id;
    deps.setAddress(arrivedBoard.id);
    if (arrivedBoard.pedido && !arrivedBoard.modo) void chooseProjectMode(arrivedBoard);
  });

  // the sheet Claude was making arrived: say it (the board query polls while it waits)
  const waitingBoard = useRef<string | null>(null);
  const sheetReady = boardData ? boardData.fuentes.length > 0 : false;
  const boardMode = boardData?.modo ?? null;
  useEffect(() => {
    if (!loadedBoardId) return;
    if (sheetReady && waitingBoard.current === loadedBoardId) {
      notify.info(
        boardMode === "estilo" ? "Listo: Faro armó la ficha y los videos" : "Listo: Faro ya separó las piezas",
      );
      void queryClient.invalidateQueries({ queryKey: SCALE_KEYS.projects });
    }
    waitingBoard.current = sheetReady ? null : loadedBoardId;
  }, [loadedBoardId, sheetReady, boardMode, queryClient]);

  const copyRequest = (): Promise<boolean> =>
    boardData
      ? copyToClipboard(projectRequestText(boardData, folderName, styleList, location.origin))
      : Promise.resolve(false);

  // ---- «Generar con Claude»
  async function renderDraft(sourceId: string, items: DraftItem[], origin: HTMLElement | null): Promise<boolean> {
    const current = data;
    const source = current && sourceById(current.board, sourceId);
    if (!current || !source || !items.length || sending) return false;
    const boardId = current.board.id;
    const ids = items.map((item) => itemKey(item, boardId));
    const forClaude = needsManualWork(items, boardId);
    const whyNot = whyNotRenderable(current, source, items);
    if (whyNot) {
      notify.error(whyNot);
      return false;
    }
    const sameOnes =
      forClaude && items.some((item) => item.nuevo || item.nota)
        ? []
        : alreadyDone(current, sourceId, ids).filter((match) => match.same);
    if (sameOnes.length) {
      const inQueue = sameOnes.every((match) => match.active && !match.vid);
      const yes = await deps.confirm.ask(confirmRepeatedContent(sameOnes, inQueue));
      deps.confirm.close();
      if (!yes || inQueue) return false;
    }
    if (forClaude) {
      const yes = await deps.confirm.ask(confirmForClaudeContent(current, items));
      deps.confirm.close();
      if (!yes) return false;
    }
    setSending(sourceId);
    setBuilderErrors((all) => ({ ...all, [sourceId]: "" }));
    const started = performance.now();
    const style = draftStyle(sourceId);
    let created: RenderJob | null = null;
    let failure = "";
    try {
      created = (
        await renderOne(api, boardId, {
          fuente: sourceId,
          piezas: ids,
          ...(forClaude ? { pasos: items } : {}),
          ...(style !== AS_ALWAYS ? { estilo: style } : {}),
        })
      ).trabajo;
    } catch (renderError) {
      console.error(`scale:renderDraft no se pudo mandar la variante de ${boardId}/${sourceId}`, renderError);
      failure = messageForPerson(renderError);
    }
    await sleep(Math.max(0, MIN_SENDING_MS - (performance.now() - started)));
    setSending(null);
    if (!created) {
      setBuilderErrors((all) => ({ ...all, [sourceId]: failure || "No se pudo mandar" }));
      return false;
    }
    const job = created;
    const from = origin?.getBoundingClientRect() ?? null;
    const group = jobGroupOf(current.board);
    if (activeFilter !== "todo" && activeFilter !== group) setFilter(group);
    setNotices((all) => ({ ...all, [sourceId]: { jobId: job.id } }));
    setTimeout(
      () =>
        setNotices((all) => {
          if (all[sourceId]?.jobId !== job.id) return all;
          return Object.fromEntries(Object.entries(all).filter(([shownFor]) => shownFor !== sourceId));
        }),
      NOTICE_MS,
    );
    setDraft(sourceId, []);
    setExpanded(null);
    setHiddenJob(job.id);
    putJobs([job]);
    await animateArrival(from, `job_${job.id}`);
    setHiddenJob(null);
    return true;
  }

  /** Sends to Claude the videos of the open tab that can be made (after confirming) or just one of them. */
  async function renderVideos(sourceId: string, onlyCode?: string) {
    const current = data;
    const source = current && sourceById(current.board, sourceId);
    if (!current || !source || sending) return;
    const plan = renderAllPlan(current, source, activeFilter);
    const chosen = onlyCode ? plan.ready.filter((video) => video.code === onlyCode) : plan.ready;
    if (!chosen.length) return;
    if (!onlyCode) {
      const yes = await deps.confirm.ask(renderAllContent(current, plan));
      if (!yes) return;
      deps.confirm.sending(`Mandando ${chosen.length} video${chosen.length > 1 ? "s" : ""} a Faro…`);
    }
    setSending(sourceId);
    const started = performance.now();
    let answer: RenderBatchAnswer | null = null;
    let failure = "";
    try {
      answer = await renderBatch(api, current.board.id, {
        fuente: sourceId,
        lote: chosen.map((video) => ({
          codigo: video.code,
          piezas: pieceIdsOf(current.board, video),
          nombre: (video.nombre || video.code).slice(0, JOB_NAME_LENGTH),
        })),
      });
    } catch (renderError) {
      console.error(`scale:renderVideos no se pudo mandar el lote de ${current.board.id}/${sourceId}`, renderError);
      failure = messageForPerson(renderError);
    }
    await sleep(Math.max(0, MIN_BATCH_SENDING_MS - (performance.now() - started)));
    deps.confirm.close();
    setSending(null);
    if (!answer) {
      notify.error(`No se pudo mandar: ${failure}`);
      return;
    }
    putJobs(answer.trabajos ?? []);
    setExpanded(null);
    const leftovers = (answer.omitidos ?? []).filter((skipped) => skipped.motivo !== "ya estaba en la cola");
    if (leftovers.length || answer.lleno)
      notify.error(
        `${answer.creados} video${answer.creados === 1 ? "" : "s"} mandado${answer.creados === 1 ? "" : "s"} a Faro. ` +
          [answer.lleno ?? "", ...leftovers.map((skipped) => `${skipped.nombre}: ${skipped.motivo}`)]
            .filter(Boolean)
            .join(" · "),
      );
  }

  async function jobAction({ id: jobId, vid }: KitJob, operation: "delete" | "retry") {
    if (!projectId) return;
    try {
      const answer = await api.call(
        api.rpc.api.scale[":board"].render[":job"][":operation"].$post({
          param: { board: projectId, job: jobId, operation },
          json: operation === "retry" && vid ? { vid } : {},
        }),
      );
      if (operation === "delete") putJobs([], [jobId]);
      else if (answer.trabajo) putJobs([answer.trabajo]);
      setExpanded(null);
    } catch (jobError) {
      console.error(`scale:jobAction ${operation} falló para ${projectId}/${jobId}`, jobError);
      notify.error(
        `${operation === "delete" ? "No se pudo descartar" : "No se pudo reintentar"}: ${messageForPerson(jobError)}`,
      );
    }
  }

  // ---- «Otro estilo»
  function askStyle(title: string, text: string, cutsDescription: string) {
    return projectDialogs.chooseMode({
      title,
      confirmLabel: "Pedírselo a Faro",
      current: { mode: "estilo" },
      text,
      cutsDescription,
      styledDescription: "Faro los edita completos con la skill que elijas: subtítulos, zooms, cortes con ritmo.",
    });
  }

  async function otherStyleForVideo(code: string) {
    const current = data;
    const video = current && videoByCode(current, code);
    if (!current || !video) return;
    const source = sourceById(current.board, video.fuente);
    if (!source?.versiones) return notify.error("Este contenido no tiene armador: pedíselo a Faro en un chat");
    if (piecesOf(current.board, video).some((piece) => piece.winner))
      return notify.error("Falta elegir el gancho ganador de este video");
    const choice = await askStyle(
      "Este video con otro estilo",
      "Faro lo hace de nuevo, con la misma grabación y el estilo que elijas. El que ya está no se toca: sale como un video nuevo.",
      "Este mismo video, solo con los cortes: sin zoom, sin subtítulos, sin retoques.",
    );
    if (!choice) return;
    const items = itemsOfVideo(current, video);
    const style = choice.mode === "cortes" ? "" : (choice.style ?? "");
    const name = `${video.nombre || current.reloop[code]?.title || code} · ${style ? styleName(style, styleList) : CUTS_ONLY}`;
    try {
      const answer = await renderOne(api, current.board.id, {
        fuente: source.id,
        piezas: items.map((item) => itemKey(item, current.board.id)),
        ...(needsManualWork(items, current.board.id) ? { pasos: items } : {}),
        nombre: name.slice(0, JOB_NAME_LENGTH),
        estilo: style,
      });
      putJobs([answer.trabajo]);
      notify.info(`Listo: Faro lo hace ${style ? `con estilo ${styleName(style, styleList)}` : "solo con cortes"}.`);
    } catch (renderError) {
      console.error(`scale:otherStyleForVideo no se pudo pedir ${current.board.id}/${code}`, renderError);
      notify.error(`No se pudo pedir: ${messageForPerson(renderError)}`);
    }
  }

  async function otherStyleForSource(sourceId: string) {
    const current = data;
    const source = current && sourceById(current.board, sourceId);
    if (!current || !source) return;
    const { batch, fromHooks } = otherStyleBatch(current, source);
    if (!batch.length) return notify.error("Esta ficha todavía no tiene ganchos listos");
    const many = batch.length > 1;
    const choice = await askStyle(
      fromHooks
        ? many
          ? `Un video por gancho (${batch.length})`
          : "Un video con este gancho"
        : many
          ? `Los ${batch.length} videos con otro estilo`
          : "Este video con otro estilo",
      fromHooks
        ? "Faro arma un video por gancho (cada gancho con el cuerpo y el primer cierre) editado con el estilo que elijas. Después los podés cambiar en el armador."
        : `Faro hace de nuevo ${many ? `los ${batch.length} videos de esta grabación` : "el video de esta grabación"} con el estilo que elijas. Los que ya están no se tocan: salen como videos nuevos.`,
      fromHooks
        ? "Un video por gancho, solo con los cortes: sin zoom, sin subtítulos, sin retoques."
        : "Los mismos videos, solo con los cortes: sin zoom, sin subtítulos, sin retoques.",
    );
    if (!choice) return;
    const style = choice.mode === "cortes" ? "" : (choice.style ?? "");
    const suffix = style ? styleName(style, styleList) : CUTS_ONLY;
    try {
      const answer = await renderBatch(api, current.board.id, {
        fuente: sourceId,
        estilo: style,
        lote: batch
          .slice(0, 30)
          .map((entry) => ({ ...entry, nombre: `${entry.nombre} · ${suffix}`.slice(0, JOB_NAME_LENGTH) })),
      });
      putJobs(answer.trabajos ?? []);
      const skipped = answer.omitidos ?? [];
      notify.info(
        `${answer.creados || 0} pedido${answer.creados === 1 ? "" : "s"} a Faro` +
          (skipped.length ? ` · ${skipped.length} no: ${skipped[0]?.motivo ?? ""}` : ""),
      );
    } catch (renderError) {
      console.error(`scale:otherStyleForSource no se pudo pedir ${current.board.id}/${sourceId}`, renderError);
      notify.error(`No se pudo pedir: ${messageForPerson(renderError)}`);
    }
  }

  /** Puts a video's pieces in its sheet's builder («Abrir en el armador»). */
  function openInBuilder(code: string) {
    const current = data;
    const video = current && videoByCode(current, code);
    if (!current || !video) return;
    setDraft(video.fuente, itemsOfVideo(current, video));
    document
      .querySelector(`[data-builder="${CSS.escape(video.fuente)}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const noticeOf = (sourceId: string): KitJob | null => {
    const notice = notices[sourceId];
    if (!notice) return null;
    return data?.jobs.find((job) => job.id === notice.jobId) ?? null;
  };

  // the tab's title
  useEffect(() => {
    document.title = `${SCALE_TITLE} | Reloop`;
  }, []);

  return {
    projects,
    projectList,
    projectId,
    board,
    boardData,
    data,
    syncError,
    styleList,
    folderList,
    folderName,
    updatedAt,
    attentive,
    showAll,
    setShowAll,
    otherBoards,
    otherBoardsLoading,
    otherBoardsError,
    wantBoards,
    draftOf,
    currentDraftOf,
    setDraft,
    draftStyle,
    setDraftStyle,
    activeFilter,
    setFilter,
    expanded,
    setExpanded,
    pinned,
    togglePin,
    sending,
    builderErrors,
    noticeOf,
    hiddenJob,
    highlighted,
    setHighlighted,
    previewSource,
    setPreviewSource,
    importerSource,
    setImporterSource,
    goToProject,
    updateProject,
    moveProject,
    renameProject,
    deleteProject,
    newProject,
    folderToProject,
    loadRaw,
    chooseProjectMode: () => chooseProjectMode(),
    copyRequest,
    renderDraft,
    renderVideos,
    jobAction,
    otherStyleForVideo,
    otherStyleForSource,
    openInBuilder,
  };
}

/** The controller the page's pieces share. */
export type ScaleController = ReturnType<typeof useScaleController>;

export const ScaleContext = createContext<ScaleController | null>(null);

/**
 * The page's controller (inside {@link ScaleContext}).
 *
 * @returns the controller.
 * @throws when used outside the page.
 */
export function useScale(): ScaleController {
  const controller = useContext(ScaleContext);
  if (!controller) throw new Error("useScale: falta <ScaleContext> alrededor (scale-page.tsx)");
  return controller;
}
