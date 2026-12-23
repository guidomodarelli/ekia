/**
 * Asking Claude for something from the page where the result shows up (Series, Historias): the request goes to the queue
 * and its state, its question and its result stay on that same page. A request that was already going when the page
 * opens is picked up too, and so is the last one if it failed: its reason and «Retomar» stay until the person decides.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { canResume, inProgress, type Job, type JobKind } from "../../../comun/production/jobs.ts";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { jobQuery, jobsQuery, keys, newId } from "./data.ts";
import { JobPanel } from "./job-panel.tsx";
import { useSendJob } from "./use-send-job.ts";

const DONE_NOTICE_MS = 6000;

/** What a page needs to ask Claude. */
export interface ClaudeRequest {
  /** Sends what the person wrote; answers whether Reloop took it (when not, the page keeps the text). */
  send: (request: string) => Promise<boolean>;
  sending: boolean;
  /** Where the request stands, why it could not be read, or `null` when there is none in course. */
  status: ReactNode;
}

/**
 * The request of one kind that a page sends and follows.
 *
 * @param options its kind, the piece it is about (then only the requests about that piece count) and how the page
 *   reads again what Claude saved: with each delivery and when the request stops, however it ended.
 * @returns how to send it and its state.
 */
export function useClaudeRequest({
  kind,
  resource = "",
  onSaved,
}: {
  kind: JobKind;
  resource?: string;
  onSaved: () => void;
}): ClaudeRequest {
  const api = useApi();
  const cache = useQueryClient();
  const sendJob = useSendJob();
  const jobs = useQuery(jobsQuery(api));
  const [followed, setFollowed] = useState("");
  /** The ones that ended: the list may still show them in course until its next read. */
  const [closed, setClosed] = useState<readonly string[]>([]);
  // the newest first, as the server sends them
  const own = jobs.data?.filter((job) => job.kind === kind && (!resource || job.resources.includes(resource))) ?? [];
  const open =
    own.find((job) => !closed.includes(job.id) && (inProgress(job.state) || job.state === "waiting")) ??
    own.slice(0, 1).find((job) => !closed.includes(job.id) && job.state !== "cancelled" && canResume(job.state));
  if (!followed && open) setFollowed(open.id);
  const job = useQuery(jobQuery(api, followed)).data;

  const onClosed = useEffectEvent((closedJob: Job) => {
    setClosed((ids) => [...ids, closedJob.id]);
    setFollowed("");
    if (closedJob.state === "completed") notify.info(closedJob.message, DONE_NOTICE_MS);
  });
  useEffect(() => {
    if (job && (job.state === "completed" || job.state === "cancelled")) onClosed(job);
  }, [job]);

  // what Claude saved is read again with each delivery and when it stops, however it ended
  const stopped = !!job && !inProgress(job.state) && job.state !== "waiting";
  const delivered = job?.outputs.length ?? 0;
  const onAdvanced = useEffectEvent(onSaved);
  useEffect(() => {
    if (stopped || delivered) onAdvanced();
  }, [followed, stopped, delivered]);

  // kept until Reloop takes the request, so trying again after a lost answer is the same request
  const newProject = useRef("");
  const submission = useMutation({
    mutationKey: ["production", "send", kind],
    mutationFn: (request: string) => {
      if (!newProject.current) newProject.current = "project:" + newId();
      return sendJob({
        projectId: resource || newProject.current,
        request,
        kind,
        resources: resource ? [resource] : [],
        mode: "auto",
      });
    },
    onSuccess: (saved) => {
      newProject.current = "";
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
  let status: ReactNode = null;
  if (followed) status = <JobPanel key={followed} id={followed} />;
  else if (jobs.isError && !jobs.data)
    status = (
      <ApiErrorNotice
        title="No se pudo ver si Claude ya está con un pedido."
        error={jobs.error}
        onRetry={() => void jobs.refetch()}
      />
    );
  return { send, sending: submission.isPending, status };
}
