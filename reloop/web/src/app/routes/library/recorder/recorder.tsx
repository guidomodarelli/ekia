/**
 * «Nuevo video» on the page: step 1 asks what to record and where to save it; step 2 shows how it will look (the
 * bubble's corner and size); then a countdown, the layer while recording with its bar (the same bar goes in Chrome's
 * floating window, which does not show in the video when you record a window or a tab) and, when finished, the upload
 * with its progress. What records lives in `recorder-controller.ts`; this file only draws its state.
 */
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { cn } from "cn";
import { MAX_VIDEO_TITLE_LENGTH, VIDEO_TITLE_FIELD, tooLong } from "../../../../comun/length-limits.ts";
import { Badge } from "../../../../ui/badge.tsx";
import { Button } from "../../../../ui/button.tsx";
import { useConfirm } from "../../../../ui/confirm-dialog.tsx";
import { Dialog } from "../../../../ui/dialog.tsx";
import { ProgressBar } from "../../../../ui/feedback.tsx";
import { SelectField, Switch, TextInput } from "../../../../ui/fields.tsx";
import { SegmentedControl } from "../../../../ui/tabs.tsx";
import { notify } from "../../../../ui/toaster.tsx";
import { useApi } from "../../../api/api-context.tsx";
import type { Folder } from "../../../api/queries/library.ts";
import type { CameraCorner, CameraSize } from "./compositor.ts";
import { BAR_CSS } from "./recording-bar.ts";
import {
  CORNERS,
  canRecordScreen,
  createRecorderController,
  type RecordMode,
  type RecorderController,
  type RecorderState,
  type SessionView,
  type Surface,
} from "./recorder-controller.ts";

const SURFACE_NAMES: Record<Surface, string> = { monitor: "Pantalla completa", window: "Ventana", browser: "Pestaña" };
const MODE_OPTIONS: readonly { value: RecordMode; label: string }[] = [
  { value: "both", label: "Pantalla y cámara" },
  { value: "screen", label: "Solo pantalla" },
  { value: "cam", label: "Solo cámara" },
];
const SIZE_OPTIONS: readonly { value: CameraSize; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "small", label: "Pequeña" },
  { value: "hidden", label: "Oculta" },
];
/** Where each corner's hit area sits over the preview. */
const CORNER_PLACE: Record<CameraCorner, string> = {
  tl: "top-0 left-0",
  tr: "top-0 right-0",
  bl: "bottom-0 left-0",
  br: "bottom-0 right-0",
};
/** The share of the window's height the preview can take, so the dialog's buttons stay on screen. */
const PREVIEW_HEIGHT_SHARE = 0.52;
/** The small line over a dialog's title («Nuevo video», «Paso 2 de 2»): seen, not part of the dialog's name. */
function Kicker({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className="mb-1 block text-[12.5px] font-medium text-muted-foreground">
      {children}
    </span>
  );
}

/** A dialog's title in Reloop's display font. */
function DialogHeading({ kicker, title }: { kicker: string; title: string }) {
  return (
    <>
      <Kicker>{kicker}</Kicker>
      <span className="display-title text-[30px] leading-[1.1]">{title}</span>
    </>
  );
}

