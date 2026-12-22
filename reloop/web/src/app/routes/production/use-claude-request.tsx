/**
 * Asking Claude for something from the page where the result shows up (Series, Historias): the request goes to the queue
 * and its state, its question and its result stay on that same page. A request that was already going when the page opens
 * is picked up too.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { inProgress, type Job, type JobKind } from "../../../comun/production/jobs.ts";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import { jobQuery, jobsQuery, keys, newId } from "./data.ts";
import { JobPanel } from "./job-panel.tsx";
import { useSendJob } from "./use-send-job.ts";

const DONE_NOTICE_MS = 6000;

/** What a page needs to ask Claude. */
export interface ClaudeRequest {
  /** Sends what the person wrote; answers whether Reloop took it (when not, the page keeps the text). */
  send: (request: string) => Promise<boolean>;
  sending: boolean;
  /** Where the request stands, or `null` when there is none in course. */
  status: ReactNode;
}

/**
 * The request of one kind that a page sends and follows.
 *
 * @param options its kind, the piece it is about (then only the requests about that piece count) and what the page does
 *   when Claude finishes.
 * @returns how to send it and its state.
 */
export function useClaudeRequest({
  kind,
  resource = "",
  onDone,
}: {
  kind: JobKind;
  resource?: string;
  onDone: (job: Job) => void;
}): ClaudeRequest {
  const api = useApi();
  const cache = useQueryClient();
  const sendJob = useSendJob();
  const jobs = useQuery(jobsQuery(api));
  const [followed, setFollowed] = useState("");
  const [closed, setClosed] = useState("");
  const going = jobs.data?.find(
    (job) =>
      job.kind === kind &&
      job.id !== closed &&
      (!resource || job.resources.includes(resource)) &&
      (inProgress(job.state) || job.state === "waiting"),
  );
  if (!followed && going) setFollowed(going.id);
  const job = useQuery(jobQuery(api, followed)).data;

  const onClosed = useEffectEvent((closedJob: Job) => {
    setClosed(closedJob.id);
    setFollowed("");
    if (closedJob.state !== "completed") return;
    notify.info(closedJob.message, DONE_NOTICE_MS);
    onDone(closedJob);
  });
  useEffect(() => {
    if (job && (job.state === "completed" || job.state === "cancelled")) onClosed(job);
  }, [job]);

  const submission = useMutation({
    mutationKey: ["production", "send", kind],
    mutationFn: (request: string) =>
      sendJob({
        projectId: resource || "project:" + newId(),
        request,
        kind,
        resources: resource ? [resource] : [],
        mode: "auto",
      }),
    onSuccess: (saved) => {
      setFollowed(saved.id);
      void cache.invalidateQueries({ queryKey: keys.jobs });
    },
  });
  async function send(request: string): Promise<boolean> {
    try {
      await submission.mutateAsync(request);
      return true;
    } catch (sendError) {
      notify.error(`No se pudo mandar el pedido: ${reasonForPerson(sendError)}`);
      return false;
    }
  }
  return { send, sending: submission.isPending, status: followed ? <JobPanel key={followed} id={followed} /> : null };
}
