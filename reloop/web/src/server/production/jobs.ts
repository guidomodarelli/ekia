/** Claim, checkpoint and resume local editorial work without replaying confirmed results. */
import { providerOf } from "../../comun/assistant-provider.ts";
import { jobLimits, taskNames } from "../../comun/production/constants/jobs.ts";
import { requestedPieces } from "../../comun/production/quantities.ts";
import { emptyBrief, briefLimits } from "../../comun/production/constants/brief.ts";
import { canResume, type Job, type JobKind, type JobRequest } from "../../comun/production/jobs.ts";
import { validateOutcome, type Outcome } from "../../comun/outcomes.ts";
import type { Bindings } from "../env.ts";
import { ApiFailure, fail } from "../http.ts";
import { nextUpdatedAt } from "../storage/document-text.ts";
import { checkCaptures, isCaptureId } from "../storage/outcome-captures.ts";
import { readRevision } from "../storage/comparison-data.ts";
import { comparisonBrief } from "../storage/comparison-brief.ts";
import { rulesFor } from "../storage/preference-store.ts";
import { pieceKey, readPiece, updatePiece } from "../storage/studio.ts";
import { readWatchState } from "../storage/watch-state.ts";
import { JOB_CONFLICT, findJob, publicJob, readJob, writeJob, type JobRecord } from "./job-store.ts";
import { availableResources, checkResources, recordingSources } from "./resources.ts";
import { checkedText, keepLearned, learnedOf, projectKey, resourcesOf, revisionOf, workspaceOf } from "./workspace.ts";

const DELIVERIES: Record<JobKind, string[]> = {
  freeform: [],
  suggest: [],
  script: ["script"],
  series: ["series"],
  edit: ["video"],
  compare: ["video"],
  variants: ["video", "piece"],
  stories: ["story", "piece"],
  carousel: ["piece"],
  storySlides: ["piece"],
  results: [],
};
const AUTO_LEASE_MS = 120_000;
const MANUAL_LEASE_MS = 30 * 60_000;

async function pinnedComparison(env: Bindings, resources: string[], revision: number) {
  const [base, alternative] = resources;
  if (!base?.startsWith("video:") || !alternative?.startsWith("video:"))
    fail(400, "La comparación necesita sus dos videos.");
  const { review, target } = await readRevision(env, {
    baseId: base.slice(6),
    alternativeId: alternative.slice(6),
    revision: String(revision),
  });
  return comparisonBrief(review, target, review.history).manifest;
}

/** What the person confirmed for the only idea or script of the request. With several, one could take another's rules. */
async function rulesOfText(env: Bindings, resources: string[]): Promise<string[]> {
  const [text, ...others] = resources.filter((key) => key.startsWith("idea:") || key.startsWith("script:"));
  if (!text || others.length) return [];
  const id = text.slice(text.indexOf(":") + 1);
  return await rulesFor(env, text.startsWith("idea:") ? "ideas" : "scripts", id);
}

async function contextOf(
  env: Bindings,
  { projectId, resources, comparisonRevision }: JobRequest,
): Promise<Job["context"]> {
  const { projects, preferences } = await workspaceOf(env);
  const plan = projects.find((project) => project.id === projectId);
  const { audience, goal, action } = { ...emptyBrief, ...plan };
  const recordings = await recordingSources(env, resources);
  return {
    brief: { audience, goal, action },
    ...(comparisonRevision ? { comparison: await pinnedComparison(env, resources, comparisonRevision) } : {}),
    ...(recordings.length ? { recordings } : {}),
    preferences: [...new Set([...preferences.map((rule) => rule.text), ...(await rulesOfText(env, resources))])],
  };
}

