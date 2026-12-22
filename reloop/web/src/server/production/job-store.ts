/** One document per request. Only its compare-and-swap winner can hand work to a worker. */
import type { Job, JobSummary, JobState } from "../../comun/production/jobs.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { listObjects } from "../storage/video-meta.ts";
import { isProductionId } from "./workspace.ts";

const PREFIX = "production/jobs/";
const SUMMARY_BYTES = 1850;
const PARALLEL_READS = 5;
export const JOB_CONFLICT = "El pedido cambió en otro lugar. Volvé a abrirlo para ver cómo sigue.";
export interface JobRecord extends Job {
  lease: string | null;
  leaseUntil: string | null;
  originalMode: Job["mode"];
}

function keyOf(id: string) {
  if (!isProductionId(id)) fail(400, "Revisá el identificador del pedido.");
  return PREFIX + id + ".json";
}

function visibleState(state: JobState, until: string | null): JobState {
  if (until && until <= new Date().toISOString()) {
    if (state === "running") return "interrupted";
    if (state === "cancelling") return "cancelled";
  }
  return state;
}

/** Explicit response shapes prevent a lease leaking into history, listings or a clipboard. */
function summaryOf(job: JobRecord): JobSummary {
  const { id, projectId, mode, kind, title, revision, createdAt, updatedAt, resources, outputs, attempt } = job;
  return {
    id,
    projectId,
    mode,
    kind,
    title,
    revision,
    createdAt,
    updatedAt,
    resources,
    outputs,
    attempt,
    ...(job.comparisonRevision ? { comparisonRevision: job.comparisonRevision } : {}),
    ...(job.expected ? { expected: job.expected } : {}),
    state: visibleState(job.state, job.leaseUntil),
  };
}

export function publicJob(job: JobRecord): Job {
  const { request, message, messages, context, captures, metrics } = job;
  return {
    ...summaryOf(job),
    request,
    message,
    messages,
    context,
    ...(captures ? { captures } : {}),
    ...(metrics ? { metrics } : {}),
  };
}

export async function findJob(env: Bindings, id: string) {
  const object = await env.VIDEOS.get(keyOf(id));
  if (!object) return null;
  const job = await object.json<JobRecord>();
  job.state = visibleState(job.state, job.leaseUntil);
  return { job, etag: object.etag };
}

export async function readJob(env: Bindings, id: string) {
  const result = await findJob(env, id);
  if (!result) fail(404, "No encontré ese pedido.");
  return result;
}

export async function writeJob(env: Bindings, job: JobRecord, etag?: string) {
  const summary = encodeURIComponent(JSON.stringify(summaryOf(job)));
  const saved = await env.VIDEOS.put(keyOf(job.id), JSON.stringify(job), {
    httpMetadata: { contentType: "application/json" },
    onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
    customMetadata: {
      state: job.state,
      mode: job.mode,
      created: job.createdAt,
      until: job.leaseUntil ?? "",
      summary: summary.length <= SUMMARY_BYTES ? summary : "",
    },
  });
  return !!saved;
}

/** Keep the five-second listener independent of the size of briefs and conversations. */
export async function nextProductionJob(env: Bindings) {
  if (env.LOCAL_MODE !== "1") return;
  const objects = await listObjects(env.VIDEOS, PREFIX);
  let oldest: string | undefined;
  let selected: string | undefined;
  for (const { key, customMetadata } of objects) {
    const id = key.slice(PREFIX.length, -5);
    if (!key.endsWith(".json") || !isProductionId(id)) continue;
    const data = customMetadata?.state ? customMetadata : null;
    const missing = data ? null : (await readJob(env, id)).job;
    const created = data?.created ?? missing?.createdAt;
    if (
      (data?.mode ?? missing?.mode) === "auto" &&
      (data?.state ?? missing?.state) === "queued" &&
      created &&
      (!oldest || created < oldest)
    ) {
      oldest = created;
      selected = id;
    }
  }
  return selected;
}

export async function jobList(env: Bindings) {
  const jobs: JobSummary[] = [];
  const missing: string[] = [];
  for (const { key, customMetadata } of await listObjects(env.VIDEOS, PREFIX)) {
    const id = key.slice(PREFIX.length, -5);
    if (!key.endsWith(".json") || !isProductionId(id)) continue;
    if (!customMetadata?.summary) {
      missing.push(id);
      continue;
    }
    const summary = JSON.parse(decodeURIComponent(customMetadata.summary)) as JobSummary;
    summary.state = visibleState(summary.state, customMetadata.until ?? null);
    jobs.push(summary);
  }
  for (let index = 0; index < missing.length; index += PARALLEL_READS) {
    jobs.push(
      ...(await Promise.all(
        missing.slice(index, index + PARALLEL_READS).map(async (id) => summaryOf((await readJob(env, id)).job)),
      )),
    );
  }
  return jobs.sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
}
