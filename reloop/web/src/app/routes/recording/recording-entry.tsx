/** Keep the reader, media preview and audio meter off the ordinary script and library paths. */
import { lazy, Suspense } from "react";

const Reader = lazy(() => import("./recording-page.tsx"));

export function RecordingPage({ id, lite }: { id: string; lite: boolean }) {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6">
          Abriendo la grabación…
        </p>
      }
    >
      <Reader key={id} id={id} lite={lite} />
    </Suspense>
  );
}
