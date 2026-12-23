/**
 * The Studio in Reloop's API (`/api/studio/*`, `studioRoute` in `_worker.js`): the pieces, one piece, and every change the
 * page makes to a piece. Each change answers the whole piece, which goes straight into its query. While the tab is
 * visible both queries ask again every 5 seconds, like the old page: Claude's new pieces and versions show by
 * themselves.
 */
import { queryOptions } from "@tanstack/react-query";
import type { PieceStatus, StudioPiece, StudioPieceRow } from "../../routes/studio/studio-model.ts";
import type { DrawShape } from "../../routes/video/model/video-meta.ts";
import type { ApiClient } from "../api-client.ts";

/** How often the Studio asks Reloop again while the tab is visible. */
export const STUDIO_POLL_MS = 5000;

/** The Studio's query keys. */
export const STUDIO_KEYS = {
  pieces: ["studio", "pieces"] as const,
  piece: (id: string) => ["studio", "piece", id] as const,
};

/**
 * Every piece (`GET /api/studio/pieces`), in Reloop's order (by date and time).
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function studioPiecesQuery(api: ApiClient) {
  return queryOptions({
    queryKey: STUDIO_KEYS.pieces,
    queryFn: async (): Promise<StudioPieceRow[]> =>
      (await api.call(api.rpc.api.studio.pieces.$get({ query: {} }))).piezas,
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
    queryFn: async (): Promise<StudioPiece> =>
      (await api.call(api.rpc.api.studio.piece[":eid"].$get({ param: { eid: id } }))).pieza,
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
  setStatus: async (api: ApiClient, id: string, estado: PieceStatus): Promise<{ pieza: StudioPiece }> =>
    api.call(api.rpc.api.studio.piece[":eid"].$patch({ param: { eid: id }, json: { estado } })),
  /** The redo was canceled: the piece is back in review and nobody is on it. */
  stopRedo: async (api: ApiClient, id: string): Promise<{ pieza: StudioPiece }> =>
    api.call(
      api.rpc.api.studio.piece[":eid"].$patch({ param: { eid: id }, json: { estado: "revisar", trabajando: null } }),
    ),
  /** «Guardar comentario». */
  comment: async (api: ApiClient, id: string, draft: StudioCommentDraft): Promise<{ pieza: StudioPiece }> =>
    api.call(api.rpc.api.studio.piece[":eid"].comment.$post({ param: { eid: id }, json: draft })),
  /** «Borrar» on a comment. */
  deleteComment: async (api: ApiClient, id: string, commentId: string): Promise<{ pieza: StudioPiece }> =>
    api.call(api.rpc.api.studio.piece[":eid"].comment.$delete({ param: { eid: id }, query: { cid: commentId } })),
  /** «Volver a la versión N»: a new version with that one's slides. */
  goBackTo: async (api: ApiClient, id: string, version: number): Promise<{ pieza: StudioPiece }> =>
    api.call(api.rpc.api.studio.piece[":eid"].revert.$post({ param: { eid: id }, json: { version } })),
};

/**
 * Uploads a capture of another creator to Reloop, hidden (it does not show in the library); Claude downloads it with
 * `studio.py download`.
 *
 * @param api the app's client.
 * @param file the image (JPG, PNG or WebP).
 * @returns the capture's id in Reloop.
 */
export async function uploadCapture(api: ApiClient, file: File): Promise<string> {
  const id = [...crypto.getRandomValues(new Uint8Array(5))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const { uploadId } = await api.call(
    api.rpc.api.upload.open.$post({ query: { vid: id, type: file.type, hidden: "1" } }),
  );
  const part = await api.call(
    api.rpc.api.upload.part.$put({ query: { vid: id, uploadId, n: "1" } }, { init: { body: file } }),
  );
  await api.call(
    api.rpc.api.upload.finish.$post({
      json: { vid: id, uploadId, parts: [{ partNumber: part.partNumber || 1, etag: part.etag }], kind: "v" },
    }),
  );
  return id;
}
