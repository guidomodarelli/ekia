/**
 * `/v/$id`: the page of one video (it replaces `review.html`). The server serves the app here only for a video that
 * exists, with the video's title and link preview in the `<head>` (`videoHead` in `_worker.js`). The page loads the
 * meta, creates the state of that video and mounts again when the address goes to another video.
 */
import { useQuery } from "@tanstack/solid-query";
import { Link, createRoute } from "@tanstack/solid-router";
import { Match, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { videoMetaQuery } from "../../api/queries/video.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { rootRoute } from "../root.tsx";
import type { VideoMeta } from "./model/video-meta.ts";
import { ReviewContext, createReview } from "./state/review-context.ts";
import { VideoPage } from "./video-page.tsx";
import styles from "./video-page.module.css";

/**
 * Loads the video's meta and, once it is there, mounts its page.
 *
 * @param props the video id of the address.
 * @returns the page, what is loading, or the error.
 */
function VideoLoader(props: { vid: string }): JSX.Element {
  const api = useApi();
  const meta = useQuery(() => videoMetaQuery(api, props.vid));
  return (
    <Switch>
      <Match when={meta.isPending}>
        <p class={styles.loading}>Cargando el video…</p>
      </Match>
      <Match when={meta.isError}>
        <main class={styles.failure}>
          <ApiErrorNotice title="No se pudo cargar el video." error={meta.error} onRetry={() => meta.refetch()} />
          <Link to="/" class="btn-line">
            Ir a la biblioteca
          </Link>
        </main>
      </Match>
      <Match when={meta.isSuccess}>
        <Show when={props.vid} keyed>
          {(vid) => (
            <ReviewContext value={createReview(vid, () => meta.data as VideoMeta, api)}>
              <VideoPage />
            </ReviewContext>
          )}
        </Show>
      </Match>
    </Switch>
  );
}

function VideoRoutePage(): JSX.Element {
  const params = videoRoute.useParams();
  return (
    <Show when={params().id} keyed>
      {(vid) => <VideoLoader vid={vid} />}
    </Show>
  );
}

export const videoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/v/$id",
  component: VideoRoutePage,
});