function SetupDialog({
  recorder,
  state,
  folders,
}: {
  recorder: RecorderController;
  state: RecorderState;
  folders: readonly Folder[];
}) {
  const [title, setTitle] = useState("");
  const [titleProblem, setTitleProblem] = useState("");
  const titleProblemId = useId();
  const [withMic, setWithMic] = useState(true);
  const [withSystemAudio, setWithSystemAudio] = useState(true);
  const [destination, setDestination] = useState(state.setupFolder);
  const formId = "recorder-setup";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) recorder.closeSetup();
      }}
      title={<DialogHeading kicker="Nuevo video" title="¿Qué grabamos?" />}
      hideCloseButton
      footer={
        <>
          <Button variant="outline" onClick={() => recorder.closeSetup()}>
            Cancelar
          </Button>
          <Button variant="destructive" type="submit" form={formId}>
            {state.mode === "cam" ? "Siguiente" : "Elegir qué grabar"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="grid min-w-0 gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          // said here: Reloop gets the title once the video is recorded
          const problem = tooLong(title.trim(), MAX_VIDEO_TITLE_LENGTH, VIDEO_TITLE_FIELD);
          setTitleProblem(problem ?? "");
          if (problem) return;
          recorder.chooseSource(title.trim(), destination || null, withMic, withSystemAudio);
        }}
      >
        <TextInput
          placeholder="Título (lo podés cambiar después)"
          aria-label="Título"
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore=""
          value={title}
          aria-invalid={titleProblem ? true : undefined}
          aria-describedby={titleProblem ? titleProblemId : undefined}
          onChange={(event) => {
            setTitle(event.currentTarget.value);
            setTitleProblem("");
          }}
        />
        {titleProblem ? (
          <p id={titleProblemId} role="alert" className="m-0 text-sm text-destructive">
            {titleProblem}
          </p>
        ) : null}
        {canRecordScreen() ? (
          <SegmentedControl
            label="Qué grabar"
            options={MODE_OPTIONS}
            value={state.mode}
            onValueChange={(mode) => recorder.setMode(mode)}
            fill
          />
        ) : null}
        <div className="divide-y divide-border border-y border-border text-[15px]">
          <div className="py-3">
            <Switch label="Micrófono" checked={withMic} onCheckedChange={setWithMic} />
          </div>
          {state.mode === "cam" ? null : (
            <div className="py-3">
              <Switch label="Audio de la pantalla" checked={withSystemAudio} onCheckedChange={setWithSystemAudio} />
            </div>
          )}
          <label className="flex items-center justify-between gap-4 py-3">
            <span>Se guarda en</span>
            <SelectField
              aria-label="Se guarda en"
              className="min-w-0 max-w-[60%]"
              value={destination}
              onValueChange={setDestination}
              options={[
                { value: "", label: "Biblioteca (sin carpeta)" },
                ...folders.map((folder) => ({ value: folder.id, label: folder.name })),
              ]}
            />
          </label>
        </div>
        {state.mode === "cam" ? null : (
          <p className="m-0 text-[13px] leading-relaxed text-muted-foreground">
            En el paso siguiente Chrome te deja elegir una <b className="font-medium text-foreground">pestaña</b>, una{" "}
            <b className="font-medium text-foreground">ventana</b> o la{" "}
            <b className="font-medium text-foreground">pantalla completa</b>.
          </p>
        )}
      </form>
    </Dialog>
  );
}

/** What step 2 says under the preview. */
function readyNote(session: SessionView | null): string {
  if (!session) return "";
  if (session.mode === "cam") return "Mirá a la cámara y tocá Grabar.";
  if (!session.hasScreen) return "";
  if (session.surface !== "monitor") return "Una ventanita flotante te deja pausar y terminar. No sale en el video.";
  return session.cameraInFloatingWindow
    ? "Tu cámara va en un círculo pegado a la barrita. Salen los dos en el video: movelos juntos a un costado."
    : "La barrita para pausar y terminar sale en el video: llevala a un costado.";
}

