/**
 * Variantes de video: the projects (`/api/scale`, one board each), the styles («Editado · …»), the automatic render's
 * heartbeat (`/api/scale-helper`) and the render queue «Generar con Claude» (`/api/scale/<board>/render`).
 */
import { JOB_NAME_LENGTH, missingPieceReason, pieceLabel } from "../../comun/scale-labels.ts";
import type { Context, TypedResponse } from "hono";
import { Hono } from "hono";
import { MAX_RAW_VIDEO_PATH_LENGTH, RAW_VIDEO_PATH_FIELD } from "../../comun/length-limits.ts";
import type { Bindings, ReloopEnv } from "../env.ts";
import {
  ApiFailure,
  fail,
  isPlainObject,
  jsonBody,
  objectOrEmpty,
  objectOrNull,
  queryOf,
  sendJson,
  sendJsonStatus,
} from "../http.ts";
import { requireOwner } from "../middleware.ts";
import { getFolders, projectFolderName, putFolders } from "../storage/folders.ts";
import { oneLine, withinLimit } from "../storage/document-text.ts";
import {
  SCALE_BOARDS,
  SCALE_QUEUES,
  needsClaude,
  scaleHelperAlive,
  setScaleHelperAlive,
  type ManualStep,
  type RenderJob,
  type RenderQueue,
} from "../storage/render-queue.ts";
import {
  SCALE_GROUPS,
  cleanChatLink,
  combinationName,
  cleanScaleScript,
  existingRawVideos,
  isBoardId,
  isProjectOrigin,
  projectSlug,
  type Board,
  type SheetPart,
  type SheetSource,
} from "../storage/scale-boards.ts";
import { scaleStyles, type VideoStyle } from "../storage/skills.ts";
import { getMeta, isVideoId, newId } from "../storage/video-meta.ts";
import { notifyWatch, type WatchNotice } from "../storage/watch-state.ts";

const JSON_TYPE = { httpMetadata: { contentType: "application/json" } };
const boardKey = (id: string) => `${SCALE_BOARDS}${id}.json`;
const queueKey = (id: string) => `${SCALE_QUEUES}${id}.json`;
const UPDATE_ATTEMPTS = 4;
const CROSSED = "Se cruzaron dos cambios: probá de nuevo";

async function readBoard(env: Bindings, id: string): Promise<Board | null> {
  const stored = await env.VIDEOS.get(boardKey(id));
  return stored ? await stored.json<Board>().catch(() => null) : null;
}

/** The board id of the path, or the 404 of an unknown route (as when the id does not look like one). */
function boardIdOf(c: Context<ReloopEnv>): string {
  const id = c.req.param("board");
  if (!isBoardId(id)) fail(404, `Ruta desconocida: ${c.req.method} ${new URL(c.req.url).pathname}`);
  return id;
}

// ---- projects (21-11): create from the page (with its folder and its raw videos), change, hide, choose how, delete ----

/** What the page sends to create a project (Guiones, Biblioteca or Variantes de video). */
export interface NewProjectSent {
  nombre: string;
  grupo?: string;
  carpeta?: string;
  crudos?: string[];
  ruta?: string;
  guion?: { id?: string; titulo?: string; lineas?: string[]; ganchos?: string[] } | null;
  desde?: string;
  subiendo?: boolean;
}

/** What the page changes in a project. */
export interface ProjectChangeSent {
  nombre?: string;
  grupo?: string;
  oculto?: boolean;
  modo?: "cortes" | "estilo" | null;
  estilo?: string;
  crudos?: string[];
  ruta?: string;
  subido?: boolean;
}

/** A project's name as it is saved. A 400 when it is empty or over its limit. */
function projectName(sent: unknown): string {
  const name = withinLimit(oneLine(String(sent || "")), 80, "El nombre del proyecto");
  return name || fail(400, "Poné un nombre para el proyecto");
}

/** Where the raw video is on the computer (`""`: not said). A 400 when it is over its limit: cut, it leads nowhere. */
const rawVideoPath = (sent: unknown): string =>
  withinLimit(String(sent || "").trim(), MAX_RAW_VIDEO_PATH_LENGTH, RAW_VIDEO_PATH_FIELD);

