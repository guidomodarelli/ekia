/**
 * The Studio in Felia's API (`/api/studio/*`, `studioRoute` in `_worker.js`): the pieces, one piece, and every change the
 * page makes to a piece. Each change answers the whole piece, which goes straight into its query. While the tab is
 * visible both queries ask again every 5 seconds, like the old page: Claude's new pieces and versions show by
 * themselves.
 */
import { queryOptions } from "@tanstack/react-query";
import type { PieceStatus, StudioPiece, StudioPieceRow } from "../../routes/studio/studio-model.ts";
import type { DrawShape } from "../../routes/video/model/video-meta.ts";
import type { ApiClient } from "../api-client.ts";

/** How often the Studio asks Felia again while the tab is visible. */
export const STUDIO_POLL_MS = 5000;

/** The Studio's query keys. */
export const STUDIO_KEYS = {
  pieces: ["studio", "pieces"] as const,
  piece: (id: string) => ["studio", "piece", id] as const,
};

/**
 * Every piece (`GET /api/studio/pieces`), in Felia's order (by date and time).
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function studioPiecesQuery(api: ApiClient) {
  return queryOptions({
    queryKey: STUDIO_KEYS.pieces,
    queryFn: async () => (await api.get<{ piezas: StudioPieceRow[] }>("/api/studio/pieces")).piezas,
    refetchInterval: STUDIO_POLL_MS,
  });
}

/**
 * One piece (`GET /api/studio/piece/<id>`).
 *
 * @param api the app's client.
 * @param id the piece.
 * @returns the query options.
 */
export function studioPieceQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: STUDIO_KEYS.piece(id),
    queryFn: async () => (await api.get<{ pieza: StudioPiece }>(`/api/studio/piece/${id}`)).pieza,
    refetchInterval: STUDIO_POLL_MS,
  });
}

/** A new comment on a slide (`POST /api/studio/piece/<id>/comment`). */
export interface StudioCommentDraft {
  placa: number;
  text: string;
  draw: DrawShape[];
  name: string;
}

/** The changes to a piece the page makes; each answers the whole piece. */
export const studioChanges = {
  /** «Hacer de nuevo», «Aprobar», «Volver a Revisar». */
  setStatus: (api: ApiClient, id: string, estado: PieceStatus) =>
    api.send<{ pieza: StudioPiece }>("PATCH", `/api/studio/piece/${id}`, { estado }),
  /** «Guardar comentario». */
  comment: (api: ApiClient, id: string, draft: StudioCommentDraft) =>
    api.send<{ pieza: StudioPiece }>("POST", `/api/studio/piece/${id}/comment`, draft),
  /** «Borrar» on a comment. */
  deleteComment: (api: ApiClient, id: string, commentId: string) =>
    api.send<{ pieza: StudioPiece }>("DELETE", `/api/studio/piece/${id}/comment?cid=${encodeURIComponent(commentId)}`),
  /** «Volver a la versión N»: a new version with that one's slides. */
  goBackTo: (api: ApiClient, id: string, version: number) =>
    api.send<{ pieza: StudioPiece }>("POST", `/api/studio/piece/${id}/revert`, { version }),
};

/**
 * Uploads a capture of another creator to Felia, hidden (it does not show in the library); Claude downloads it with
 * `studio.py download`.
 *
 * @param api the app's client.
 * @param file the image (JPG, PNG or WebP).
 * @returns the capture's id in Felia.
 */
export async function uploadCapture(api: ApiClient, file: File): Promise<string> {
  const id = [...crypto.getRandomValues(new Uint8Array(5))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const { uploadId } = await api.send<{ uploadId: string }>(
    "POST",
    `/api/upload/open?vid=${id}&type=${encodeURIComponent(file.type)}&hidden=1`,
    {},
  );
  const part = await api.send<{ partNumber?: number; etag: string }>(
    "PUT",
    `/api/upload/part?vid=${id}&uploadId=${encodeURIComponent(uploadId)}&n=1`,
    file,
  );
  await api.send("POST", "/api/upload/finish", {
    vid: id,
    uploadId,
    parts: [{ partNumber: part.partNumber || 1, etag: part.etag }],
    kind: "v",
  });
  return id;
}
