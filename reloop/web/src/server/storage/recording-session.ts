/**
 * Derives the spoken blocks and supporting material from the same script on both devices.
 * @module recording-session
 */
import { closingReviewId, REVIEW_IN_PROGRESS, SCRIPT_STATE } from "../../comun/script-review.ts";
import type { Script, Shot } from "./preproduction.ts";
import { fail } from "../http.ts";
import { isVideoId } from "./video-meta.ts";
import { reviewForViewer } from "./recording-review.ts";

export interface RecordingBlock {
  id: string;
  label: string;
  text: string;
  shots: Shot[];
  /** How to say it (the script's `como_decirlo`), when it has a note. */
  delivery?: string;
}

export interface RecordingSupport {
  id: string;
  text: string;
}

/** Owner actions only. The server chooses the next block and computes totals. */
export type RecordingCommand =
  | { action: "complete" | "repeat" | "select"; blockId: string }
  | { action: "video"; videoId: string; linked: boolean }
  | { action: "support-video"; supportId: string; videoId: string | null }
  | { action: "support"; supportId: string; ready: boolean };

export interface RecordingProgress {
  /** Los cierres alternativos guardan sus marcas sin sumarse a la duración ni a los bloques visibles. */
  otherClosings?: Record<string, { complete: boolean; retakes: number; selected?: boolean }>;
  currentBlock: string | null;
  completedBlocks: string[];
  retakes: Record<string, number>;
  readySupports: string[];
  supportVideos?: Record<string, string>;
  videoIds: string[];
  updatedAt: string;
}

export interface RecordingSummary {
  currentBlock: string | null;
  completed: number;
  total: number;
  pendingSupports: number;
  supportVideoIds?: string[];
  videoIds: string[];
  updatedAt: string;
}

const deliveryOf = (note: string | undefined) => (note ? { delivery: note } : {});

/**
 * Builds one sequence with each opening exactly once.
 * @param script - The active script with its selected hook and closing.
 * @returns Each opening in full, followed by the shared lines and the selected closing once.
 */
export function recordingBlocks(script: Script): RecordingBlock[] {
  const openings = [script.ganchos[0], ...script.variantes];
  const blocks: RecordingBlock[] = openings.map((hook, index) => ({
    id: `hook-${index + 1}`,
    label: `Apertura ${index + 1}`,
    text: hook.dice,
    shots: hook.tomas ?? [],
    ...deliveryOf(hook.como_decirlo),
  }));
  script.partes.forEach((part, index) => {
    blocks.push({
      id: `body-${index + 1}`,
      label: `Cuerpo · ${index + 1}`,
      text: part.texto,
      shots: part.tomas ?? [],
      ...deliveryOf(part.como_decirlo),
    });
  });
  if (script.cierre)
    blocks.push({
      id: "closing",
      label: "Cierre",
      text: script.cierre,
      shots: script.cierre_tomas ?? [],
      ...deliveryOf(script.cierre_como_decirlo),
    });
  return blocks;
}

/** Visual supports belong to the specific lines where they appear. */
function recordingSupports(script: Script): RecordingSupport[] {
  const supports: RecordingSupport[] = [];
  script.partes.forEach((part, index) => {
    if (part.pantalla) supports.push({ id: `body-${index + 1}`, text: part.pantalla });
  });
  return supports;
}

/**
 * A removed cue cannot count as ready or supply a video to an editing job.
 * @param script - The current text and its saved recording progress.
 * @returns Only the visual cues, readiness marks and clip links that still apply.
 */
export function supportProgress(script: Script) {
  const supports = recordingSupports(script);
  const supportIds = new Set(supports.map((support) => support.id));
  const ready = new Set(script.recording?.readySupports);
  return {
    supports,
    readySupports: [...supportIds].filter((id) => ready.has(id)),
    supportVideos: Object.fromEntries(
      Object.entries(script.recording?.supportVideos ?? {}).filter(([id]) => supportIds.has(id)),
    ),
  };
}

/** A user can mark a script as recorded directly from the editor without opening a recording session. */
function progressOf(script: Script) {
  const blocks = recordingBlocks(script);
  const finished = script.estado === SCRIPT_STATE.recorded;
  return {
    blocks,
    currentBlock: script.recording ? script.recording.currentBlock : finished ? null : blocks[0]!.id,
    completedBlocks: script.recording?.completedBlocks ?? (finished ? blocks.map((block) => block.id) : []),
    retakes: script.recording?.retakes ?? {},
    ...supportProgress(script),
    videoIds: script.recording?.videoIds ?? [],
    updatedAt: script.recording?.updatedAt ?? null,
  };
}