async function createProject(c: Context<ReloopEnv>, sent: Record<string, unknown>) {
  const env = c.env;
  const user = c.get("user")!;
  // its texts are checked before anything is created
  const name = projectName(sent.nombre);
  const filePath = rawVideoPath(sent.ruta);
  const script = cleanScaleScript(sent.guion);
  const group = SCALE_GROUPS.includes(String(sent.grupo)) ? String(sent.grupo) : "tus";
  const folders = await getFolders(env);
  const now = new Date().toISOString();
  let folderId = folders.some((folder) => folder.id === sent.carpeta) ? String(sent.carpeta) : null;
  if (folderId) {
    // that folder already has its project: that one is opened (not duplicated)
    const page = await env.VIDEOS.list({ prefix: SCALE_BOARDS });
    for (const object of page.objects) {
      const existing = await (await env.VIDEOS.get(object.key))?.json<Board>().catch(() => null);
      if (existing && existing.carpeta === folderId)
        return sendJson(c, { id: existing.id, carpeta: folderId, ya: true as const });
    }
  } else {
    // a new folder with the project name (if there is already one with that name, «Nombre 2»)
    const folder = { id: newId().slice(0, 8), name: projectFolderName(folders, name), created: now };
    folders.push(folder);
    await putFolders(env, folders);
    folderId = folder.id;
  }
  let rawFolderId: string | null = null;
  if (!sent.carpeta) {
    // the raw videos go in a «Crudos» subfolder: they show in the library, apart from the finished videos
    const rawFolder = { id: newId().slice(0, 8), name: "Crudos", parent: folderId, created: now };
    folders.push(rawFolder);
    await putFolders(env, folders);
    rawFolderId = rawFolder.id;
  }
  const id = `${projectSlug(name)}-${newId().slice(0, 4)}`;
  const rawVideos = await existingRawVideos(env, sent.crudos);
  const from = isProjectOrigin(sent.desde) ? sent.desde : sent.carpeta ? "carpeta" : "escala";
  const board: Board = {
    id,
    nombre: name,
    campana: "",
    resumen: "",
    carpeta: folderId,
    ...(rawFolderId ? { crudosCarpeta: rawFolderId } : {}),
    grupo: group,
    creado: now,
    por: user.name,
    armador: true,
    imagenes: false,
    creadora: user.name,
    quien: "Grabó",
    modo: null,
    estilo: null,
    grupos: [
      {
        id: "completos",
        nombre: "Videos completos",
        largo: "Videos completos",
        como: "Los videos que salen del crudo: uno por gancho, y las variantes que armes.",
        donde: "Para publicar",
      },
    ],
    fuentes: [],
    videos: [],
    pedido: {
      estado: sent.subiendo ? "subiendo" : "esperando",
      creado: now,
      crudos: rawVideos,
      ...(filePath ? { ruta: filePath } : {}),
      guion: script,
      desde: from,
    },
  };
  await env.VIDEOS.put(boardKey(id), JSON.stringify(board), JSON_TYPE);
  return sendJson(c, { id, carpeta: folderId, crudosCarpeta: rawFolderId });
}

async function updateProject(c: Context<ReloopEnv>, id: string, sent: Record<string, unknown>) {
  const env = c.env;
  const styles = "estilo" in sent ? await scaleStyles(env) : [];
  const rawVideos = "crudos" in sent ? await existingRawVideos(env, sent.crudos) : null;
  for (let attempt = 0; attempt < UPDATE_ATTEMPTS; attempt++) {
    const stored = await env.VIDEOS.get(boardKey(id));
    if (!stored) fail(404, "Ese proyecto no existe");
    const board = await stored.json<Board>().catch(() => null);
    if (!board) fail(500, "tablero");
    let notice: WatchNotice | null = null;
    if ("nombre" in sent) board.nombre = projectName(sent.nombre);
    if ("grupo" in sent) {
      if (!SCALE_GROUPS.includes(String(sent.grupo))) fail(400, "grupo");
      board.grupo = String(sent.grupo);
    }
    if ("oculto" in sent) board.oculto = !!sent.oculto;
    if ("modo" in sent) {
      // how Claude works: «Solo cortes» (cuts only) or «Editado» with a style (skill)
      if (sent.modo === "cortes") {
        board.modo = "cortes";
        board.estilo = null;
      } else if (sent.modo === "estilo") {
        const style = styles.find((each) => each.v === sent.estilo);
        if (!style) fail(400, "Elegí un estilo");
        board.modo = "estilo";
        board.estilo = style.v;
      } else {
        board.modo = null;
        board.estilo = null;
      }
    }
    const request = board.pedido;
    if (request && rawVideos) request.crudos = [...new Set([...(request.crudos || []), ...rawVideos])].slice(0, 12);
    if (request && "ruta" in sent) {
      const filePath = rawVideoPath(sent.ruta);
      if (filePath) request.ruta = filePath;
      else delete request.ruta;
    }
    if (request && sent.subido && request.estado === "subiendo") request.estado = "esperando";
    // with a raw video (or where it is) and the chosen form, the request goes to Claude
    if (
      request &&
      request.estado === "esperando" &&
      board.modo &&
      ((request.crudos || []).length || request.ruta || request.desde === "carpeta")
    ) {
      request.estado = "aclaude";
      request.pedido = new Date().toISOString();
      notice = { kind: "project", board: id, title: board.nombre };
    }
    if (
      await env.VIDEOS.put(boardKey(id), JSON.stringify(board), { ...JSON_TYPE, onlyIf: { etagMatches: stored.etag } })
    ) {
      if (notice) void notifyWatch(env, c.executionCtx as never, notice);
      return sendJson(c, {
        ok: true as const,
        tablero: {
          id,
          nombre: board.nombre,
          grupo: board.grupo || null,
          oculto: !!board.oculto,
          modo: board.modo ?? null,
          estilo: board.estilo ?? null,
          pedido: board.pedido || null,
        },
      });
    }
  }
  fail(409, CROSSED);
}

