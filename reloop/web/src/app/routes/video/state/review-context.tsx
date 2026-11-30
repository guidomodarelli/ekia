/**
 * The video page's state inside React: {@link ReviewProvider} creates it once per video (with the page's
 * `useMutation`), and the pieces read it with {@link useReview} (the actions, stable), {@link useReviewValue} (one field
 * of the page's state), {@link usePlayback} (one field of the playback) and {@link useVideoMeta} (the meta, with what
 * comes out of it).
 */
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createContext, useContext, useState, type ReactNode } from "react";
import { useApi } from "../../../api/api-context.tsx";
import { videoApi, videoMetaKey, videoMetaQuery } from "../../../api/queries/video.ts";
import { framesPerSecond, shareSettings, type ShareSettings, type VideoMeta } from "../model/video-meta.ts";
import type { PlaybackState } from "./playback.ts";
import { createReview, type Review, type ReviewState } from "./review.ts";
import { useStoreValue } from "./use-store-value.ts";

const ReviewContext = createContext<Review | null>(null);

/**
 * Creates the state of one video for the page under it. Mount it again (`key={vid}`) for another video.
 *
 * @param props the video id (its meta is already in the cache) and the page.
 * @returns the provider.
 */
export function ReviewProvider({ vid, children }: { vid: string; children: ReactNode }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationKey: ["video", vid, "change"],
    mutationFn: (call: () => Promise<VideoMeta>) => call(),
    onSuccess: (saved: VideoMeta) => queryClient.setQueryData(videoMetaKey(vid), saved),
  });
  const [review] = useState(() =>
    createReview({ vid, calls: videoApi(api, vid), queryClient, runChange: change.mutateAsync }),
  );
  return <ReviewContext value={review}>{children}</ReviewContext>;
}

/**
 * The state of the video on the page: its actions and the stores (stable: it does not re-render the component).
 *
 * @returns the state {@link ReviewProvider} created.
 * @throws when used outside the provider.
 */
export function useReview(): Review {
  const review = useContext(ReviewContext);
  if (!review) throw new Error("useReview: falta <ReviewProvider> (lo pone la ruta /v/$id)");
  return review;
}

/**
 * One field of the page's state (the draft, the tool, the name…), re-rendering when it changes.
 *
 * @param select picks the field.
 * @returns its value.
 */
export function useReviewValue<Value>(select: (state: ReviewState) => Value): Value {
  return useStoreValue(useReview().store, select);
}

/**
 * One field of the playback (the time, the pause, the speed…), re-rendering when it changes.
 *
 * @param select picks the field.
 * @returns its value.
 */
export function usePlayback<Value>(select: (state: PlaybackState) => Value): Value {
  return useStoreValue(useReview().playback.store, select);
}

/** The meta and what the page reads from it. */
export interface VideoMetaView {
  meta: VideoMeta;
  fps: number;
  settings: ShareSettings;
  /** The owner always; the others while the comments are open. */
  canComment: boolean;
}

/**
 * The video's meta (re-rendering when Reloop answers a change), its frames per second, what the owner lets the others
 * do and whether this person can comment.
 *
 * @returns the meta and what comes out of it.
 */
export function useVideoMeta(): VideoMetaView {
  const review = useReview();
  const { data: meta } = useSuspenseQuery(videoMetaQuery(useApi(), review.vid));
  const settings = shareSettings(meta);
  return { meta, fps: framesPerSecond(meta), settings, canComment: review.isOwner || settings.com };
}

/**
 * The video's duration: the one the video knows or, until then, the saved one.
 *
 * @returns the seconds (0 when nothing knows it yet).
 */
export function useDuration(): number {
  const realDuration = usePlayback((state) => state.realDuration);
  const { meta } = useVideoMeta();
  return realDuration || meta.duration || 0;
}
