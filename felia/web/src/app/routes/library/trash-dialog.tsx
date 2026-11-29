/**
 * The trash (28/11/2026): deleted videos stay 30 days, with «Recuperar» and «Borrar del todo» (asked first). Read
 * each time it opens.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../../ui/button.tsx";
import { Dialog } from "../../../ui/dialog.tsx";
import { useApi } from "../../api/api-context.tsx";
import { LIBRARY_KEYS, trashQuery, type TrashListing } from "../../api/queries/library.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { useLibrary } from "./library-context.tsx";

const DAY_MS = 864e5;

/** Days until a deleted video is deleted for good. */
const daysLeft = (deletedAt: string, keptDays: number): number =>
  Math.max(0, Math.ceil((Date.parse(deletedAt) + keptDays * DAY_MS - Date.now()) / DAY_MS));

/** «2 comentarios · » before the days, when it has comments. */
const commentsText = (comments: number | null | undefined): string =>
  comments ? `${comments} comentario${comments === 1 ? "" : "s"} · ` : "";

function TrashRows({ listing }: { listing: TrashListing }) {
  const queryClient = useQueryClient();
  const library = useLibrary();
  const dropFromList = (vid: string) =>
    queryClient.setQueryData<TrashListing>(LIBRARY_KEYS.trash, (current) =>
      current ? { ...current, videos: current.videos.filter((video) => video.vid !== vid) } : current,
    );
  return (
    <>
      <p className="m-0 text-sm leading-relaxed text-ink-soft">
        {listing.videos.length
          ? `Se borran del todo ${listing.days} días después de ir a la papelera.`
          : "La papelera está vacía."}
      </p>
      {listing.videos.length ? (
        <ul className="m-0 max-h-[60svh] list-none overflow-y-auto p-0">
          {listing.videos.map((video) => {
            const left = daysLeft(video.trashedAt, listing.days);
            return (
              <li key={video.vid} className="flex items-center gap-3 border-t border-line py-2.5">
                <img
                  src={`/thumb/${video.vid}`}
                  alt=""
                  className="size-12 flex-none rounded-md bg-line object-cover"
                  onError={(event) => {
                    event.currentTarget.style.visibility = "hidden";
                  }}
                />
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-sm font-medium">{video.title || "Video"}</p>
                  <p className="mt-0.5 mb-0 text-xs text-ink-soft">
                    {commentsText(video.comments)}se borra en {left} día{left === 1 ? "" : "s"}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-none"
                  onClick={async () => {
                    await library.actions.restoreVideos([video.vid]);
                    dropFromList(video.vid);
                  }}
                >
                  Recuperar
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="flex-none px-2 text-record hover:bg-record/10"
                  onClick={async () => {
                    if (await library.actions.purgeVideo(video)) dropFromList(video.vid);
                  }}
                >
                  Borrar del todo
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}

/**
 * The trash's dialog.
 *
 * @param props whether it is open and what closing does.
 * @returns the dialog.
 */
export function TrashDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const api = useApi();
  const trash = useQuery({ ...trashQuery(api), staleTime: 0, enabled: open });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={<span className="font-serif text-[30px] font-normal">Papelera</span>}
      size="wide"
      hideCloseButton
      footer={
        <Button variant="outline" onClick={onClose}>
          Cerrar
        </Button>
      }
    >
      {trash.isPending ? (
        <p className="m-0 text-sm text-ink-soft">Leyendo la papelera…</p>
      ) : trash.isError ? (
        <ApiErrorNotice
          title="No se pudo abrir la papelera."
          error={trash.error}
          onRetry={() => void trash.refetch()}
        />
      ) : (
        <TrashRows listing={trash.data} />
      )}
    </Dialog>
  );
}
