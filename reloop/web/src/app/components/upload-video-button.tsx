/**
 * «Subir video»: picks a video file, puts it in the library and opens it, ready to comment. What went up is kept, so
 * «Reintentar» continues the same video. (To ask Claude for something with a video, there is Crear.)
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { RotateCw, Upload } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { Button, IconButton } from "../../ui/button.tsx";
import { notify } from "../../ui/toaster.tsx";
import { useApi } from "../api/api-context.tsx";
import { LIBRARY_KEYS } from "../api/queries/library.ts";
import { RAW_VIDEO_ACCEPT, isVideoFile, uploadJobOfFile } from "../lib/raw-videos.ts";
import { liteKeys } from "../routes/lite/lite-queries.ts";
import { useLeaveGuard } from "../lib/use-leave-guard.ts";
import { uploadRecording, type UploadJob } from "../lib/video-upload.ts";
import { reasonForPerson } from "./api-error-notice.tsx";

const UPLOAD_KEY = ["library", "upload"] as const;

/** A video on its way: its file and, once prepared, what already went up. */
interface Upload {
  file: File;
  job?: UploadJob;
}

/**
 * The button and its hidden file picker.
 *
 * @param props the folder it goes to, whether it opens in Lite and what its place needs (its margin).
 * @returns the button.
 */
export function UploadVideoButton({
  folderId = null,
  lite = false,
  className,
}: {
  folderId?: string | null;
  lite?: boolean;
  className?: string;
}) {
  const api = useApi();
  const cache = useQueryClient();
  const navigate = useNavigate();
  const pickerRef = useRef<HTMLInputElement>(null);
  const [percent, setPercent] = useState(0);
  const upload = useMutation({
    mutationKey: UPLOAD_KEY,
    mutationFn: async (sent: Upload) => {
      setPercent(0);
      const job = sent.job ?? (await uploadJobOfFile(sent.file, folderId));
      sent.job = job; // kept with what goes up, for the next try
      return uploadRecording(api, job, { local: true, onProgress: setPercent });
    },
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: LIBRARY_KEYS.videos });
      void cache.invalidateQueries({ queryKey: liteKeys.videos });
    },
    onError: (uploadError, { file }) => {
      console.error(`UploadVideoButton no pudo subir "${file.name}" (carpeta ${folderId ?? "ninguna"})`, uploadError);
      notify.error(`No se pudo subir «${file.name}»: ${reasonForPerson(uploadError)}`);
    },
  });
  useLeaveGuard({
    settled: () => Promise.resolve(),
    hasUnsavedWork: () => false,
    // asked of the cache: the video opens before this renders again
    isUploading: () => cache.isMutating({ mutationKey: UPLOAD_KEY }) > 0,
  });
  // only the page that is still open changes: leaving while it goes up does not bring the person back
  const start = (sent: Upload): void =>
    upload.mutate(sent, {
      onSuccess: (id) => void navigate({ to: lite ? "/lite/v/$id" : "/v/$id", params: { id } }),
    });
  const pick = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    if (isVideoFile(file) && file.size) start({ file });
    else notify.error(file.size ? `«${file.name}» no es un video.` : `«${file.name}» está vacío.`);
    event.currentTarget.value = ""; // the same file can be picked again
  };
  const failed = upload.isError ? upload.variables : undefined;
  return (
    <>
      <input
        ref={pickerRef}
        type="file"
        accept={RAW_VIDEO_ACCEPT}
        aria-label="Elegir el video para subir"
        tabIndex={-1}
        className="hidden"
        onChange={pick}
      />
      {failed ? (
        <IconButton
          label="Reintentar"
          variant="outline"
          className={className}
          icon={<RotateCw />}
          onClick={() => start(failed)}
        />
      ) : null}
      <Button
        variant="outline"
        className={className}
        disabled={upload.isPending}
        onClick={() => pickerRef.current?.click()}
      >
        <Upload />
        {upload.isPending ? (
          `Subiendo ${percent}%`
        ) : (
          // on a phone the icon alone leaves room for the search and the title
          <span className="max-sm:sr-only">{failed ? "Elegir otro video" : "Subir video"}</span>
        )}
      </Button>
    </>
  );
}
