/**
 * The state and actions of Contenido a escala, shared by the page's pieces through {@link ScaleContext}: which project
 * is open, its board with the Felia videos matched and the render queue as the kit sees it, the drafts of each
 * builder, the tab, the pins, and everything that changes Felia (projects, «Renderizar con Claude», the queue). The
 * rules live in `scale-model.ts`; this file only reads the queries and writes through the API.
 */
import { useQueries, useQuery, useQueryClient } from "@tanstack/solid-query";
import { createContext, createEffect, createMemo, createSignal, flush, useContext, type Accessor } from "solid-js";
import { useApi } from "../../api/api-context.tsx";
import { LIBRARY_KEYS, foldersQuery, videosQuery, type Folder } from "../../api/queries/library.ts";
import {
  SCALE_KEYS,
  VIDEOS_POLL_MS,
  boardQuery,
  helperQuery,
  jobsQuery,
  projectsQuery,
  stylesQuery,
  type Board,
  type ProjectSummary,
  type ProjectUpdateAnswer,
  type RenderBatchAnswer,
  type RenderJob,
  type RenderOneAnswer,
  type VideoStyle,
} from "../../api/queries/scale.ts";
import { messageForPerson } from "../../components/api-error-notice.tsx";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import type { Dialogs } from "../library/dialogs.tsx";
import type { Toaster } from "../library/toaster.tsx";
import type { Confirm } from "./confirm-dialog.tsx";
import { chooseMode, openProject } from "./felia-project.ts";
import { animateArrival } from "./arrival.ts";
import {
  PROJECT_GROUPS,
  alreadyDone,
  chooseProject,
  itemKey,
  itemsOfVideo,
  jobGroupOf,
  jobKey,
  kitJob,
  matchFeliaVideos,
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
  type FeliaVideoRow,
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
import { confirmForClaudeContent, confirmRepeatedContent, renderAllContent } from "./confirm-contents.tsx";
import { copyToClipboard } from "./clipboard.ts";

/** A projects group's name. */
const groupName = (id: string) => PROJECT_GROUPS.find((group) => group.id === id)?.name ?? id;

/** The least the mascot stays, so sending does not flash. */
const MIN_SENDING_MS = 750;
const MIN_BATCH_SENDING_MS = 950;
/** How long «Mandado a Claude» stays under the builder. */
const NOTICE_MS = 60e3;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What the page passes in. */
export interface ScaleControllerDeps {
  search: Accessor<{ p?: string; elegir?: boolean }>;
  /** Changes the address's project (and drops `elegir`). */
  setAddress: (projectId: string | null) => void;
  toaster: Toaster;
  dialogs: Dialogs;
  confirm: Confirm;
}

/** «Mandado a Claude» under a builder: when, and which request. */
interface BuilderNotice {
  at: number;
  jobId: string;
}

/**
 * Creates the page's state and actions. Call it inside the page's component.
 *
 * @param deps the address, the notices and the dialogs.
 * @returns the controller the pieces read with {@link useScale}.
 */
export function createScaleController(deps: ScaleControllerDeps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const attentiveResponse = useAttentiveResponse();

  // ---- projects
  const projects = useQuery(() => projectsQuery(api));
  const projectList = createMemo((): ProjectSummary[] => (projects.isSuccess ? projects.data : []));
  const [lastProject, setLastProject] = createSignal(readStored(STORAGE_KEYS.project) ?? "");
  const projectId = createMemo(() =>
    projects.isSuccess ? chooseProject(projects.data, deps.search().p, lastProject()) : null,
  );
  const [showAll, setShowAllSignal] = createSignal(readStored(STORAGE_KEYS.showAll) === "1");

  // ---- the open board and what it reads
  const board = useQuery(() => ({ ...boardQuery(api, projectId() ?? ""), enabled: !!projectId() }));
  const boardData = createMemo((): Board | null => (board.isSuccess ? board.data : null));
  const hasBuilder = createMemo(() => !!boardData()?.armador);
  const videos = useQuery(() => ({ ...videosQuery(api), refetchInterval: VIDEOS_POLL_MS }));
  const folders = useQuery(() => foldersQuery(api));
  const styles = useQuery(() => stylesQuery(api));
  const helper = useQuery(() => ({ ...helperQuery(api), enabled: hasBuilder() }));
  const helperAlive = createMemo(() => (helper.isSuccess ? helper.data : !helper.isError));
  const videoList = createMemo((): FeliaVideoRow[] => (videos.isSuccess ? videos.data : []));
  const folderList = createMemo((): Folder[] => (folders.isSuccess ? folders.data : []));
  const styleList = createMemo((): VideoStyle[] => (styles.isSuccess ? styles.data : []));
  const rawJobsRef: { felia: Record<string, unknown> } = { felia: {} };
  const jobs = useQuery(() => ({
    ...jobsQuery(api, projectId() ?? "", (list) => {
      const current = boardData();
      return list.some(
        (job) =>
          (!job.vid && job.estado !== "error") || (!!job.vid && !!current && !rawJobsRef.felia[jobKey(current, job)]),
      );
    }),
    enabled: !!projectId() && hasBuilder(),
  }));
  const rawJobs = createMemo((): RenderJob[] => (jobs.isSuccess ? jobs.data : []));

  // ---- other boards: the pieces imported into a draft and the importer's list
  const [wantedBoards, setWantedBoards] = createSignal<string[]>([]);
  const otherQueries = useQueries(() => ({
    queries: wantedBoards().map((id) => ({ ...boardQuery(api, id), refetchInterval: false as const })),
  }));
  const otherBoards = createMemo((): Record<string, Board> => {
    const out: Record<string, Board> = {};
    for (const result of otherQueries)
      if (result.isSuccess && result.data.fuentes.length) out[result.data.id] = result.data;
    return out;
  });
  const otherBoardsLoading = createMemo(() => otherQueries.some((result) => result.isPending));
  const otherBoardsError = createMemo(() => otherQueries.find((result) => result.isError)?.error ?? null);
  const wantBoards = (ids: readonly (string | undefined)[]) => {
    const valid = [...new Set(ids.filter((id): id is string => !!id && /^[a-z0-9-]{2,40}$/.test(id)))];
    if (!valid.length) return;
    setWantedBoards((current) => {
      const missing = valid.filter((id) => !current.includes(id));
      return missing.length ? [...current, ...missing] : current;
    });
  };

  const felia = createMemo(() => {
    const current = boardData();
    if (!current) return {};
    const matched = matchFeliaVideos(current, videoList(), folderList(), rawJobs());
    rawJobsRef.felia = matched;
    return matched;
  });
  const data = createMemo((): ScaleData | null => {
    const current = boardData();
    if (!current) return null;
    const now = Date.now();
    return {
      board: current,
      otherBoards: otherBoards(),
      felia: felia(),
      jobs: rawJobs().map((job) => kitJob(job, helperAlive(), now)),
    };
  });
  const folderName = createMemo(
    () => folderList().find((folder) => folder.id === boardData()?.carpeta)?.name ?? "tu carpeta",
  );
  const updatedAt = createMemo(() => (videos.isSuccess && videos.dataUpdatedAt ? videos.dataUpdatedAt : null));

  // a finished variant not in Felia's list yet: read the list again (it shows as «Revisar»)
  createEffect(
    () => {
      const current = boardData();
      return current ? rawJobs().some((job) => job.vid && !felia()[jobKey(current, job)]) : false;
    },
    (missing) => {
      if (missing) void queryClient.invalidateQueries({ queryKey: LIBRARY_KEYS.videos });
    },
  );

  // ---- «Claude atento»: the same state as the floating button
  const attentive = createMemo((): AttentiveNow => {
    const response = attentiveResponse();
    return {
      on: !!response?.prendido,
      listening: !!response?.escuchando,
      working: !!response?.trabajando,
      progress: response?.progreso ?? null,
    };
  });

  // ---- drafts: one per sheet, kept in this browser
  const [drafts, setDrafts] = createSignal<Record<string, DraftItem[]>>({});
  const draftKey = (sourceId: string) => `${projectId() ?? ""}/${sourceId}`;
  createEffect(
    () => {
      const current = boardData();
      return current ? { id: current.id, sources: current.fuentes.map((source) => source.id) } : null;
    },
    (loaded) => {
      if (!loaded) return;
      const next: Record<string, DraftItem[]> = {};
      for (const sourceId of loaded.sources) next[`${loaded.id}/${sourceId}`] = readDraft(loaded.id, sourceId);
      setDrafts(next);
      wantBoards(Object.values(next).flatMap((items) => items.map((item) => item.de)));
    },
  );
  const draftOf = (sourceId: string): DraftItem[] => drafts()[draftKey(sourceId)] ?? [];
  const setDraft = (sourceId: string, items: DraftItem[]) => {
    const id = projectId();
    if (!id) return;
    setDrafts((all) => ({ ...all, [`${id}/${sourceId}`]: items }));
    flush(); // the next tap reads this draft right away (Solid 2 shows a write only after the flush)
    writeDraft(id, sourceId, items);
    wantBoards(items.map((item) => item.de));
  };
  const [draftStyles, setDraftStyles] = createSignal<Record<string, string>>({});
  const draftStyle = (sourceId: string): string => {
    const current = boardData();
    const chosen = draftStyles()[draftKey(sourceId)];
    if (chosen !== undefined) return chosen;
    return current ? readDraftStyle(current.id, sourceId, current.modo, current.estilo) : AS_ALWAYS;
  };
  const setDraftStyle = (sourceId: string, value: string) => {
    const id = projectId();
    if (!id) return;
    setDraftStyles((all) => ({ ...all, [`${id}/${sourceId}`]: value }));
    writeDraftStyle(id, sourceId, value);
  };

  // ---- what the page shows
  const [filter, setFilterSignal] = createSignal(readStored(STORAGE_KEYS.filter) || "todo");
  const activeFilter = createMemo(() => {
    const current = boardData();
    const chosen = filter();
    if (!current || chosen === "todo") return "todo";
    if (current.grupos.some((group) => group.id === chosen)) return chosen;
    if (chosen === "renderizando" && current.armador) return chosen;
    return "todo"; // the saved tab belonged to another board
  });
  const setFilter = (value: string) => {
    setFilterSignal(value);
    writeStored(STORAGE_KEYS.filter, value);
  };
  const [expanded, setExpanded] = createSignal<string | null>(null);
  const [pinned, setPinned] = createSignal({
    sheet: readStored(STORAGE_KEYS.pinSheet) === "1",
    builder: readStored(STORAGE_KEYS.pinBuilder) === "1",
  });
  const togglePin = (which: "sheet" | "builder") => {
    const next = { ...pinned(), [which]: !pinned()[which] };
    setPinned(next);
    writeStored(which === "sheet" ? STORAGE_KEYS.pinSheet : STORAGE_KEYS.pinBuilder, next[which] ? "1" : "0");
  };
  const [sending, setSending] = createSignal<string | null>(null);
  const [builderErrors, setBuilderErrors] = createSignal<Record<string, string>>({});
  const [notices, setNotices] = createSignal<Record<string, BuilderNotice>>({});
  const [hiddenJob, setHiddenJob] = createSignal<string | null>(null);
  const [highlighted, setHighlighted] = createSignal<string | null>(null);
  /** The sheet whose variant the preview plays, and the one the importer adds to. */
  const [previewSource, setPreviewSource] = createSignal<string | null>(null);
  const [importerSource, setImporterSource] = createSignal<string | null>(null);

  // ---- the queue in the cache
  const putJobs = (changed: readonly RenderJob[], removed: readonly string[] = []) => {
    const id = projectId();
    if (!id) return;
    queryClient.setQueryData<RenderJob[]>(SCALE_KEYS.jobs(id), (list) => {
      const next = (list ?? []).filter((job) => !removed.includes(job.id));
      for (const job of changed) {
        const index = next.findIndex((existing) => existing.id === job.id);
        if (index >= 0) next[index] = job;
        else next.push(job);
      }
      return next;
    });
  };

  // ---- projects
  async function goToProject(id: string): Promise<void> {
    writeStored(STORAGE_KEYS.project, id);
    setLastProject(id);
    setExpanded(null);
    deps.setAddress(id);
  }

  async function updateProject(id: string, changes: Record<string, unknown>, okText?: string) {
    try {
      const answer = await api.send<ProjectUpdateAnswer>("PATCH", `/api/escala/${encodeURIComponent(id)}`, changes);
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
      if (okText) deps.toaster.show(okText);
      return answer;
    } catch (updateError) {
      deps.toaster.error(`No se pudo guardar: ${messageForPerson(updateError)}`);
      return null;
    }
  }

  function moveProject(project: ProjectSummary, group: ProjectGroupId) {
    if (projectGroupOf(project) === group) return;
    void updateProject(project.id, { grupo: group }, `Movido a ${groupName(group)}`);
  }

  async function renameProject(project: ProjectSummary) {
    const name = await deps.dialogs.prompt({
      title: "Nombre del proyecto",
      ok: "Guardar",
      value: project.nombre,
      check: async (candidate) => (candidate ? null : "Poné un nombre para el proyecto"),
    });
    if (name && name !== project.nombre)
      await updateProject(project.id, { nombre: name }, "Listo, le cambiaste el nombre");
  }

  async function deleteProject(project: ProjectSummary) {
    const yes = await deps.dialogs.confirm({
      title: `¿Eliminar "${project.nombre}"?`,
      text: "Los videos (el crudo y los que salieron) quedan en la Biblioteca.",
      ok: "Eliminar",
      danger: true,
    });
    if (!yes) return;
    try {
      await api.send("DELETE", `/api/escala/${encodeURIComponent(project.id)}`);
      queryClient.setQueryData<ProjectSummary[]>(SCALE_KEYS.projects, (list) =>
        (list ?? []).filter((candidate) => candidate.id !== project.id),
      );
      if (projectId() === project.id) {
        writeStored(STORAGE_KEYS.project, "");
        setLastProject("");
        deps.setAddress(null);
      }
      deps.toaster.show(`Eliminado: ${project.nombre}`);
      void queryClient.invalidateQueries({ queryKey: SCALE_KEYS.projects });
    } catch (deleteError) {
      deps.toaster.error(`No se pudo eliminar: ${messageForPerson(deleteError)}`);
    }
  }

  const reportDialogError = (what: string) => (dialogError: unknown) =>
    deps.toaster.error(`No se pudo abrir ${what}: ${messageForPerson(dialogError)}`);

  function newProject(group?: ProjectGroupId) {
    openProject({ desde: "escala", ...(group ? { grupo: group } : {}) }).catch(reportDialogError("«Nuevo proyecto»"));
  }

  function folderToProject(folder: Folder, group?: ProjectGroupId) {
    openProject({
      carpeta: folder.id,
      nombre: folder.name,
      desde: "carpeta",
      ...(group ? { grupo: group } : {}),
    }).catch(reportDialogError("«Llevar la carpeta»"));
  }

  function setShowAll(value: boolean) {
    setShowAllSignal(value);
    writeStored(STORAGE_KEYS.showAll, value ? "1" : "0");
  }

  // ---- a new project: the raw video, how Claude works it, the request
  function loadRaw() {
    const current = boardData();
    if (!current) return;
    openProject({
      proyecto: current.id,
      crudosCarpeta: current.crudosCarpeta || current.carpeta || null,
      listo: () => {
        void queryClient.invalidateQueries({ queryKey: SCALE_KEYS.board(current.id) });
        void queryClient.invalidateQueries({ queryKey: SCALE_KEYS.projects });
        void queryClient.invalidateQueries({ queryKey: LIBRARY_KEYS.videos });
      },
    }).catch(reportDialogError("la carga del crudo"));
  }

  async function chooseProjectMode() {
    const current = boardData();
    if (!current) return;
    let choice: Awaited<ReturnType<typeof chooseMode>>;
    try {
      choice = await chooseMode({
        titulo: "¿Cómo lo trabaja Claude?",
        actual: { modo: current.modo ?? null, estilo: current.estilo ?? null },
        boton: current.fuentes.length ? "Listo" : "Listo, que lo arme",
        texto:
          "Podés empezar con el crudo cortado y armar vos las variantes, o pedir los videos ya editados con un estilo. Esto lo podés cambiar después.",
      });
    } catch (dialogError) {
      reportDialogError("«Cómo lo trabaja Claude»")(dialogError);
      return;
    }
    if (!choice) return;
    const answer = await updateProject(current.id, {
      modo: choice.modo,
      ...(choice.estilo ? { estilo: choice.estilo } : {}),
    });
    if (answer?.tablero.pedido?.estado === "aclaude") {
      const now = attentive();
      deps.toaster.show(
        now.listening
          ? "Listo: Claude atento ya lo toma"
          : now.working
            ? "Listo: Claude atento lo toma cuando termine lo que está haciendo"
            : 'Listo. Pegale a Claude el pedido (botón "Copiar para Claude")',
      );
    }
  }

  // arrived from Guiones (or from «Nuevo proyecto») with the raw video loaded: ask how Claude works it
  createEffect(
    () => {
      const current = boardData();
      return deps.search().elegir && current && deps.search().p === current.id ? current : null;
    },
    (arrived) => {
      if (!arrived) return;
      deps.setAddress(arrived.id);
      if (arrived.pedido && !arrived.modo) void chooseProjectMode();
    },
  );

  // the sheet Claude was making arrived: say it (the board query polls while it waits)
  let waitingBoard: string | null = null;
  createEffect(
    () => {
      const current = boardData();
      return current ? { id: current.id, ready: current.fuentes.length > 0, mode: current.modo } : null;
    },
    (state) => {
      if (!state) return;
      if (state.ready && waitingBoard === state.id) {
        deps.toaster.show(
          state.mode === "estilo" ? "Listo: Claude armó la ficha y los videos" : "Listo: Claude ya cortó el crudo",
        );
        void queryClient.invalidateQueries({ queryKey: SCALE_KEYS.projects });
      }
      waitingBoard = state.ready ? null : state.id;
    },
  );

  const copyRequest = (): Promise<boolean> => {
    const current = boardData();
    return current
      ? copyToClipboard(projectRequestText(current, folderName(), styleList(), location.origin))
      : Promise.resolve(false);
  };

  // ---- «Renderizar con Claude»
  async function renderDraft(sourceId: string, items: DraftItem[], origin: HTMLElement | null): Promise<boolean> {
    const current = data();
    const source = current && sourceById(current.board, sourceId);
    if (!current || !source || !items.length || sending()) return false;
    const boardId = current.board.id;
    const ids = items.map((item) => itemKey(item, boardId));
    const forClaude = needsManualWork(items, boardId);
    const whyNot = whyNotRenderable(current, source, items);
    if (whyNot) {
      deps.toaster.error(whyNot);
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
        await api.send<RenderOneAnswer>("POST", `/api/escala/${encodeURIComponent(boardId)}/render`, {
          fuente: sourceId,
          piezas: ids,
          ...(forClaude ? { pasos: items } : {}),
          ...(style !== AS_ALWAYS ? { estilo: style } : {}),
        })
      ).trabajo;
    } catch (renderError) {
      failure = messageForPerson(renderError);
    }
    await sleep(Math.max(0, MIN_SENDING_MS - (performance.now() - started)));
    setSending(null);
    if (!created) {
      setBuilderErrors((all) => ({ ...all, [sourceId]: failure || "No se pudo mandar" }));
      return false;
    }
    const from = origin?.getBoundingClientRect() ?? null;
    const group = jobGroupOf(current.board);
    if (activeFilter() !== "todo" && activeFilter() !== group) setFilter(group);
    setNotices((all) => ({ ...all, [sourceId]: { at: Date.now(), jobId: created.id } }));
    setDraft(sourceId, []);
    setExpanded(null);
    setHiddenJob(created.id);
    putJobs([created]);
    flush();
    await animateArrival(from, `job_${created.id}`);
    setHiddenJob(null);
    return true;
  }

  async function renderAll(sourceId: string) {
    const current = data();
    const source = current && sourceById(current.board, sourceId);
    if (!current || !source || sending()) return;
    const plan = renderAllPlan(current, source, activeFilter());
    if (!plan.ready.length) return;
    const yes = await deps.confirm.ask(renderAllContent(current, plan));
    if (!yes) return;
    const count = plan.ready.length;
    deps.confirm.sending(`Mandando ${count} video${count > 1 ? "s" : ""} a Claude…`);
    setSending(sourceId);
    const started = performance.now();
    let answer: RenderBatchAnswer | null = null;
    let failure = "";
    try {
      answer = await api.send<RenderBatchAnswer>("POST", `/api/escala/${encodeURIComponent(current.board.id)}/render`, {
        fuente: sourceId,
        lote: plan.ready.map((video) => ({
          codigo: video.code,
          piezas: pieceIdsOf(current.board, video),
          nombre: video.nombre || video.code,
        })),
      });
    } catch (renderError) {
      failure = messageForPerson(renderError);
    }
    await sleep(Math.max(0, MIN_BATCH_SENDING_MS - (performance.now() - started)));
    deps.confirm.close();
    setSending(null);
    if (!answer) {
      deps.toaster.error(`No se pudo mandar: ${failure}`);
      return;
    }
    putJobs(answer.trabajos ?? []);
    setExpanded(null);
    const leftovers = (answer.omitidos ?? []).filter((skipped) => skipped.motivo !== "ya estaba en la cola");
    if (leftovers.length || answer.lleno)
      deps.toaster.error(
        `${answer.creados} video${answer.creados === 1 ? "" : "s"} mandado${answer.creados === 1 ? "" : "s"} a Claude. ` +
          [answer.lleno ?? "", ...leftovers.map((skipped) => `${skipped.nombre}: ${skipped.motivo}`)]
            .filter(Boolean)
            .join(" · "),
      );
  }

  async function jobAction(jobId: string, operation: "borrar" | "reintentar") {
    const id = projectId();
    if (!id) return;
    try {
      const answer = await api.send<{ trabajo: RenderJob | null }>(
        "POST",
        `/api/escala/${encodeURIComponent(id)}/render/${jobId}/${operation}`,
      );
      if (operation === "borrar") putJobs([], [jobId]);
      else if (answer.trabajo) putJobs([answer.trabajo]);
      setExpanded(null);
    } catch (jobError) {
      deps.toaster.error(
        `${operation === "borrar" ? "No se pudo descartar" : "No se pudo reintentar"}: ${messageForPerson(jobError)}`,
      );
    }
  }

  // ---- «Otro estilo»
  async function askStyle(titulo: string, texto: string, cortes: string) {
    try {
      return await chooseMode({
        titulo,
        boton: "Pedírselo a Claude",
        actual: { modo: "estilo" },
        texto,
        cortes,
        editado: "Claude los edita completos con la skill que elijas: subtítulos, zooms, cortes con ritmo.",
      });
    } catch (dialogError) {
      reportDialogError("«Otro estilo»")(dialogError);
      return null;
    }
  }

  async function otherStyleForVideo(code: string) {
    const current = data();
    const video = current && videoByCode(current, code);
    if (!current || !video) return;
    const source = sourceById(current.board, video.fuente);
    if (!source?.versiones) return deps.toaster.error("Este contenido no tiene armador: pedíselo a Claude en un chat");
    if (piecesOf(current.board, video).some((piece) => piece.winner))
      return deps.toaster.error("Este video todavía tiene el hook ganador a definir");
    const choice = await askStyle(
      "Este video con otro estilo",
      "Claude lo hace de nuevo, con el mismo crudo y el estilo que elijas. El que ya está no se toca: sale como un video nuevo.",
      "Este mismo video, solo con los cortes: sin zoom, sin subtítulos, sin retoques.",
    );
    if (!choice) return;
    const items = itemsOfVideo(current, video);
    const style = choice.modo === "cortes" ? "" : (choice.estilo ?? "");
    const name = `${video.nombre || current.felia[code]?.title || code} · ${style ? styleName(style, styleList()) : "crudo cortado"}`;
    try {
      const answer = await api.send<RenderOneAnswer>(
        "POST",
        `/api/escala/${encodeURIComponent(current.board.id)}/render`,
        {
          fuente: source.id,
          piezas: items.map((item) => itemKey(item, current.board.id)),
          ...(needsManualWork(items, current.board.id) ? { pasos: items } : {}),
          nombre: name.slice(0, 120),
          estilo: style,
        },
      );
      putJobs([answer.trabajo]);
      deps.toaster.show(
        `Listo: Claude lo hace ${style ? `con estilo ${styleName(style, styleList())}` : "como crudo cortado"}.`,
      );
    } catch (renderError) {
      deps.toaster.error(`No se pudo pedir: ${messageForPerson(renderError)}`);
    }
  }

  async function otherStyleForSource(sourceId: string) {
    const current = data();
    const source = current && sourceById(current.board, sourceId);
    if (!current || !source) return;
    const { batch, fromHooks } = otherStyleBatch(current, source);
    if (!batch.length) return deps.toaster.error("Esta ficha todavía no tiene ganchos listos");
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
        ? "Claude arma un video por gancho (cada gancho con el cuerpo y el primer cierre) editado con el estilo que elijas. Después los podés cambiar en el armador."
        : `Claude hace de nuevo ${many ? `los ${batch.length} videos de este crudo` : "el video de este crudo"} con el estilo que elijas. Los que ya están no se tocan: salen como videos nuevos.`,
      fromHooks
        ? "Un video por gancho, solo con los cortes: sin zoom, sin subtítulos, sin retoques."
        : "Los mismos videos, solo con los cortes: sin zoom, sin subtítulos, sin retoques.",
    );
    if (!choice) return;
    const style = choice.modo === "cortes" ? "" : (choice.estilo ?? "");
    const suffix = style ? styleName(style, styleList()) : "crudo cortado";
    try {
      const answer = await api.send<RenderBatchAnswer>(
        "POST",
        `/api/escala/${encodeURIComponent(current.board.id)}/render`,
        {
          fuente: sourceId,
          estilo: style,
          lote: batch.slice(0, 30).map((entry) => ({ ...entry, nombre: `${entry.nombre} · ${suffix}`.slice(0, 120) })),
        },
      );
      putJobs(answer.trabajos ?? []);
      const skipped = answer.omitidos ?? [];
      deps.toaster.show(
        `${answer.creados || 0} pedido${answer.creados === 1 ? "" : "s"} a Claude` +
          (skipped.length ? ` · ${skipped.length} no: ${skipped[0]?.motivo ?? ""}` : ""),
      );
    } catch (renderError) {
      deps.toaster.error(`No se pudo pedir: ${messageForPerson(renderError)}`);
    }
  }

  /** Puts a video's pieces in its sheet's builder («Abrir en el armador»). */
  function openInBuilder(code: string) {
    const current = data();
    const video = current && videoByCode(current, code);
    if (!current || !video) return;
    setDraft(video.fuente, itemsOfVideo(current, video));
    flush();
    document
      .querySelector(`[data-builder="${CSS.escape(video.fuente)}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const noticeOf = (sourceId: string): KitJob | null => {
    const notice = notices()[sourceId];
    if (!notice || Date.now() - notice.at > NOTICE_MS) return null;
    return data()?.jobs.find((job) => job.id === notice.jobId) ?? null;
  };

  // the tab's title
  createEffect(
    () => "Contenido a escala | Felia",
    (title) => {
      document.title = title;
    },
  );

  return {
    projects,
    projectList,
    projectId,
    board,
    boardData,
    data,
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
    chooseProjectMode,
    copyRequest,
    renderDraft,
    renderAll,
    jobAction,
    otherStyleForVideo,
    otherStyleForSource,
    openInBuilder,
    toaster: deps.toaster,
    menuGroupName: groupName,
  };
}

/** The controller the page's pieces share. */
export type ScaleController = ReturnType<typeof createScaleController>;

export const ScaleContext = createContext<ScaleController>();

/** The page's controller (inside {@link ScaleContext}). */
export const useScale = (): ScaleController => useContext(ScaleContext);