/**
 * 21-11 · «Eliminar» a project. Nothing is deleted for good: the board and its render queue move to `trash/<day>/…` and
 * can be put back in place. The videos (raw ones and variants) are Library videos and stay.
 */
async function deleteProject(c: Context<ReloopEnv>, id: string) {
  const env = c.env;
  const stored = await env.VIDEOS.get(boardKey(id));
  if (!stored) fail(404, "Ese proyecto no existe");
  const deletedAt = new Date().toISOString();
  const day = deletedAt.slice(0, 10);
  for (const key of [boardKey(id), queueKey(id)]) {
    const object = key === boardKey(id) ? stored : await env.VIDEOS.get(key);
    if (!object) continue;
    await env.VIDEOS.put(`trash/${day}/${key}`, await object.arrayBuffer(), {
      ...JSON_TYPE,
      customMetadata: { deletedAt },
    });
    await env.VIDEOS.delete(key);
  }
  return sendJson(c, { ok: true as const, trash: `trash/${day}/${boardKey(id)}` });
}

// ---- the render queue ----
const SCALE_MAX_JOBS = 80;
const SCALE_MAX_ACTIVE = 40;
const SCALE_BATCH_MAX = 30;
const SCALE_STALE_MS = 30 * 60e3;
const MANUAL_REASONS = ["notas", "escenas nuevas", "partes de otro contenido"];
const isRenderJobId = (id: unknown): id is string => typeof id === "string" && /^r[a-f0-9]{10}$/.test(id);
const isActive = (job: RenderJob) =>
  job.estado === "pendiente" || job.estado === "renderizando" || job.estado === "aclaude";
const squeeze = (text: unknown, max: number) =>
  String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** The title of an unnamed request, including imported pieces. Its recipe still carries the original codes. */
function variantName(pieces: readonly string[]): string {
  const labels = pieces.map((key) => (key === "NUEVA" ? "escena nueva" : pieceLabel(key.split("/").pop())));
  const name = `Variante · ${labels.join(" + ")}`;
  if (name.length <= JOB_NAME_LENGTH) return name;
  return `Variante · ${labels[0]} + ${labels.length - 2} piezas + ${labels.at(-1)}`;
}

const notRecorded = (part: SheetPart) =>
  part.grabada ? "ya está grabada pero todavía no está editada" : "todavía no está grabada";

/** What the job text says about the style: «Estilo: …» or «Solo cortes». */
const styleInstructions = (style: VideoStyle | null) =>
  style
    ? `\nEstilo: editalo con la skill ${style.v} («${style.n}»).`
    : "\nSolo cortes: cada pieza tal cual se grabó, sin zoom, sin subtítulos ni retoques.";

/** The result of checking a «a mano» variant. */
type ManualCheck = { error: string } | { pasos: ManualStep[]; piezas: string[]; aMano: string[] };

const MAX_STEP_TEXT_LENGTH = 400;

/**
 * Checks each step of a «a mano» variant and stores what is imported with its text (the page shows it without reading
 * the other board).
 *
 * @throws a 400 when a note or a new scene's text is over its limit.
 */
async function validateManualSteps(
  env: Bindings,
  board: string,
  sheet: SheetSource,
  sentSteps: unknown[],
  otherBoards: Record<string, Board | null>,
): Promise<ManualCheck> {
  const steps: ManualStep[] = [];
  const pieces: string[] = [];
  const reasons = new Set<string>();
  if (!sentSteps.length || sentSteps.length > 40) return { error: "Armá la variante con entre 1 y 40 piezas" };
  for (const [index, step] of sentSteps.entries()) {
    if (!isPlainObject(step)) return { error: "Hay una pieza que no se entiende" };
    const written = (text: unknown, what: string) =>
      withinLimit(oneLine(String(text ?? "")), MAX_STEP_TEXT_LENGTH, `La parte ${index + 1}: ${what}`);
    const note = written(step.nota, "la nota");
    if (note) reasons.add("notas");
    if (step.nuevo) {
      const duration = Math.round(Math.max(0, Math.min(10, Number(step.d) || 0)) * 10) / 10;
      const text = written(step.texto, "lo que pasa en la escena nueva");
      if (!text) return { error: "Hay una escena nueva sin pedido: escribí qué querés que pase" };
      steps.push({
        nuevo: true,
        d: duration,
        texto: text,
        musica: !!step.musica,
        sfx: !!step.sfx,
        ...(note ? { nota: note } : {}),
      });
      pieces.push("NUEVA");
      reasons.add("escenas nuevas");
      continue;
    }
    const id = squeeze(step.id, 12);
    const source = step.de && step.de !== board ? squeeze(step.de, 40) : "";
    if (!source) {
      const part = sheet.partes.find((each) => each.id === id);
      if (!part) return { error: `La pieza ${pieceLabel(id)} no existe en este tablero` };
      if (part.falta) return { error: missingPieceReason(part) };
      steps.push({ id, ...(note ? { nota: note } : {}) });
      pieces.push(id);
      continue;
    }
    if (!isBoardId(source)) return { error: "Ese contenido no existe" };
    if (!(source in otherBoards)) otherBoards[source] = await readBoard(env, source);
    const other = otherBoards[source];
    if (!other) return { error: `El contenido de ${id} ya no existe` };
    const otherSheet = (other.fuentes || []).find((each) => each.id === step.f) || (other.fuentes || [])[0];
    const part = otherSheet && (otherSheet.partes || []).find((each) => each.id === id);
    if (!otherSheet || !part) return { error: `${pieceLabel(id)} ya no está en "${squeeze(other.nombre, 80)}"` };
    if (part.falta) return { error: `${pieceLabel(id)} de "${squeeze(other.nombre, 80)}" ${notRecorded(part)}` };
    const duration = Math.round((Number(part.d) || (Array.isArray(part.t) ? part.t[1] - part.t[0] : 0)) * 100) / 100;
    steps.push({
      id,
      de: source,
      f: otherSheet.id,
      deNombre: squeeze(other.nombre, 80),
      tipo: part.tipo,
      texto: squeeze(part.texto, 400),
      d: duration,
      ...(part.donde ? { donde: squeeze(part.donde, 80) } : {}),
      ...(part.clic ? { clic: true } : {}),
      ...(part.organico ? { organico: true } : {}),
      ...(note ? { nota: note } : {}),
    });
    pieces.push(`${source}/${id}`);
    reasons.add("partes de otro contenido");
  }
  return { pasos: steps, piezas: pieces, aMano: MANUAL_REASONS.filter((reason) => reasons.has(reason)) };
}

