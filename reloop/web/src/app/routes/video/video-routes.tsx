/**
 * `/v/$id`: the page of one video. Existing videos include a title and link preview
 * in the `<head>` (`videoHead` in `server/routes/pages.ts`). The page loads the
 * meta, creates the state of that video and mounts again when the address goes to another video.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, createRoute } from "@tanstack/react-router";
import { useApi } from "../../api/api-context.tsx";
import { ApiError } from "../../api/api-client.ts";
import { VideoUnavailable } from "../../components/video-unavailable.tsx";
import { videoMetaQuery } from "../../api/queries/video.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { Button } from "../../../ui/button.tsx";
import { rootRoute } from "../root.tsx";
import { ReviewProvider } from "./state/review-context.tsx";
import { VideoPage } from "./video-page.tsx";

/**
 * Loads the video's meta and, once it is there, mounts its page.
 *
 * @param props the video id of the address.
 * @returns the page, what is loading, or the error.
 */
function VideoLoader({ vid }: { vid: string }) {
  const meta = useQuery(videoMetaQuery(useApi(), vid));
  if (meta.isPending) return <p className="m-0 px-4 py-8 text-[15px] text-muted-foreground">Cargando el video…</p>;
  if (meta.error instanceof ApiError && meta.error.status === 404)
    return <VideoUnavailable retry={() => void meta.refetch()} />;
  if (meta.isError)
    return (
      <main className="mx-auto flex max-w-[640px] flex-col items-start gap-3 px-4 py-10">
        <ApiErrorNotice title="No se pudo cargar el video." error={meta.error} onRetry={() => void meta.refetch()} />
        <Button variant="outline" asChild>
          <Link to="/biblioteca">Ir a la biblioteca</Link>
        </Button>
      </main>
    );
  return (
    <ReviewProvider vid={vid}>
      <VideoPage />
    </ReviewProvider>
  );
}

function VideoRoutePage() {
  const { id } = videoRoute.useParams();
  // another video is another page: its state starts over
  return <VideoLoader key={id} vid={id} />;
}

export const videoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/v/$id",
  component: VideoRoutePage,
});