function ReadyDialog({ recorder, state }: { recorder: RecorderController; state: RecorderState }) {
  const { session, previewShape } = state;
  const bubbleVisible = !!session?.hasCamera && session.mode !== "cam" && !session.cameraInFloatingWindow;
  const canFlip = session?.mode === "cam" && !canRecordScreen();
  const [windowHeight] = useState(() => innerHeight);
  return (
    <Dialog
      open
      size="wide"
      onOpenChange={(open) => {
        if (!open) recorder.cancel();
      }}
      title={<DialogHeading kicker="Paso 2 de 2" title="Así va a quedar" />}
      description={
        previewShape ? (
          <span className="text-[11px] tracking-[0.05em] text-muted-foreground uppercase">
            {session?.mode === "cam" ? "Cámara" : SURFACE_NAMES[session?.surface ?? "monitor"]} · {previewShape.width}×
            {previewShape.height}
          </span>
        ) : undefined
      }
      hideCloseButton
      footer={
        <>
          <Button variant="outline" onClick={() => recorder.cancel()}>
            Cancelar
          </Button>
          <Button variant="destructive" onClick={() => void recorder.recordNow()}>
            <span className="size-2.5 rounded-full bg-current" aria-hidden="true" />
            Grabar
          </Button>
        </>
      }
    >
      <div
        className="dark group/preview relative mx-auto w-full overflow-hidden rounded-xl bg-background"
        style={
          previewShape
            ? {
                aspectRatio: `${previewShape.width} / ${previewShape.height}`,
                maxWidth: `${Math.round((windowHeight * PREVIEW_HEIGHT_SHARE * previewShape.width) / previewShape.height)}px`,
              }
            : { aspectRatio: "16 / 9" }
        }
      >
        <video
          ref={(element) => {
            recorder.attachPreview(element);
            return () => recorder.attachPreview(null);
          }}
          className="block size-full object-contain"
          autoPlay
          muted
          playsInline
          style={{ transform: session?.mode === "cam" && state.facing === "user" ? "scaleX(-1)" : "" }}
        />
        {previewShape ? null : (
          <div className="absolute inset-0 flex items-center justify-center text-[13px] text-muted-foreground">
            Conectando…
          </div>
        )}
        {bubbleVisible ? (
          <>
            {CORNERS.map((corner) => (
              <button
                key={corner}
                type="button"
                className={cn("absolute h-1/2 w-1/2 cursor-pointer border-0 bg-transparent p-0", CORNER_PLACE[corner])}
                aria-label="Mover la cámara a esta esquina"
                onClick={() => recorder.setCorner(corner)}
              />
            ))}
            <Badge
              variant="invert"
              size="lg"
              className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 opacity-0 transition-opacity group-hover/preview:opacity-100 motion-reduce:transition-none"
            >
              Tocá una esquina para mover la cámara
            </Badge>
          </>
        ) : null}
      </div>
      {bubbleVisible || canFlip ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {bubbleVisible ? (
            <>
              <span className="text-sm font-medium">Cámara</span>
              <SegmentedControl
                label="Tamaño de la cámara"
                options={SIZE_OPTIONS}
                value={state.cameraSize}
                onValueChange={(size) => recorder.setCameraSize(size)}
                fill
                className="max-w-[340px] flex-1"
              />
            </>
          ) : null}
          {canFlip ? (
            <Button variant="outline" size="sm" onClick={() => void recorder.flipCamera()}>
              Cambiar cámara
            </Button>
          ) : null}
        </div>
      ) : null}
      <p className="m-0 text-[13px] leading-relaxed text-muted-foreground">{readyNote(session)}</p>
    </Dialog>
  );
}

/** The recording's title in this tab. */
function recordingTitle(session: SessionView | null): string {
  if (!session || session.mode === "cam") return "Grabando";
  if (session.surface === "monitor") return "Grabando tu pantalla";
  return session.surface === "window" ? "Grabando la ventana" : "Grabando la pestaña";
}