async function readQueue(env: Bindings, board: string): Promise<{ queue: RenderQueue; etag: string | null }> {
  const stored = await env.VIDEOS.get(queueKey(board));
  let queue: RenderQueue | null = null;
  if (stored) {
    try {
      queue = await stored.json<RenderQueue>();
    } catch (parseError) {
      console.warn(`scale:readQueue ${queueKey(board)} no es JSON: la cola arranca vacía`, parseError);
    }
  }
  return {
    queue: queue && Array.isArray(queue.trabajos) ? queue : { trabajos: [] },
    etag: stored ? stored.etag : null,
  };
}

/** Reads, changes and saves only if nobody touched the queue in between. Null when every attempt crossed. */
async function updateQueue(
  env: Bindings,
  board: string,
  change: (queue: RenderQueue) => Promise<false | void>,
): Promise<RenderQueue | null> {
  for (let attempt = 0; attempt < UPDATE_ATTEMPTS; attempt++) {
    const { queue, etag } = await readQueue(env, board);
    if ((await change(queue)) === false) return queue;
    const condition = etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" };
    if (await env.VIDEOS.put(queueKey(board), JSON.stringify(queue), { ...JSON_TYPE, onlyIf: condition })) return queue;
  }
  return null;
}

/** One variant as the page sends it. */
export interface VariantSent {
  piezas?: string[];
  /** The builder's steps, checked one by one by the server. */
  pasos?: object[];
  nombre?: string;
  codigo?: string;
  estilo?: string;
}

/** A variant `{fuente, piezas, nombre?}` or a batch `{fuente, lote: [{codigo?, piezas, nombre?}]}`. */
export type RenderSent = VariantSent & { fuente: string; lote?: VariantSent[] };

/** A job about to be queued. */
interface ValidItem {
  piezas: string[];
  codigo: string;
  nombre: string;
  dur: number;
  texto: string;
  pasos?: ManualStep[];
  aMano?: string[];
  estilo?: string;
}

/** The file stays in storage while in the trash, so checking its existence alone would block a new delivery. */
async function inLibrary(env: Bindings, vid: string): Promise<boolean> {
  const meta = await getMeta(env, vid);
  return !!meta && !meta.trashedAt;
}