/** The screenshots belong to the only video of the request. Any other kind goes without them. */
function capturesOf(sent: Record<string, unknown>, resources: string[]) {
  const { captures } = sent;
  if (sent.kind !== "results") {
    if (captures !== undefined) fail(400, "Solo la lectura de estadísticas lleva capturas.");
    return undefined;
  }
  if (resources.length !== 1 || !resources[0]?.startsWith("video:")) fail(400, "Elegí el video de la captura.");
  if (
    !Array.isArray(captures) ||
    !captures.length ||
    captures.length > jobLimits.captures ||
    !captures.every(isCaptureId) ||
    new Set(captures).size !== captures.length
  )
    fail(400, "Subí entre una y " + jobLimits.captures + " capturas distintas.");
  return captures as string[];
}

async function checkMaterial(env: Bindings, { resources, captures }: JobRequest) {
  await checkResources(env, resources);
  if (captures) await checkCaptures(env, resources[0]!.slice("video:".length), captures);
}

function requestOf(sent: Record<string, unknown>): JobRequest {
  if (typeof sent.kind !== "string" || !Object.hasOwn(taskNames, sent.kind)) fail(400, "Elegí el tipo de pieza.");
  if (sent.mode !== "auto" && sent.mode !== "manual") fail(400, "Elegí cómo seguir con el pedido.");
  const revision = sent.comparisonRevision;
  if (
    sent.kind === "compare"
      ? typeof revision !== "number" || !Number.isSafeInteger(revision) || revision <= 0
      : revision !== undefined
  )
    fail(400, "Revisá el número de revisión de la comparación.");
  const resources = resourcesOf(sent.resources);
  const captures = capturesOf(sent, resources);
  return {
    ...(captures ? { captures } : {}),
    ...(typeof revision === "number" ? { comparisonRevision: revision } : {}),
    projectId: projectKey(sent.projectId),
    request: checkedText(sent.request, jobLimits.request, true),
    kind: sent.kind as JobKind,
    mode: sent.mode,
    resources,
  };
}

/** A retry acknowledges what was accepted, even if a later move to the trash now prevents execution. */
function replay(current: JobRecord, job: JobRequest) {
  if (
    current.projectId !== job.projectId ||
    current.kind !== job.kind ||
    current.comparisonRevision !== job.comparisonRevision ||
    current.request !== job.request ||
    current.originalMode !== job.mode ||
    JSON.stringify(current.resources) !== JSON.stringify(job.resources) ||
    JSON.stringify(current.captures) !== JSON.stringify(job.captures)
  )
    fail(409, JOB_CONFLICT);
  return publicJob(current);
}

export async function createJob(env: Bindings, id: string, sent: Record<string, unknown>) {
  const request = requestOf(sent);
  const existing = await findJob(env, id);
  if (existing) {
    const replayed = replay(existing.job, request);
    await takePiece(env, replayed);
    return replayed;
  }
  const expected = request.kind === "variants" ? requestedPieces(request.request) : undefined;
  if (expected && expected > briefLimits.resources)
    fail(400, "Dividí el pedido en grupos de hasta " + briefLimits.resources + " piezas.");
  const now = new Date().toISOString();
  const job: JobRecord = {
    ...request,
    ...(expected ? { expected } : {}),
    id,
    originalMode: request.mode,
    revision: 1,
    state: "queued",
    attempt: 0,
    createdAt: now,
    updatedAt: now,
    title: Array.from(request.request.replace(/\s+/g, " ")).slice(0, jobLimits.preview).join(""),
    message: "",
    outputs: [],
    messages: [],
    context: await contextOf(env, request),
    lease: null,
    leaseUntil: null,
  };
  await checkMaterial(env, request);
  if (await writeJob(env, job)) {
    await takePiece(env, job);
    return publicJob(job);
  }
  const { job: current } = await readJob(env, id);
  return replay(current, request);
}

function renew(job: JobRecord) {
  job.leaseUntil = new Date(Date.now() + (job.mode === "auto" ? AUTO_LEASE_MS : MANUAL_LEASE_MS)).toISOString();
}
async function save(env: Bindings, job: JobRecord, etag: string, transition = true) {
  if (transition) job.revision++;
  job.updatedAt = nextUpdatedAt(new Date().toISOString(), job.updatedAt);
  if (job.state !== "running" && job.state !== "cancelling") {
    job.lease = null;
    job.leaseUntil = null;
  }
  if (!(await writeJob(env, job, etag))) fail(409, JOB_CONFLICT);
  return publicJob(job);
}