function RecordingLayer({ recorder, state }: { recorder: RecorderController; state: RecorderState }) {
  const { session } = state;
  const fullScreen = session?.surface === "monitor" && session.mode !== "cam";
  // with the floating window open, Reloop looks and works as usual: the page's layer hides
  const hidden = session?.mode !== "cam" && state.floatingOpen;
  return (
    <div
      hidden={hidden}
      className={cn(
        "dark fixed inset-0 z-(--layer-modal) flex flex-col items-center justify-center bg-background p-6 text-foreground",
        fullScreen ? "gap-7" : "gap-[18px]",
        hidden && "hidden",
      )}
    >
      <style>{BAR_CSS}</style>
      <h2 className="m-0 text-[clamp(28px,6vw,40px)] leading-[1.1] font-normal">{recordingTitle(session)}</h2>
      <video
        ref={(element) => {
          recorder.attachLive(element);
          return () => recorder.attachLive(null);
        }}
        className={cn("max-h-[calc(100svh-230px)] max-w-[min(1100px,100%)] rounded-xl", fullScreen && "hidden")}
        autoPlay
        muted
        playsInline
      />
      <div
        ref={(element) => {
          recorder.attachBarHost(element);
          return () => recorder.attachBarHost(null);
        }}
      />
      <p className="m-0 max-w-[520px] text-center text-sm leading-normal text-muted-foreground">
        {state.recordingMessage === "camera" ? "Tocá el botón rojo para terminar." : null}
        {state.recordingMessage === "floatingClosed" ? (
          <>
            Cerraste la barrita flotante.{" "}
            <Button
              variant="link"
              className="h-auto p-0"
              onClick={() =>
                void recorder.openFloatingWindow().catch((floatingError: unknown) => {
                  console.error("RecordingLayer:openFloatingWindow failed", floatingError);
                  notify.info(
                    `No se pudo abrir: ${floatingError instanceof Error ? floatingError.message : String(floatingError)}`,
                  );
                })
              }
            >
              Abrirla de nuevo
            </Button>
          </>
        ) : null}
        {state.recordingMessage === "comeBack" ? "Volvé a esta pestaña para pausar o terminar." : null}
      </p>
    </div>
  );
}

function UploadDialog({ recorder, state }: { recorder: RecorderController; state: RecorderState }) {
  const view = state.upload;
  if (!view) return null;
  return (
    <Dialog
      open
      onOpenChange={() => undefined}
      hideCloseButton
      title={<DialogHeading kicker={view.label} title={view.heading} />}
      className="text-center [&_[data-slot=dialog-header]]:text-center"
    >
      <ProgressBar value={view.percent} label="Subida del video" className="mt-1" />
      <p className="m-0 text-xs [overflow-wrap:anywhere] text-muted-foreground">{view.text}</p>
      {view.failed ? (
        <div className="mt-1 grid gap-2">
          <Button variant="default" onClick={() => recorder.retryUpload()}>
            Reintentar
          </Button>
          <Button variant="outline" onClick={() => recorder.saveToComputer()}>
            Guardar el video en mi compu
          </Button>
          <Button variant="ghost" onClick={() => void recorder.closeUpload()}>
            Cerrar
          </Button>
        </div>
      ) : null}
    </Dialog>
  );
}

/**
 * The recorder for the page: what «Nuevo video» opens and the layers it shows.
 *
 * @param options the folders (for «Se guarda en») and how to open the uploaded video's page.
 * @returns `openSetup` (the button), whether it is recording now, and `recorderHost`, which the page renders once.
 */
export function useRecorder({
  folders,
  openAddress,
}: {
  folders: readonly Folder[];
  openAddress: (address: string) => void;
}) {
  const api = useApi();
  const confirm = useConfirm();
  const [recorder] = useState(() => createRecorderController(api));
  const state = useSyncExternalStore(recorder.subscribe, recorder.getState);
  useEffect(() => {
    recorder.connect({ openAddress, confirm });
  });
  useEffect(() => recorder.start(), [recorder]);
  const recorderHost = (
    <>
      {state.phase === "setup" ? <SetupDialog recorder={recorder} state={state} folders={folders} /> : null}
      {state.phase === "ready" ? <ReadyDialog recorder={recorder} state={state} /> : null}
      {state.phase === "recording" ? <RecordingLayer recorder={recorder} state={state} /> : null}
      {state.countdown > 0 ? (
        <div
          className="fixed inset-0 z-(--layer-modal) flex items-center justify-center bg-background/80 text-[220px] leading-none text-foreground backdrop-blur-xs"
          aria-live="assertive"
        >
          {state.countdown}
        </div>
      ) : null}
      <UploadDialog recorder={recorder} state={state} />
    </>
  );
  return {
    openSetup: (folderId: string | null) => recorder.openSetup(folderId),
    isRecording: state.phase === "recording",
    recorderHost,
  };
}
