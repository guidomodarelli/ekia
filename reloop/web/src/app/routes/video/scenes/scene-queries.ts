/**
 * The scenes of the open video (`/api/scenes/<vid>`): reading them, changing one and undoing the last change. The answer
 * of each change is the whole board, so what is outdated is always what the server says.
 */
import { useRef } from "react";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { newContentId } from "../../../../comun/content-id.ts";
import type { BoardView, SceneView, SceneImpact } from "../../../../comun/scenes.ts";
import type { SceneEdit, ValueEdit } from "../../../../server/storage/scenes.ts";
import { notify } from "../../../../ui/toaster.tsx";
import { ApiError, type ApiClient } from "../../../api/api-client.ts";
import { useApi } from "../../../api/api-context.tsx";
import { reasonForPerson } from "../../../components/api-error-notice.tsx";
import { historyKeys, type HistoryTarget } from "../../../history/history-queries.ts";
import { useReview, useVideoMeta } from "../state/review-context.tsx";

export const scenesKey = (vid: string) => ["video", vid, "scenes"] as const;
export const scenesTarget = (vid: string): HistoryTarget => ({ kind: "scenes", id: vid });
export const previewAddress = (vid: string, key: string) => `/api/scenes/${vid}/previews/${key}`;

const scenesQuery = (api: ApiClient, vid: string, enabled: boolean) =>
  queryOptions({
    queryKey: scenesKey(vid),
    enabled,
    queryFn: (): Promise<BoardView> => api.call(api.rpc.api.scenes[":vid"].$get({ param: { vid } })),
  });

/** The scenes of the open video. Without them, or for a guest, nothing is asked. */
export function useSceneBoard() {
  const review = useReview();
  const { meta } = useVideoMeta();
  return useQuery(scenesQuery(useApi(), review.vid, review.isOwner && !!meta.hasScenes));
}

/** The scene that is on when the video is at that second. */
export const sceneAt = (board: BoardView | undefined, seconds: number): SceneView | undefined =>
  board?.views.find(({ heard }) => heard && heard.from <= seconds && seconds < heard.to);

/** The scenes that start between two seconds, the ones of a sentence and of the next. */
export const scenesBetween = (board: BoardView | undefined, from: number, to: number): SceneView[] =>
  board?.views.filter(({ heard }) => heard && from <= heard.from && heard.from < to) ?? [];

type SceneChange = Omit<SceneEdit, "version"> | Omit<ValueEdit, "version"> | "undo";

const noticeKey = (change: SceneChange) =>
  change === "undo"
    ? change
    : "link" in change
      ? JSON.stringify([change.link, change.text === undefined ? "trial" : "text"])
      : JSON.stringify(["case", change.case, change.field]);

/** Changes the scenes over the ones on screen. One at a time: each one starts from the answer of the one before. */
export function useSceneChange(board: BoardView) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { id: vid, version, undo } = board;
  const notices = useRef(new Map<string, string | number>());
  const dismiss = (change: SceneChange) => {
    const key = noticeKey(change);
    const id = notices.current.get(key);
    if (id !== undefined) notify.dismiss(id);
    notices.current.delete(key);
  };
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: scenesKey(vid) });
    await queryClient.invalidateQueries({ queryKey: historyKeys.of(scenesTarget(vid)) });
  };
  return useMutation({
    mutationKey: ["scenes", vid, "change"],
    mutationFn: async (change: SceneChange): Promise<void> => {
      if (change !== "undo") {
        const json = { ...change, version };
        queryClient.setQueryData(
          scenesKey(vid),
          await api.call(api.rpc.api.scenes[":vid"].$patch({ param: { vid }, json })),
        );
      } else if (undo !== null)
        await api.call(
          api.rpc.api.history[":kind"][":id"].apply.$post({
            param: { kind: "scenes", id: vid },
            json: { request: newContentId(), expected: version, source: { revision: undo } },
          }),
        );
    },
    onSuccess: (_, change) => {
      dismiss(change);
      return refresh();
    },
    onError: async (changeError, change) => {
      console.error(`scenes:change ${change === "undo" ? "deshacer" : "PATCH"} de ${vid} falló`, changeError);
      dismiss(change);
      const id = notify.error(
        `${change === "undo" ? "No se pudo deshacer el cambio." : "No se guardó el cambio."} ${reasonForPerson(changeError)}`,
      );
      notices.current.set(noticeKey(change), id);
      // someone else changed them meanwhile: the person decides over what there is now
      if (changeError instanceof ApiError && changeError.status === 409) await refresh();
    },
  });
}

/** Try a representation against the stored pictures without editing the board or its history. */
export function useSceneImpact(vid: string, edit: SceneEdit) {
  const api = useApi();
  return useQuery({
    queryKey: [...scenesKey(vid), "impact", edit],
    retry: false,
    gcTime: 0,
    staleTime: 0,
    queryFn: (): Promise<SceneImpact[]> =>
      api.call(api.rpc.api.scenes[":vid"].impact.$post({ param: { vid }, json: edit })),
  });
}
