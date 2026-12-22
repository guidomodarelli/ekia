/** The production queue of a fake Reloop: it keeps what the page sends, and the test moves a request forward. */
import type { JobRequest, JobState } from "../../../web/src/comun/production/jobs.ts";
import type { FakeRequest, FakeRoutes } from "../fake-reloop.ts";

/** A request as the fake queue keeps it. */
export interface FakeJob extends JobRequest {
  id: string;
  state: JobState;
  revision: number;
  message: string;
  outputs: string[];
}

/** The queue: what was sent, its routes and how a test makes Claude advance. */
export interface FakeJobs {
  sent: FakeJob[];
  /** Adds the routes of the queue to a fake Reloop. */
  install: (routes: FakeRoutes) => void;
  /** Claude advances the last request (its next read brings the change). */
  advance: (change: Partial<FakeJob>) => void;
}

const bodyOf = (job: FakeJob) => ({
  ...job,
  title: job.request.slice(0, 40),
  createdAt: "2026-12-22T10:00:00.000Z",
  updatedAt: "2026-12-22T10:00:00.000Z",
  attempt: 0,
  messages: [],
  context: { brief: { audience: "", goal: "", action: "" }, preferences: [] },
});

/**
 * An empty queue.
 *
 * @returns the queue.
 */
export function createFakeJobs(): FakeJobs {
  const sent: FakeJob[] = [];
  return {
    sent,
    install(routes) {
      routes["GET /api/production/jobs"] = () => ({
        status: 200,
        body: { jobs: sent.map((_job, index) => bodyOf(sent.at(-1 - index)!)) },
      });
      // the id is the page's, so the routes take any
      for (const method of ["PUT", "GET", "PATCH"] as const)
        routes[`${method} /api/production/jobs/*`] = (request: FakeRequest) => answer(method, request);
    },
    advance(change) {
      const last = sent.at(-1);
      if (!last) throw new Error("ERROR: no hay pedidos. POR QUÉ: la página no mandó ninguno. CÓMO: esperá el PUT.");
      Object.assign(last, change, { revision: last.revision + 1 });
    },
  };

  function answer(method: "PUT" | "GET" | "PATCH", request: FakeRequest) {
    const id = request.path.split("/").at(-1)!;
    const existing = sent.find((job) => job.id === id);
    if (method === "PUT" && !existing) {
      const job: FakeJob = {
        ...(request.json as JobRequest),
        id,
        state: "queued",
        revision: 1,
        message: "",
        outputs: [],
      };
      sent.push(job);
      return { status: 200, body: bodyOf(job) };
    }
    if (!existing) return { status: 404, body: { error: "Ese pedido no existe" } };
    if (method === "PATCH") {
      const command = request.json as { action: string };
      existing.revision++;
      if (command.action === "cancel") existing.state = "cancelled";
      if (command.action === "manual") existing.mode = "manual";
      if (command.action === "reply") existing.state = "queued";
    }
    return { status: 200, body: bodyOf(existing) };
  }
}