/** Incluye las marcas implícitas de «Ya lo grabé» aunque todavía no se haya abierto la guía. */
function recordingProgress(script: Script, view = progressOf(script)): RecordingProgress {
  return {
    ...(script.recording?.otherClosings ? { otherClosings: script.recording.otherClosings } : {}),
    currentBlock: view.currentBlock,
    completedBlocks: view.completedBlocks,
    retakes: view.retakes,
    readySupports: view.readySupports,
    supportVideos: view.supportVideos,
    videoIds: view.videoIds,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Opens the last confirmed block, or the first spoken block before the first save.
 * @param script - The stored script.
 * @returns The data needed to direct one block and browse the sequence.
 */
export function recordingView(script: Script) {
  const progress = progressOf(script);
  return {
    ...progress,
    id: script.id,
    title: script.titulo,
    version: script.editado,
    state: script.estado,
    wordsPerSecond: script.ritmo,
    review: reviewForViewer(script, progress.blocks),
    files: script.recursos?.archivos ?? [],
    missingInformation: script.falta ?? "",
    promisedResource: script.pedido?.tipo === "comenta" ? script.pedido.que : "",
  };
}

/** Summarizes a recording for the project and the queue without reading any media. */
export function recordingSummary(script: Script): RecordingSummary | undefined {
  const progress = script.recording;
  if (!progress) return undefined;
  const { blocks, supports, readySupports, supportVideos } = progressOf(script);
  const supportVideoIds = [...new Set(Object.values(supportVideos))];
  return {
    currentBlock: progress.currentBlock,
    completed: progress.completedBlocks.length,
    total: blocks.length,
    pendingSupports: supports.length - readySupports.length,
    ...(supportVideoIds.length ? { supportVideoIds } : {}),
    videoIds: progress.videoIds,
    updatedAt: progress.updatedAt,
  };
}

/**
 * Applies one versioned command in the same conditional write as the script status.
 * @param script - The latest document read by changeScript.
 * @param sent - The untrusted action and the version displayed by the client.
 * @returns The changed script, still to be committed.
 * @throws 409 for stale progress or a take under review, 400 for an invalid block or action.
 */
export function applyRecordingCommand(script: Script, sent: Record<string, unknown>): Script {
  if (typeof sent.version !== "number") fail(400, "Falta la versión del guion. Volvé a abrirlo.");
  if (sent.version !== script.editado)
    fail(409, "El guion o la grabación cambió en otro dispositivo. Actualizá para continuar.");
  const view = progressOf(script);
  const progress = recordingProgress(script, view);
  const { action, blockId, supportId } = sent;
  if (script.estado === SCRIPT_STATE.review && (action === "repeat" || action === "complete"))
    fail(409, REVIEW_IN_PROGRESS);
  if (action === "video") {
    if (!isVideoId(sent.videoId) || typeof sent.linked !== "boolean")
      fail(400, "Elegí un video de la biblioteca para vincular o quitar.");
    const videos = new Set(progress.videoIds);
    if (sent.linked) videos.add(sent.videoId);
    else videos.delete(sent.videoId);
    progress.videoIds = [...videos];
  } else if (action === "support" || action === "support-video") {
    if (typeof supportId !== "string" || !view.supports.some((item) => item.id === supportId))
      fail(400, "Elegí un apoyo de este guion.");
    const isReady = action === "support" ? sent.ready : sent.videoId !== null;
    if (typeof isReady !== "boolean") fail(400, "Elegí un apoyo de este guion y marcá si está listo.");
    if (action === "support-video") {
      const links = { ...view.supportVideos };
      if (sent.videoId === null) delete links[supportId];
      else if (isVideoId(sent.videoId)) links[supportId] = sent.videoId;
      else fail(400, "Elegí un video de la biblioteca para ese apoyo.");
      progress.supportVideos = links;
    }
    const ready = new Set(progress.readySupports);
    if (isReady) ready.add(supportId);
    else ready.delete(supportId);
    progress.readySupports = [...ready];
  } else {
    const index = view.blocks.findIndex((block) => block.id === blockId);
    if (typeof blockId !== "string" || index < 0) fail(400, "Elegí un bloque de este guion.");
    if (action === "select" && !progress.completedBlocks.includes(blockId)) {
      progress.currentBlock = blockId;
    } else if (action === "repeat") {
      progress.retakes = { ...progress.retakes, [blockId]: (progress.retakes[blockId] ?? 0) + 1 };
      progress.completedBlocks = progress.completedBlocks.filter((id) => id !== blockId);
      progress.currentBlock = blockId;
      script.estado = SCRIPT_STATE.ready;
    } else if (action === "complete" && progress.currentBlock === blockId) {
      const completed = new Set([...progress.completedBlocks, blockId]);
      progress.completedBlocks = [...completed];
      const remaining = [...view.blocks.slice(index + 1), ...view.blocks.slice(0, index)];
      progress.currentBlock = remaining.find((block) => !completed.has(block.id))?.id ?? null;
      script.estado = progress.currentBlock ? SCRIPT_STATE.ready : SCRIPT_STATE.recorded;
    } else {
      fail(400, "Esa acción no corresponde al bloque que estás grabando.");
    }
    // Un avance deliberado en la guía tiene prioridad sobre un cierre que quedó fuera de la lectura.
    for (const closing of Object.values(progress.otherClosings ?? {})) delete closing.selected;
  }
  script.recording = progress;
  return script;
}

/** An explicit move disambiguates identical phrases. Other edits match occurrences in reading order. */
export function followItems(
  previous: RecordingSupport[],
  current: RecordingSupport[],
  moved?: ReadonlyMap<string, string>,
): Map<string, string> {
  if (moved) {
    const available = new Set(current.map((item) => item.id));
    const result = new Map<string, string>();
    for (const { id } of previous) {
      const destination = moved.get(id) ?? id;
      if (available.has(destination)) result.set(id, destination);
    }
    return result;
  }
  const keyOf = (item: RecordingSupport) => `${item.id.split("-")[0]}:${item.text.replace(/<\/?em>/g, "")}`;
  const waiting = new Map<string, string[]>();
  for (let i = current.length - 1; i >= 0; i--) {
    const item = current[i]!;
    const key = keyOf(item);
    const ids = waiting.get(key) ?? [];
    ids.push(item.id);
    waiting.set(key, ids);
  }
  const matched = new Map<string, string>();
  for (const item of previous) {
    const replacement = waiting.get(keyOf(item))?.pop();
    if (replacement) matched.set(item.id, replacement);
  }
  return matched;
}

/**
 * Keeps the owner's progress across a save by the editor or the kit. Changed words become pending.
 * @param previous - The version before editing.
 * @param current - The clean new document, never the caller's own recording data.
 * @param positions - Exact positions for a pure reorder, when known.
 * @returns The new document with only still-applicable marks, or without a session if none existed.
 */
export function carryRecording(
  previous: Script | null,
  current: Script,
  positions?: ReadonlyMap<string, string>,
): Script {
  if (!previous) return current;
  const saved =
    previous.recording ??
    (positions?.has("closing") && previous.estado === SCRIPT_STATE.recorded ? recordingProgress(previous) : undefined);
  if (!saved) return current;
  const blocks = recordingBlocks(current);
  const allOptions = (script: Script) => [
    ...recordingBlocks(script),
    ...script.cierres_extra.map((text, index) => ({ id: closingReviewId(index + 2), text })),
  ];
  const blockMap = followItems(allOptions(previous), allOptions(current), positions);
  const supportMap = followItems(recordingSupports(previous), recordingSupports(current));
  const completed = new Set<string>();
  const retakes: Record<string, number> = {};
  const otherClosings: NonNullable<RecordingProgress["otherClosings"]> = {};
  let restored: string | undefined;
  for (const [from, to] of blockMap) {
    const prior = saved.otherClosings?.[from];
    const complete = prior?.complete ?? saved.completedBlocks.includes(from);
    const count = prior?.retakes ?? saved.retakes[from] ?? 0;
    if (to.startsWith("closing-")) {
      const selected = from === saved.currentBlock || prior?.selected;
      if (complete || count || selected)
        otherClosings[to] = { complete, retakes: count, ...(selected && { selected }) };
    } else {
      if (prior?.selected && !complete) restored = to;
      if (complete) completed.add(to);
      if (count) retakes[to] = count;
    }
  }
  const active = saved.currentBlock && blockMap.get(saved.currentBlock);
  const next = blocks.find((block) => !completed.has(block.id))?.id ?? null;
  const progress: RecordingProgress = {
    ...saved,
    currentBlock: restored ?? (active && !active.startsWith("closing-") ? active : next),
    completedBlocks: [...completed],
    readySupports: saved.readySupports.flatMap((id) => supportMap.get(id) ?? []),
    supportVideos: Object.fromEntries(
      Object.entries(saved.supportVideos ?? {}).flatMap(([id, videoId]) => {
        const moved = supportMap.get(id);
        return moved ? [[moved, videoId]] : [];
      }),
    ),
    retakes,
  };
  if (Object.keys(otherClosings).length) progress.otherClosings = otherClosings;
  else delete progress.otherClosings;
  const finished = current.estado === SCRIPT_STATE.recorded;
  if (finished !== (previous.estado === SCRIPT_STATE.recorded)) {
    // Un reinicio manual también invalida lo grabado en los cierres que en este momento no se leen.
    for (const closing of Object.values(otherClosings)) {
      delete closing.selected;
      if (!finished) closing.complete = false;
    }
    progress.completedBlocks = finished ? blocks.map((block) => block.id) : [];
    progress.currentBlock = finished ? null : blocks[0]!.id;
    progress.updatedAt = new Date().toISOString();
  } else if (current.estado !== SCRIPT_STATE.review) {
    current.estado = next ? SCRIPT_STATE.ready : SCRIPT_STATE.recorded;
  }
  return { ...current, recording: progress };
}
