/**
 * One distraction-free reader shared by Guiones and Lite. Recording takes place on the person's camera.
 * @module recording-page
 */
import { Navigate, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { useLayoutEffect } from "react";
import { ArrowLeft, Check, ChevronRight, RefreshCw, RotateCcw } from "lucide-react";
import { SCRIPT_STATE } from "../../../comun/script-review.ts";
import { Button, IconButton } from "../../../ui/button.tsx";
import { ProgressBar } from "../../../ui/feedback.tsx";
import { Notice } from "../../../ui/notice.tsx";
import { Skeleton } from "../../../ui/skeleton.tsx";
import { ApiError } from "../../api/api-client.ts";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { DeliveryToggle, useDeliveryNotes } from "../../components/delivery-notes.tsx";
import { plainTextOf } from "../preproduction/script-text.ts";
import { ALL_SCRIPTS_HASH, scriptHash } from "../preproduction/script-view.ts";
import { WINDOW_FILL_BODY_CLASS } from "../video/player/fullscreen/dom-ports.ts";
import { address, LocalLink } from "../production/links.tsx";
import { RecordingQueue } from "./recording-queue.tsx";
import { RecordingPanels } from "./recording-panels.tsx";
import { RecordingReader } from "./recording-reader.tsx";
import { useRecording } from "./use-recording.ts";

/**
 * Mounts a single script by ID. The route keys this component so a change of script clears the old reader.
 * @param props - The script and the version of Guiones to go back to.
 * @returns The current line, direction and controls, or the next scripts after completion.
 */
export default function RecordingPage({ id, lite }: { id: string; lite: boolean }) {
  const navigate = useNavigate();
  const router = useRouter();
  const cameFromScript = useLocation({ select: ({ state }) => state.recordingFrom === id });
  useLayoutEffect(() => {
    document.body.classList.add(WINDOW_FILL_BODY_CLASS);
    return () => document.body.classList.remove(WINDOW_FILL_BODY_CLASS);
  }, []);
  const { session, send, refresh, error, saving, disabled } = useRecording(id);
  const [deliveryShown, setDeliveryShown] = useDeliveryNotes();
  const data = session.data;
  const missing = session.error instanceof ApiError && session.error.status === 404;
  const block = data?.blocks.find((item) => item.id === data.currentBlock);
  const done = data?.completedBlocks.length ?? 0;
  const last = data && block && data.blocks.every((item) => item === block || data.completedBlocks.includes(item.id));
  const failure = error ? (
    <Notice
      title="No pude confirmar el avance."
      tone="error"
      className="mt-0"
      action={
        <Button variant="outline" disabled={session.isFetching || saving} onClick={() => void refresh()}>
          <RefreshCw aria-hidden="true" /> Actualizar avance
        </Button>
      }
    >
      {reasonForPerson(error)}
    </Notice>
  ) : null;

  /** The script takes the recording's place in the history: going back from it never opens the recording again. */
  function back(): void {
    if (cameFromScript) router.history.back();
    else if (lite && missing) void navigate({ to: "/lite/guiones", replace: true });
    else if (lite) void navigate({ to: "/lite/g/$id", params: { id }, replace: true });
    else
      void navigate({
        to: "/preproduction",
        hash: missing ? ALL_SCRIPTS_HASH : scriptHash(id),
        search: {},
        replace: true,
      });
  }

  return (
    <main className="mx-auto flex h-svh max-w-[62rem] min-w-0 flex-col bg-background px-4 pt-[env(safe-area-inset-top,0px)] text-foreground select-text sm:px-8">
      <header className="flex shrink-0 items-center gap-2 py-3">
        <IconButton
          label={missing ? "Volver a Guiones" : "Volver al guion"}
          icon={<ArrowLeft />}
          onClick={back}
          disabled={saving}
        />
        <p className="min-w-0 flex-1 truncate text-base font-medium">{plainTextOf(data?.title) || "Grabación"}</p>
        {data?.blocks.some((item) => item.delivery) ? (
          <DeliveryToggle iconOnly shown={deliveryShown} onChange={setDeliveryShown} />
        ) : null}
        {!error ? (
          <IconButton
            label="Actualizar avance"
            icon={<RefreshCw />}
            onClick={() => void refresh()}
            disabled={session.isFetching || saving}
          />
        ) : null}
      </header>
      {(!data || missing) && session.error ? (
        <ApiErrorNotice
          title="No pude abrir la grabación."
          error={session.error}
          {...(missing ? {} : { onRetry: () => void refresh() })}
        />
      ) : !data || (!session.isFetchedAfterMount && session.isFetching) ? (
        <div className="grid gap-3" aria-label="Abriendo la grabación" aria-busy="true">
          <Skeleton className="h-2 w-full" />
          <Skeleton className="mt-16 h-10 w-1/2" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : data.state === SCRIPT_STATE.review ? (
        lite ? (
          <Navigate to="/lite/g/$id" params={{ id }} search={{}} replace />
        ) : (
          <Navigate to="/preproduction" hash={scriptHash(id)} search={{}} replace />
        )
      ) : (
        <>
          <div className="flex shrink-0 items-center gap-3">
            <ProgressBar value={(100 * done) / data.blocks.length} label="Bloques grabados" className="flex-1" />
            <span className="text-sm text-muted-foreground tabular-nums">
              {done} de {data.blocks.length} grabados
            </span>
          </div>
          <RecordingPanels session={data} lite={lite} back={back} send={send} disabled={disabled} failure={failure} />
          <div
            key={block?.id ?? "finished"}
            className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
          >
            {block ? (
              <RecordingReader session={data} block={block} deliveryShown={deliveryShown} />
            ) : (
              <section className="my-auto grid gap-6 py-6">
                <h1 className="display-title text-4xl sm:text-6xl">Guion grabado</h1>
                <Button asChild size="lg" variant="outline" className="justify-self-start">
                  <LocalLink href={address("create", lite, { resource: "script:" + id, kind: "edit" })}>
                    <ChevronRight /> Preparar edición
                  </LocalLink>
                </Button>
                <RecordingQueue id={id} lite={lite} />
              </section>
            )}
          </div>
          <footer className="shrink-0 border-t pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pt-5 sm:pb-8">
            {failure}
            {block ? (
              <>
                <div className="flex items-center gap-2 sm:gap-4">
                  <Button
                    variant="outline"
                    size="lg"
                    disabled={disabled}
                    onClick={() => send({ action: "repeat", blockId: block.id })}
                  >
                    <RotateCcw aria-hidden="true" />
                    Repetir
                  </Button>
                  <Button
                    className="min-w-0 flex-1"
                    size="lg"
                    disabled={disabled}
                    onClick={() => send({ action: "complete", blockId: block.id })}
                  >
                    {last ? <Check aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
                    {last ? "Terminar guion" : "Siguiente"}
                  </Button>
                </div>
                <p role="status" className="mt-2 text-center text-xs text-muted-foreground">
                  {saving ? "Guardando avance…" : "Grabá con tu cámara y marcá cada bloque acá."}
                </p>
              </>
            ) : null}
          </footer>
        </>
      )}
    </main>
  );
}
