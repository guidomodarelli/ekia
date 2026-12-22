/** Preserve confirmed uploads and the submission key across failed attempts. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { newIdeaId } from "../../../comun/idea-id.ts";
import type { JobRequest } from "../../../comun/production/jobs.ts";
import { useApi } from "../../api/api-context.tsx";
import { ideaKeys } from "../../api/queries/ideas.ts";
import { LIBRARY_KEYS } from "../../api/queries/library.ts";
import { probeVideo, videoTypeOf } from "../../lib/raw-videos.ts";
import { createUploadJob, titleOfFile, uploadRecording, type UploadJob } from "../../lib/video-upload.ts";
import { useLeaveGuard } from "../../lib/use-leave-guard.ts";
import { keys, newId } from "./data.ts";
import { address } from "./links.tsx";

type Submission = { type: "idea"; request: string } | { type: "job"; request: JobRequest; files: File[] };
async function prepare(file: File) {
  return createUploadJob({
    title: titleOfFile(file.name),
    folder: null,
    video: file.type ? file : new Blob([file], { type: videoTypeOf(file) }),
    audio: null,
    withCamera: false,
    ...(await probeVideo(file)),
  });
}

export function useSubmission(lite: boolean, clearDraft: () => void, hasUnsaved: boolean) {
  const submitted = useRef(false);
  const api = useApi();
  const cache = useQueryClient();
  const navigate = useNavigate();
  const uploads = useRef(new Map<File, UploadJob>());
  const capture = useRef({ raw: "", id: "" });
  const attempt = useRef({ signature: "", id: "" });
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
      for (const [index, file] of files.entries()) {
        setProgress({ value: 0, message: "Preparando " + file.name });
        const upload = uploads.current.get(file) ?? (await prepare(file));
        uploads.current.set(file, upload);
        const id = await uploadRecording(api, upload, {
          local: true,
          onProgress: (value, message) =>
            setProgress({ value, message: index + 1 + " de " + files.length + " · " + message }),
        });
        resources.add("video:" + id);
      }
      if (files.length) void cache.invalidateQueries({ queryKey: LIBRARY_KEYS.videos });
      const payload = { ...request, resources: [...resources] };
      const signature = JSON.stringify(payload);
      if (attempt.current.signature !== signature) attempt.current = { signature, id: newId() };
      const id = attempt.current.id;
      setProgress(null);
      const saved = await api.call(api.rpc.api.production.jobs[":id"].$put({ param: { id }, json: payload }));
      cache.setQueryData(keys.job(saved.id), saved);
      return { project: saved.projectId, job: saved.id };
    },
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: keys.jobs }),
        cache.invalidateQueries({ queryKey: keys.catalog }),
      ]);
      submitted.current = true;
      clearDraft();
      uploads.current.clear();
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