async function queueRender(c: Context<ReloopEnv>, board: string, sent: Record<string, unknown>) {
  const env = c.env;
  const user = c.get("user")!;
  const stored = await env.VIDEOS.get(boardKey(board));
  if (!stored) fail(404, "Ese tablero no existe");
  const boardDocument = await stored.json<Board>().catch(() => null);
  const sheet = boardDocument && (boardDocument.fuentes || []).find((each) => each.id === sent.fuente);
  if (!boardDocument || !sheet || !sheet.versiones) fail(400, "Este tablero no tiene armador");
  const isBatch = Array.isArray(sent.lote);
  const items = (isBatch ? (sent.lote as unknown[]).slice(0, SCALE_BATCH_MAX + 1) : [sent]).map((item) =>
    isPlainObject(item) ? item : {},
  );
  // 21-11: estilo "" = crudo cortado · "<skill>" = edited with that skill · no estilo = as always (older boards, the usual helper)
  const styles = await scaleStyles(env);
  const styleFor = (item: Record<string, unknown>): VideoStyle | null | undefined => {
    const value = typeof item.estilo === "string" ? item.estilo : typeof sent.estilo === "string" ? sent.estilo : null;
    return value === null ? undefined : styles.find((style) => style.v === value) || null;
  };
  if (isBatch && (!items.length || items.length > SCALE_BATCH_MAX))
    fail(400, `Un lote lleva entre 1 y ${SCALE_BATCH_MAX} videos`);
  const validItems: ValidItem[] = [];
  const skipped: { codigo: string | null; nombre: string; motivo: string }[] = [];
  const otherBoards: Record<string, Board | null> = {};
  for (const item of items) {
    let pieces = Array.isArray(item.piezas) ? item.piezas.map((piece) => String(piece)).slice(0, 41) : [];
    const videoCode = item.codigo != null ? squeeze(item.codigo, 80) : "";
    const givenName = combinationName(item.nombre);
    const skipItem = (reason: string) =>
      skipped.push({
        codigo: videoCode || null,
        nombre: givenName || pieces.map(pieceLabel).join(" + "),
        motivo: reason,
      });
    if (videoCode && !(boardDocument.videos || []).some((video) => video.code === videoCode)) {
      skipItem("Ese video no está en el tablero");
      continue;
    }
    if (!isBatch && Array.isArray(item.pasos)) {
      // 13/11: with notes, new scenes or pieces from other content
      const checked = await validateManualSteps(env, board, sheet, item.pasos.slice(0, 41), otherBoards);
      if ("error" in checked) {
        skipItem(checked.error);
        continue;
      }
      if (checked.aMano.length) {
        const duration = Math.round(
          checked.pasos.reduce(
            (total, step) =>
              total +
              (step.nuevo || step.de
                ? Number(step.d) || 0
                : Number(sheet.partes.find((part) => part.id === step.id)?.d) || 0),
            0,
          ),
        );
        const name = givenName || variantName(checked.piezas);
        const lines = checked.pasos.map((step) => {
          if (step.nuevo) {
            return `ESCENA NUEVA (${String(step.d).replace(".", ",")} s · música: ${step.musica ? "sí" : "no"} · efectos de sonido: ${step.sfx ? "sí" : "no"}): ${step.texto}${step.nota ? `\n   Nota: ${step.nota}` : ""}`;
          }
          const text = step.de ? step.texto : sheet.partes.find((part) => part.id === step.id)?.texto;
          return `${step.id}${step.de ? ` (de "${step.deNombre}"${step.donde ? ", " + step.donde : ""})` : ""}: ${text}${step.nota ? `\n   Nota: ${step.nota}` : ""}`;
        });
        const text =
          `Variante armada en Variantes de video (${boardDocument.nombre} · ${sheet.perfume}): ${checked.piezas.join(" + ")} (≈ ${duration} s).\n` +
          `Hacela a mano (tiene ${checked.aMano.join(", ")}): leé las notas, armá las escenas nuevas y traé lo de otros contenidos.\n` +
          lines.join("\n");
        const style = styleFor(item);
        validItems.push({
          piezas: checked.piezas,
          codigo: videoCode,
          nombre: name,
          dur: duration,
          texto: text + (style === undefined ? "" : styleInstructions(style)),
          pasos: checked.pasos,
          aMano: style ? [...checked.aMano, `estilo ${style.n}`] : checked.aMano,
          ...(style === undefined ? {} : { estilo: style ? style.v : "" }),
        });
        continue;
      }
      pieces = checked.piezas; // they were only pieces of this sheet, without notes: it is a plain request
    }
    if (!pieces.length || pieces.length > 40) {
      skipItem("Armá la variante con entre 1 y 40 piezas");
      continue;
    }
    const chosenParts = pieces.map((id) => sheet.partes.find((part) => part.id === id));
    const missing = chosenParts.findIndex((part) => !part);
    if (missing >= 0) {
      skipItem(`La pieza ${pieceLabel(squeeze(pieces[missing], 12))} no existe en este tablero`);
      continue;
    }
    const parts = chosenParts as SheetPart[];
    const unready = parts.find((part) => part.falta);
    if (unready) {
      skipItem(missingPieceReason(unready));
      continue;
    }
    const duration = Math.round(parts.reduce((total, part) => total + (Number(part.d) || 0), 0));
    const name = givenName || variantName(pieces);
    const style = styleFor(item);
    const text =
      `Variante armada en Variantes de video (${boardDocument.nombre} · ${sheet.perfume}): ${pieces.join(" + ")} (≈ ${duration} s).\n` +
      parts.map((part) => `${part.id}: ${part.texto}`).join("\n") +
      (style === undefined ? "" : styleInstructions(style));
    validItems.push({
      piezas: pieces,
      codigo: videoCode,
      nombre: name,
      dur: duration,
      texto: text,
      ...(style === undefined ? {} : { estilo: style ? style.v : "" }),
      ...(style ? { aMano: [`estilo ${style.n}`] } : {}),
    });
  }
  if (!validItems.length)
    fail(400, skipped[0] ? skipped[0].motivo : "No hay videos para generar", { omitidos: skipped });
  const createdJobs: RenderJob[] = [];
  const duplicates: RenderJob[] = [];
  let queueFull: string | null = null;
  const nowMs = Date.now();
  const queue = await updateQueue(env, board, async (current) => {
    createdJobs.length = 0; // if it crossed with another change, start over from scratch
    duplicates.length = 0;
    queueFull = null;
    // Check only finished deliveries matching this batch, once per video and against the queue version we will save.
    const deliveries = new Set<string>();
    for (const job of current.trabajos) {
      if (
        job.fuente === sheet.id &&
        job.codigo &&
        job.vid &&
        job.estado === "revisar" &&
        validItems.some((item) => item.codigo === job.codigo && item.estilo === job.estilo)
      )
        deliveries.add(job.vid);
    }
    const available = new Set(
      await Promise.all([...deliveries].map(async (vid) => ((await inLibrary(env, vid)) ? vid : null))),
    );
    validItems.forEach((item, index) => {
      if (queueFull) return;
      // same board video already requested (queued or done), or the same request just made (double tap): it is not repeated
      const duplicate = current.trabajos.find(
        (job) =>
          job.fuente === sheet.id &&
          job.estilo === item.estilo &&
          (item.codigo
            ? job.codigo === item.codigo && (isActive(job) || (job.vid && available.has(job.vid)))
            : isActive(job) &&
              job.piezas.join(",") === item.piezas.join(",") &&
              JSON.stringify(job.pasos || null) === JSON.stringify(item.pasos || null)),
      );
      if (duplicate) {
        duplicates.push(duplicate);
        return;
      }
      if (current.trabajos.filter(isActive).length >= SCALE_MAX_ACTIVE) {
        queueFull = `Ya hay ${SCALE_MAX_ACTIVE} videos esperando a Claude: esperá a que se hagan algunos`;
        return;
      }
      const job: RenderJob = {
        id: `r${newId()}`,
        fuente: sheet.id,
        piezas: item.piezas,
        ...(item.codigo ? { codigo: item.codigo } : {}),
        nombre: item.nombre,
        texto: item.texto,
        dur: item.dur,
        ...(item.aMano ? { ...(item.pasos ? { pasos: item.pasos } : {}), aMano: item.aMano } : {}),
        ...(item.estilo !== undefined ? { estilo: item.estilo } : {}),
        estado: item.aMano ? "aclaude" : "pendiente",
        creado: new Date(nowMs + index).toISOString(),
        por: user.name,
      };
      current.trabajos.push(job);
      createdJobs.push(job);
    });
    // the oldest finished ones go away
    while (current.trabajos.length > SCALE_MAX_JOBS) {
      const finished = current.trabajos.findIndex((job) => !isActive(job));
      if (finished < 0) break;
      current.trabajos.splice(finished, 1);
    }
    if (!createdJobs.length) return false;
  });
  if (!queue) fail(409, CROSSED);
  // 21-11: «Claude atento» · 29-11: only what needs Claude; a plain «pendiente» is done for free by the automatic render while it is on
  const forClaude = createdJobs.filter(needsClaude(await scaleHelperAlive(env)));
  const firstForClaude = forClaude[0];
  if (firstForClaude)
    await notifyWatch(env, null, { kind: "render", board, n: forClaude.length, title: firstForClaude.nombre });
  if (!isBatch) {
    if (!createdJobs.length && queueFull) fail(429, queueFull);
    return sendJson(c, { trabajo: createdJobs[0] || duplicates[0] || null });
  }
  return sendJson(c, {
    trabajos: [...createdJobs, ...duplicates],
    creados: createdJobs.length,
    omitidos: [
      ...skipped,
      ...duplicates.map((job) => ({ codigo: job.codigo || null, nombre: job.nombre, motivo: "ya estaba en la cola" })),
    ],
    ...(queueFull ? { lleno: queueFull as string } : {}),
  });
}

