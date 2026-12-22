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

/** The requests of a page about no piece in particular. */
const withoutMaterial = (resources: readonly string[]) => !resources.length;

/** What a page needs to ask Claude. */
export interface ClaudeRequest {
  /** Sends what the person wrote and what it starts from (a video…); answers whether Reloop took it (when not, the page keeps the text). */
  send: (request: string, material?: readonly string[]) => Promise<boolean>;
  sending: boolean;
  /** Where the request stands, why it could not be read, or `null` when there is none in course. */
  status: ReactNode;
}

/**
 * The request of one kind that a page sends and follows.
 *
 * @param options its kind, the piece it is about (only the requests about that piece count; without one, only those about
 *   no piece, or the ones `isOwn` takes), how the page reads again what Claude saved (with each delivery and when the
 *   request stops, however it ended) and what else it does when Claude finishes or the person cancels. Another piece starts
 *   over with its own request.
 * @returns how to send it and its state.
 */
export function useClaudeRequest({
  kind,
  resource = "",
  isOwn: isOwnMaterial = withoutMaterial,
  onSaved,
  onDone,
  onCancelled,
}: {
  kind: JobKind;
  resource?: string;
  /** Without a piece: whether a request with this material belongs to the page. */
  isOwn?: (resources: readonly string[]) => boolean;
  onSaved: () => void;
  onDone?: (job: Job) => void;
  onCancelled?: () => void;
}): ClaudeRequest {
  const api = useApi();
  const cache = useQueryClient();
  const sendJob = useSendJob();
  const jobs = useQuery(jobsQuery(api));
  const [followed, setFollowed] = useState("");
  /** The ones that ended: the list may still show them in course until its next read. */
  const [closed, setClosed] = useState<readonly string[]>([]);
  const [sent, setSent] = useState("");
  const [followedResource, setFollowedResource] = useState(resource);
  if (followedResource !== resource) {
    setFollowedResource(resource);
    setFollowed("");
  }
  const isOwn = (job: Pick<Job, "kind" | "resources">) =>
    job.kind === kind && (resource ? job.resources.includes(resource) : isOwnMaterial(job.resources));
  // the newest first, as the server sends them
  const own = jobs.data?.filter(isOwn) ?? [];
  const open =
    own.find((job) => !closed.includes(job.id) && (inProgress(job.state) || job.state === "waiting")) ??
    own.slice(0, 1).find((job) => !closed.includes(job.id) && job.state !== "cancelled" && canResume(job.state));
  if (followedResource === resource && !followed && open) setFollowed(open.id);
  const job = useQuery(jobQuery(api, followed)).data;
  const outcome = job?.id === followed ? job : undefined;

  const onClosed = useEffectEvent((closedJob: Job) => {
    setClosed((ids) => [...ids, closedJob.id]);
    setFollowed("");
    if (closedJob.state !== "completed") return onCancelled?.();
    notify.info(closedJob.message, DONE_NOTICE_MS);
    onDone?.(closedJob);
  });
  useEffect(() => {
    if (outcome && (outcome.state === "completed" || outcome.state === "cancelled")) onClosed(outcome);
  }, [outcome]);

  // what Claude saved is read again with each delivery and when it stops, however it ended
  const stopped = !!outcome && !inProgress(outcome.state) && outcome.state !== "waiting";
  const delivered = outcome?.outputs.length ?? 0;
  const onAdvanced = useEffectEvent(onSaved);
  useEffect(() => {
    if (stopped || delivered) onAdvanced();
  }, [followed, stopped, delivered]);

  // kept until Reloop takes the request, so trying again after a lost answer is the same request
  const newProject = useRef("");
  const submission = useMutation({
    mutationKey: ["production", "send", kind],
    mutationFn: ({ request, material }: { request: string; material: readonly string[] }) => {
      if (!newProject.current) newProject.current = "project:" + newId();
      return sendJob({
        projectId: resource || newProject.current,
        request,
        kind,
        resources: resource ? [resource, ...material] : [...material],
        mode: "auto",
      });
    },
    onSuccess: (saved) => {
      newProject.current = "";
      // the person may have moved on to another piece while it was being sent
      if (isOwn(saved)) {
        setFollowed(saved.id);
        setSent(saved.id);
      }
      void cache.invalidateQueries({ queryKey: keys.jobs });
    },
  });
  async function send(request: string, material: readonly string[] = []): Promise<boolean> {
    try {
      await submission.mutateAsync({ request, material });
      return true;
    } catch (sendError) {
      notify.error(`No se pudo mandar el pedido: ${reasonForPerson(sendError)}`);
      return false;
    }
  }
  let status: ReactNode = null;
  if (followed) status = <JobPanel key={followed} id={followed} reveal={followed === sent} />;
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
