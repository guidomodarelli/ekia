/** Puts a request in Claude's queue. Sending the same one again after a failure keeps its id, so it is never doubled. */
import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import type { Job, JobRequest } from "../../../comun/production/jobs.ts";
import { useApi } from "../../api/api-context.tsx";
import { keys, newId } from "./data.ts";

/**
 * The way to send a request, with the submission key of the last attempt.
 *
 * @returns what sends a request and answers how Reloop kept it.
 */
export function useSendJob(): (request: JobRequest) => Promise<Job> {
  const api = useApi();
  const cache = useQueryClient();
  const attempt = useRef({ signature: "", id: "" });
  return async (request) => {
    const signature = JSON.stringify(request);
    if (attempt.current.signature !== signature) attempt.current = { signature, id: newId() };
    const { id } = attempt.current;
    const saved = await api.call(api.rpc.api.production.jobs[":id"].$put({ param: { id }, json: request }));
    // taken: asking for the same thing again is another request
    attempt.current = { signature: "", id: "" };
    cache.setQueryData(keys.job(saved.id), saved);
    return saved;
  };
}
