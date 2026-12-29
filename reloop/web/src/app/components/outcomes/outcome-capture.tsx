/** Send a screenshot of the statistics to Claude and follow its reading. Nothing here saves a result. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { jobLimits } from "../../../comun/production/constants/jobs.ts";
import type { Job, JobSummary } from "../../../comun/production/jobs.ts";
import { FileDropZone } from "../../../ui/file-drop-zone.tsx";
import { useApi } from "../../api/api-context.tsx";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { jobQuery, jobsQuery, keys, newId } from "../../routes/production/data.ts";
import { ApiErrorNotice } from "../api-error-notice.tsx";

const REQUEST = "Leé los números de la captura";

/** The last reading asked for this video, whatever its state. */
export function useCaptureReading(vid: string) {
  const api = useApi();
  const list = useQuery({ ...jobsQuery(api), enabled: hasLocalWorkspace() });
  const latest = (list.data ?? [])
    .filter((job) => job.kind === "results" && job.resources.includes("video:" + vid))
    .reduce<JobSummary | undefined>((last, job) => (last && last.createdAt >= job.createdAt ? last : job), undefined);
  const detail = useQuery(jobQuery(api, latest?.id ?? ""));
  const failed = [list, detail].find((query) => query.isError);
  return {
    job: detail.data,
    loading: list.isLoading || detail.isLoading,
    error: failed?.error,
    retry: () => void failed?.refetch(),
  };
}

/** One request per drop. A retry keeps its id and the images that did go up. */
export function CaptureDrop({ vid }: { vid: string }) {
  const api = useApi();
  const cache = useQueryClient();
  const uploaded = useRef(new Map<File, string>());
  const [issue, setIssue] = useState("");
  const send = useMutation({
    mutationFn: async ({ id, files }: { id: string; files: File[] }) => {
      const captures = new Set<string>();
      for (const file of files) {
        const known = uploaded.current.get(file);
        const capture =
          known ??
          (await api.call(api.rpc.api.outcomes[":vid"].captures.$post({ param: { vid } }, { init: { body: file } })))
            .id;
        uploaded.current.set(file, capture);
        captures.add(capture);
      }
      const video = "video:" + vid;
      const json = {
        projectId: video,
        request: REQUEST,
        kind: "results" as const,
        resources: [video],
        captures: [...captures],
        mode: "auto" as const,
      };
      return api.call(api.rpc.api.production.jobs[":id"].$put({ param: { id }, json }));
    },
    onSuccess: async (job) => {
      cache.setQueryData<Job>(keys.job(job.id), job);
      await cache.invalidateQueries({ queryKey: keys.jobs });
    },
  });
  if (send.isPending) return <p role="status">Mandándole la captura a Claude…</p>;
  return (
    <div className="space-y-3">
      <FileDropZone
        accept="image/png,image/jpeg,image/webp,text/csv,.csv"
        multiple
        title="Subí una captura de las estadísticas o el archivo CSV"
        hint="Claude lee los números y vos los confirmás."
        onFiles={(files) => {
          if (!files.length) return;
          const tooMany = files.length > jobLimits.captures;
          setIssue(tooMany ? "Subí hasta " + jobLimits.captures + " capturas por vez." : "");
          if (!tooMany) send.mutate({ id: newId(), files });
        }}
      />
      {issue ? (
        <p role="alert" className="text-sm text-destructive">
          {issue}
        </p>
      ) : null}
      {send.isError ? (
        <ApiErrorNotice
          title="No pude mandarle la captura a Claude."
          error={send.error}
          onRetry={() => send.mutate(send.variables)}
        />
      ) : null}
    </div>
  );
}

/** The images next to the form: the person compares before saving. */
export function CapturePreview({ vid, captures }: { vid: string; captures: string[] }) {
  return (
    <div className="flex gap-3 overflow-x-auto">
      {captures.map((id, index) => {
        const url = `/api/outcomes/${vid}/captures/${id}`;
        return <CaptureLink key={id} url={url} position={index + 1} />;
      })}
    </div>
  );
}

/** One of them. An exported file has nothing to draw, so it stays as a link. */
function CaptureLink({ url, position }: { url: string; position: number }) {
  const [drawn, setDrawn] = useState(true);
  return (
    <a href={url} target="_blank" rel="noreferrer" className="shrink-0 text-sm underline">
      {drawn ? (
        <img
          src={url}
          alt={"Captura " + position}
          onError={() => setDrawn(false)}
          className="max-h-64 max-w-full rounded-md object-contain"
        />
      ) : (
        "Abrir el archivo " + position
      )}
    </a>
  );
}