/** The Estudio's piece a request redoes: its own project, in a request for pieces (`studio.py` delivers over it). */
function redonePieceId(job: Job): string | null {
  const isRedo = job.projectId.startsWith("piece:") && job.resources.includes(job.projectId);
  return isRedo && DELIVERIES[job.kind].includes("piece") ? job.projectId.slice("piece:".length) : null;
}

/** A piece with a request to redo it is «Hacer de nuevo» from the moment Reloop has the request. */
async function takePiece(env: Bindings, job: Job): Promise<void> {
  const id = redonePieceId(job);
  if (!id || job.state !== "queued") return;
  const taken = await updatePiece(env, id, (piece) => {
    if (piece.estado === "hacer_de_nuevo") return false;
    piece.estado = "hacer_de_nuevo";
  });
  // sending the same request again tries it again
  if (!taken) fail(409, "La pieza cambió mientras se pedía. Volvé a intentar.");
}

/**
 * The piece of a canceled redo goes back to review: nobody is on it, whoever has the page open. When the assistant
 * says it stopped (`stopped`), the piece was already released on canceling: if it is «Hacer de nuevo» it is another request's.
 */
async function releasePiece(env: Bindings, job: Job, stopped = false): Promise<void> {
  const id = redonePieceId(job);
  if (!id || (job.state !== "cancelling" && job.state !== "cancelled")) return;
  const current = await readPiece(env, pieceKey(id));
  if (!current) return; // it is in the trash
  const released = await updatePiece(
    env,
    id,
    (piece) => {
      if (stopped ? piece.estado === "hacer_de_nuevo" : piece.estado !== "hacer_de_nuevo" && !piece.trabajando)
        return false;
      if (piece.estado === "hacer_de_nuevo") piece.estado = "revisar";
      piece.trabajando = null;
    },
    current,
  );
  if (!released)
    console.error(`jobs:releasePiece no pudo liberar la pieza ${id} del pedido ${job.id}: cambió a la vez`);
}

export async function claimJob(env: Bindings, id: string, sent: Record<string, unknown>) {
  const { job, etag } = await readJob(env, id);
  if (job.state !== "queued" || sent.mode !== job.mode) fail(409, JOB_CONFLICT);
  if (job.mode === "auto") {
    const { state } = await readWatchState(env);
    if (!state.enabled) fail(409, "Activá Faro para tomar este pedido.");
    if (sent.agent !== providerOf(state)) fail(409, "El pedido espera al motor elegido en Faro.");
  } else if (sent.agent !== "codex" && sent.agent !== "other") fail(409, "El pedido espera al asistente que elegiste.");
  // A missing file or a superseded comparison must not leave the oldest automatic job at the head of the queue.
  try {
    await checkMaterial(env, job);
    job.context = await contextOf(env, job);
  } catch (error) {
    if (!(error instanceof ApiFailure) || ![400, 404, 409, 422].includes(error.status)) throw error;
    job.state = "failed";
    job.message = job.comparisonRevision
      ? "Revisá si las dos versiones siguen disponibles y si conservan los tramos elegidos. Restaurá el material o prepará una comparación nueva."
      : "Falta material del pedido. Restaurá la pieza desde la papelera o volvé a vincularla en un pedido nuevo.";
    await save(env, job, etag);
    throw error;
  }
  job.state = "running";
  job.attempt++;
  job.message = "";
  job.lease = crypto.randomUUID();
  renew(job);
  return { job: await save(env, job, etag), lease: job.lease };
}