const JOB_OPERATIONS = ["claim", "done", "error", "retry", "delete", "to-claude"] as const;
type JobOperation = (typeof JOB_OPERATIONS)[number];

/** What Claude (or the automatic render) sends to move a job. */
export interface JobOperationSent {
  motor?: string;
  chat?: { link?: string; nombre?: string };
  /** The delivery on done, or the deleted delivery a retry replaces. Workers retry interrupted jobs without it. */
  vid?: string;
  error?: string;
  motivo?: string;
}

async function moveJob(
  c: Context<ReloopEnv>,
  board: string,
  jobId: string,
  operation: JobOperation,
  sent: Record<string, unknown>,
) {
  const env = c.env;
  const now = new Date().toISOString();
  const nowMs = Date.parse(now);
  // before saving anything
  if (operation === "done" && !(isVideoId(sent.vid) && (await env.VIDEOS.head(`v/${sent.vid}`))))
    fail(404, "Ese video no está en Reloop");
  let job: RenderJob | null = null;
  let problem: [404 | 409 | 400, string] | null = null;
  let replacingDelivery = false;
  const queue = await updateQueue(env, board, async (current) => {
    replacingDelivery = false;
    const index = current.trabajos.findIndex((each) => each.id === jobId);
    job = current.trabajos[index] || null;
    if (!job) {
      problem = [404, "Ese video ya no está en la cola"];
      return false;
    }
    if (operation === "delete") {
      current.trabajos.splice(index, 1);
      return;
    }
    if (operation === "to-claude") {
      // the automatic helper cannot do it (another board, pieces without a take…): it is left for Claude, with the reason
      if (job.estado !== "pendiente") {
        problem = [409, "Ese pedido ya no está esperando"];
        return false;
      }
      const reason = squeeze(sent.motivo, 160);
      Object.assign(job, {
        estado: "aclaude",
        aMano: [...new Set([...(job.aMano || []), ...(reason ? [reason] : [])])],
      });
      delete job.tomado;
      delete job.motor;
      return;
    }
    if (operation === "claim") {
      if ((job.estado === "aclaude" || (job.aMano && job.aMano.length)) && squeeze(sent.motor, 40) === "auto") {
        problem = [409, "Esta la hace Claude a mano"];
        return false;
      }
      const stale = job.estado === "renderizando" && nowMs - Date.parse(job.tomado || "0") > SCALE_STALE_MS;
      if (!(job.estado === "pendiente" || job.estado === "aclaude" || stale)) {
        problem = [409, "Ya lo está haciendo Claude"];
        return false;
      }
      Object.assign(job, { estado: "renderizando", tomado: now, motor: squeeze(sent.motor, 40) });
      delete job.error;
      // 21-11: the Claude chat that is doing it («Ir al chat»)
      const chat = cleanChatLink(sent.chat);
      if (chat) job.chat = chat;
      else delete job.chat;
    } else if (operation === "done") {
      // the video is already in Reloop: it is left for review
      if (!isVideoId(sent.vid)) {
        problem = [400, "Falta el id del video de Reloop"];
        return false;
      }
      Object.assign(job, { estado: "revisar", vid: sent.vid, listo: now });
      delete job.error;
    } else if (operation === "error") {
      Object.assign(job, { estado: "error", error: squeeze(sent.error, 300) || "No se pudo generar el video" });
    } else {
      // A phone and the computer can request the same replacement. Keep the worker's new claim on the second tap.
      if (sent.vid !== undefined && sent.vid !== job.vid) return false;
      replacingDelivery = !!job.vid;
      if (job.vid && (await inLibrary(env, job.vid))) {
        problem = [409, "El video ya está en la biblioteca. Actualizá el proyecto para verlo."];
        return false;
      }
      Object.assign(job, { estado: job.aMano && job.aMano.length ? "aclaude" : "pendiente" });
      if (replacingDelivery) {
        delete job.vid;
        delete job.listo;
        delete job.chat;
      }
      delete job.error;
      delete job.tomado;
      delete job.motor;
    }
  });
  const reported = problem as [404 | 409 | 400, string] | null;
  if (reported) fail(reported[0], reported[1]);
  if (!queue) fail(409, CROSSED);
  const moved = job as RenderJob | null;
  // 29-11: the automatic render handed it to Claude
  if (moved && (operation === "to-claude" || (replacingDelivery && needsClaude(await scaleHelperAlive(env))(moved))))
    await notifyWatch(env, null, { kind: "render", board, n: 1, title: moved.nombre });
  return sendJson(c, { trabajo: operation === "delete" ? null : moved });
}

