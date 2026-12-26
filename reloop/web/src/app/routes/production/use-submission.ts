/** Preserve confirmed uploads and the submission key across failed attempts. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { newIdeaId } from "../../../comun/idea-id.ts";
import type { JobRequest } from "../../../comun/production/jobs.ts";
import { useApi } from "../../api/api-context.tsx";
import { ideaKeys } from "../../api/queries/ideas.ts";
import { refreshUploadedVideos } from "../../api/queries/library.ts";
import { uploadJobOfFile } from "../../lib/raw-videos.ts";
import { uploadRecording, type UploadJob } from "../../lib/video-upload.ts";
import { useLeaveGuard } from "../../lib/use-leave-guard.ts";
import { keys } from "./data.ts";
import { address } from "./links.tsx";
import { useSendJob } from "./use-send-job.ts";

type Submission = { type: "idea"; request: string } | { type: "job"; request: JobRequest; files: File[] };

export function useSubmission(lite: boolean, clearDraft: () => void, hasUnsaved: boolean) {
  const submitted = useRef(false);
  const api = useApi();
  const cache = useQueryClient();
  const navigate = useNavigate();
  const uploads = useRef(new Map<File, UploadJob>());
  const capture = useRef({ raw: "", id: "" });
  const sendJob = useSendJob();
  const [progress, setProgress] = useState<{ value: number; message: string } | null>(null);
  const mutation = useMutation({
    mutationFn: async (submission: Submission) => {
      if (submission.type === "idea") {
        const raw = submission.request;
        if (raw !== capture.current.raw) capture.current = { raw, id: newIdeaId() };
        const saved = await api.call(api.rpc.api.ideas.$post({ json: { raw, captureId: capture.current.id } }));
        void cache.invalidateQueries({ queryKey: ideaKeys.list });
        return { project: "idea:" + saved.id };
      }
      const { files, request } = submission;
      const resources = new Set(request.resources);
      const pending = files.filter((file) => !uploads.current.get(file)?.videoDone);
      async function uploadFiles() {
        for (const [index, file] of files.entries()) {
          setProgress({ value: 0, message: "Preparando " + file.name });
          const upload = uploads.current.get(file) ?? (await uploadJobOfFile(file, null));
          uploads.current.set(file, upload);
          const id = await uploadRecording(api, upload, {
            local: true,
            onProgress: (value, message) =>
              setProgress({ value, message: index + 1 + " de " + files.length + " · " + message }),
          });
          resources.add("video:" + id);
        }
      }
      // Partial uploads are already in the library, even if a subsequent file or the job itself fails.
      await uploadFiles().finally(() => {
        if (pending.some((file) => uploads.current.get(file)?.videoDone)) refreshUploadedVideos(cache);
      });
      setProgress(null);
      const saved = await sendJob({ ...request, resources: [...resources] });
      return { project: saved.projectId, job: saved.id };
    },
    onSuccess: async () => {
      uploads.current.clear();
      await Promise.all([
        cache.invalidateQueries({ queryKey: keys.jobs }),
        cache.invalidateQueries({ queryKey: keys.catalog }),
      ]);
      submitted.current = true;
      clearDraft();
    },
    onError: () => {
      setProgress(null);
      void cache.invalidateQueries({ queryKey: keys.catalog });
    },
  });
  useLeaveGuard({
    settled: () => Promise.resolve(),
    hasUnsavedWork: () => !submitted.current && hasUnsaved && !progress,
    isUploading: () => mutation.isPending && !!progress,
  });
  // Only the mounted observer may change pages. Cache invalidation still runs after leaving.
  function send(submission: Submission) {
    mutation.mutate(submission, {
      onSuccess: (result) => {
        void navigate({ href: address("projects", lite, { project: result.project, job: result.job }) });
      },
    });
  }
  return { pending: mutation.isPending, error: mutation.error, send, reset: mutation.reset, progress };
}
