/** One cache for all production screens and their dialogs, with polling only while an assistant can advance. */
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { Workspace } from "../../../comun/production/workspace.ts";
import type { Catalog } from "../../../comun/production/catalog.ts";
import { inProgress, type Job, type JobSummary } from "../../../comun/production/jobs.ts";
import { useApi } from "../../api/api-context.tsx";
import type { ApiClient } from "../../api/api-client.ts";
import { LIBRARY_KEYS } from "../../api/queries/library.ts";
import { projectsOf } from "./project-model.ts";

export const keys = {
  workspace: ["production", "workspace"] as const,
  catalog: ["production", "catalog"] as const,
  jobs: ["production", "jobs"] as const,
  job: (id: string) => ["production", "job", id] as const,
};
const ACTIVE_POLL_MS = 5000;
export const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (value) => value.toString(16).padStart(2, "0")).join("");

export function jobQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: keys.job(id),
    enabled: !!id,
    queryFn: ({ signal }): Promise<Job> =>
      api.call(api.rpc.api.production.jobs[":id"].$get({ param: { id } }, { init: { signal } })),
    refetchInterval: (query) => (query.state.data && inProgress(query.state.data.state) ? ACTIVE_POLL_MS : false),
  });
}
export function jobsQuery(api: ApiClient) {
  return queryOptions({
    queryKey: keys.jobs,
    queryFn: async ({ signal }): Promise<JobSummary[]> =>
      (await api.call(api.rpc.api.production.jobs.$get(undefined, { init: { signal } }))).jobs,
    refetchInterval: (query) => (query.state.data?.some((job) => inProgress(job.state)) ? ACTIVE_POLL_MS : false),
  });
}
export function catalogQuery(api: ApiClient) {
  return queryOptions({
    queryKey: keys.catalog,
    queryFn: ({ signal }): Promise<Catalog> =>
      api.call(api.rpc.api.production.catalog.$get(undefined, { init: { signal } })),
  });
}
/** A sheet opened from a freshly checked link can reuse the data the action just read. */
export function useProduction({ reuseSources = false }: { reuseSources?: boolean } = {}) {
  const onMount = reuseSources ? { staleTime: 1000, retryOnMount: false } : {};
  const api = useApi();
  const cache = useQueryClient();
  const service = api.rpc.api.production;
  const workspace = useQuery({
    ...onMount,
    queryKey: keys.workspace,
    queryFn: ({ signal }): Promise<Workspace> => api.call(service.$get(undefined, { init: { signal } })),
  });
  const catalog = useQuery({ ...catalogQuery(api), ...onMount });
  const queue = useQuery({ ...jobsQuery(api), ...onMount });
  const signature = queue.data?.map((job) => job.id + "/" + job.revision + "/" + job.outputs.length).join("|");
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (signature === undefined) return;
    if (previous.current !== undefined && previous.current !== signature) {
      // A request that finishes can also leave what Claude understood and has to remember.
      // El gesto de actualización ya puede haber iniciado esas lecturas.
      void cache.invalidateQueries({ queryKey: keys.workspace });
      void cache.invalidateQueries({ queryKey: keys.catalog });
      void cache.invalidateQueries({ queryKey: LIBRARY_KEYS.videos });
    }
    previous.current = signature;
  }, [cache, signature]);
  const assets = catalog.data?.assets ?? [];
  const jobs = queue.data ?? [];
  const plans = workspace.data?.projects ?? [];
  const preferences = workspace.data?.preferences ?? [];
  const projects = projectsOf(assets, plans, jobs);
  const failed = [workspace, catalog, queue].find((query) => query.isError);
  return {
    projects,
    assets,
    jobs,
    plans,
    preferences,
    // A new request snapshots its initial attachments once. Wait for the current session's catalog on entry.
    refreshingSources: catalog.isFetching && !catalog.isFetchedAfterMount,
    loading: workspace.isPending || catalog.isPending || queue.isPending,
    error: failed?.error,
    partial: !!catalog.data?.unavailable.length,
    retry: () => {
      if (failed) void failed.refetch();
      else void catalog.refetch();
    },
  };
}
export type ProductionData = ReturnType<typeof useProduction>;
export type ScreenProps = { data: ProductionData; lite: boolean; params: URLSearchParams };