/** A scale route's unexpected failure: the page shows it and the detail goes along. */
function queueFailure(caughtError: Error, c: Context<ReloopEnv>) {
  if (caughtError instanceof ApiFailure) return sendJsonStatus(c, caughtError.body, caughtError.status);
  console.error(`scale: ${c.req.method} ${new URL(c.req.url).pathname} falló`, caughtError);
  return sendJsonStatus(
    c,
    { error: "Algo falló al guardar la cola", detalle: String(caughtError?.message || caughtError).slice(0, 200) },
    500,
  );
}

/** The render queue of each board. */
const renderRoutes = new Hono<ReloopEnv>()
  .use("/api/scale/:board/render", requireOwner)
  .use("/api/scale/:board/render/*", requireOwner)
  .get("/api/scale/:board/render", async (c) => {
    const { queue, etag } = await readQueue(c.env, boardIdOf(c));
    return sendJson(c, { trabajos: queue.trabajos, queueVersion: etag });
  })
  .post("/api/scale/:board/render", jsonBody<RenderSent>(), async (c) =>
    queueRender(c, boardIdOf(c), objectOrEmpty(c.req.valid("json"))),
  )
  .post("/api/scale/:board/render/:job/:operation", jsonBody<JobOperationSent>(), async (c) => {
    const board = boardIdOf(c);
    const jobId = c.req.param("job");
    const operation = JOB_OPERATIONS.find((each) => each === c.req.param("operation"));
    if (!isRenderJobId(jobId) || !operation) fail(404, "no existe");
    return moveJob(c, board, jobId, operation, objectOrEmpty(c.req.valid("json")));
  })
  .all("/api/scale/:board/render/*", (c) => {
    boardIdOf(c);
    return sendJsonStatus(c, { error: "no existe" }, 404);
  })
  .onError(queueFailure);