export async function changeJob(env: Bindings, id: string, sent: Record<string, unknown>) {
  const { job, etag } = await readJob(env, id);
  if (revisionOf(sent.revision) !== job.revision) fail(409, JOB_CONFLICT);
  switch (sent.action) {
    case "reply":
      if (job.state !== "waiting") fail(409, JOB_CONFLICT);
      job.messages.push({
        author: "person",
        text: checkedText(sent.text, jobLimits.message, true),
        at: new Date().toISOString(),
      });
      job.state = "queued";
      break;
    case "cancel":
      if (job.state === "running") job.state = "cancelling";
      else if (["queued", "waiting", "interrupted", "failed"].includes(job.state)) job.state = "cancelled";
      else fail(409, JOB_CONFLICT);
      break;
    case "manual":
      if (job.state !== "queued" || job.mode !== "auto") fail(409, JOB_CONFLICT);
      job.mode = "manual";
      break;
    case "resume":
      if (!canResume(job.state)) fail(409, JOB_CONFLICT);
      job.state = "queued";
      await takePiece(env, job);
      break;
    default:
      fail(400, "Elegí cómo seguir con este pedido.");
  }
  const saved = await save(env, job, etag);
  await releasePiece(env, saved);
  return saved;
}

export async function reportJob(env: Bindings, id: string, sent: Record<string, unknown>) {
  const { job, etag } = await readJob(env, id);
  if (!job.lease || job.lease !== sent.lease || (job.state !== "running" && job.state !== "cancelling"))
    fail(409, JOB_CONFLICT);
  if (job.state === "cancelling" && sent.event !== "cancelled") return publicJob(job);
  const learned = learnedOf(sent);
  if (job.kind === "results" && sent.event === "complete") {
    const issue = validateOutcome(sent.metrics);
    if (issue) fail(422, "Informá en metrics los números que leíste. " + issue);
    job.metrics = sent.metrics as Outcome;
  } else if (sent.metrics !== undefined) fail(400, "Este pedido no lleva números.");
  const outputs = resourcesOf(sent.outputs).filter((ref) => !job.outputs.includes(ref));
  const message = checkedText(sent.message, jobLimits.message, true);
  if (outputs.some((ref) => job.resources.includes(ref) && ref.startsWith("video:")))
    fail(422, "Una toma original no cuenta como una entrega nueva.");
  await checkResources(env, outputs);
  const retained = sent.event === "complete" ? await availableResources(env, job.outputs) : job.outputs;
  job.outputs = resourcesOf([...retained, ...outputs]);
  job.message = message;
  switch (sent.event) {
    case "progress":
      renew(job);
      break;
    case "question":
      job.messages.push({ author: "assistant", text: message, at: new Date().toISOString() });
      job.state = "waiting";
      break;
    case "fail":
      job.state = "failed";
      break;
    case "cancelled":
      if (job.state !== "cancelling") fail(409, JOB_CONFLICT);
      job.state = "cancelled";
      break;
    case "complete": {
      const kinds = DELIVERIES[job.kind];
      const delivered = job.outputs.filter((ref) => kinds.some((kind) => ref.startsWith(kind + ":")));
      if (kinds.length && !delivered.length)
        fail(422, "Vinculá la pieza solicitada antes de dar el pedido por terminado.");
      const redone = redonePieceId(job);
      if (redone && (await readPiece(env, pieceKey(redone)))?.estado === "hacer_de_nuevo")
        fail(
          422,
          "La pieza sigue como estaba. Subí la versión nueva con studio.py antes de dar el pedido por terminado.",
        );
      if (job.expected && delivered.length < job.expected) {
        job.state = "failed";
        job.message =
          "Quedaron " +
          delivered.length +
          " de " +
          job.expected +
          " piezas. Retomá el pedido para completar las que faltan.";
      } else job.state = "completed";
      break;
    }
    default:
      fail(400, "Revisá el estado enviado por el asistente.");
  }
  await keepLearned(env, job.projectId, learned, "Lo pediste en «" + job.title + "»");
  const saved = await save(env, job, etag, sent.event !== "progress");
  await releasePiece(env, saved, true);
  return saved;
}