export const scaleRoutes = new Hono<ReloopEnv>()
  // (v2.6) the helper reports every 15 s that it is on: if it does not, the page shows its requests as «Espera a Claude»
  .use("/api/scale-helper", requireOwner)
  .get("/api/scale-helper", queryOf<{ board?: string }>(), async (c) => {
    const board = c.req.query("board");
    if (board !== undefined && !isBoardId(board)) fail(400, "El identificador del proyecto no es válido");
    // A missing delivery can be requested on another device. Check only the metadata until the queue changes.
    const [alive, queue] = await Promise.all([
      scaleHelperAlive(c.env),
      board ? c.env.VIDEOS.head(queueKey(board)) : null,
    ]);
    return sendJson(c, { alive, ...(board ? { queueVersion: queue?.etag ?? null } : {}) });
  })
  .post("/api/scale-helper", jsonBody<{ alive?: boolean }>(), async (c) => {
    await setScaleHelperAlive(c.env, objectOrEmpty(c.req.valid("json")).alive !== false);
    return sendJson(c, { ok: true as const });
  })
  .route("/", renderRoutes)
  .use("/api/scale", requireOwner)
  .use("/api/scale/*", requireOwner)
  .get("/api/scale", async (c) => {
    const page = await c.env.VIDEOS.list({ prefix: SCALE_BOARDS });
    const rows = await Promise.all(
      page.objects
        .filter((object) => object.key.endsWith(".json"))
        .map(async (object) => {
          const board = await (await c.env.VIDEOS.get(object.key))?.json<Board>();
          return (
            board && {
              id: board.id,
              nombre: board.nombre,
              campana: board.campana,
              total: (board.videos || []).length,
              grupo: board.grupo || null,
              oculto: !!board.oculto,
              carpeta: board.carpeta || null,
              creado: board.creado || null,
              modo: board.modo || null,
              estilo: board.estilo || null,
              pedido: board.pedido ? board.pedido.estado : null,
              guion: board.pedido && board.pedido.guion ? board.pedido.guion.id || null : null,
              fuentes: (board.fuentes || []).length,
            }
          );
        }),
    );
    return sendJson(
      c,
      rows.filter((row) => !!row),
    );
  })
  // 21-11: a new project from the page (Guiones, Biblioteca or Variantes de video)
  .post("/api/scale", jsonBody<NewProjectSent>(), async (c) => createProject(c, objectOrEmpty(c.req.valid("json"))))
  // 21-11: the styles for «Editado · …» (the video skills)
  .get("/api/styles", requireOwner, async (c) => sendJson(c, { styles: await scaleStyles(c.env) }))
  .get("/api/scale/:board", async (c) => {
    const board = await c.env.VIDEOS.get(boardKey(boardIdOf(c)));
    if (!board) fail(404, "no existe");
    // the board as it was saved, streamed (it can be big)
    return c.body(board.body as never, 200, { "content-type": "application/json" }) as unknown as Response &
      TypedResponse<Board, 200, "json">;
  })
  // 21-11: name, group, hide, crudo cortado or style, loaded raw videos
  .patch("/api/scale/:board", jsonBody<ProjectChangeSent>(), async (c) =>
    updateProject(c, boardIdOf(c), objectOrEmpty(c.req.valid("json"))),
  )
  // 21-11: «Eliminar» from the ⋯ (goes to the trash, can be recovered)
  .delete("/api/scale/:board", async (c) => deleteProject(c, boardIdOf(c)))
  // 21-11: Claude uploads the assembled sheet (the whole board); what the person chose is kept
  .put("/api/scale/:board", jsonBody<Board>(), async (c) => {
    const id = boardIdOf(c);
    const sent = objectOrNull(c.req.valid("json")) as Board | null;
    if (!sent) fail(400, "tablero");
    const previous = (await readBoard(c.env, id)) || ({} as Partial<Board>);
    // whatever the body does not bring is kept (group, mode, request… and what the online Reloop added)
    for (const key of Object.keys(previous)) if (!(key in sent)) sent[key] = previous[key];
    if (Array.isArray(sent.fuentes) && Array.isArray(previous.fuentes)) {
      for (const sheet of sent.fuentes) {
        const before = sheet && previous.fuentes.find((each) => each && each.id === sheet.id);
        if (before) for (const key of Object.keys(before)) if (!(key in sheet)) sheet[key] = before[key];
      }
    }
    sent.id = id;
    await c.env.VIDEOS.put(boardKey(id), JSON.stringify(sent), JSON_TYPE);
    return sendJson(c, { ok: true as const });
  })
  // 28/11/2026: before, an extra segment overwrote or deleted the board without trash
  .all("/api/scale/:board/*", (c) => {
    boardIdOf(c);
    return sendJsonStatus(c, { error: `Ruta desconocida: ${new URL(c.req.url).pathname}` }, 404);
  });
