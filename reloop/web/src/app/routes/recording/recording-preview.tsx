/** Preview the selected range without changing how the source video is stored. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AudioLines, Crop, X } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Toggle } from "../../../ui/toggle.tsx";
import { Notice } from "../../../ui/notice.tsx";
import { REEL_ASPECT } from "../preproduction/camera/shot-plan.ts";
import { METER_FLOOR_DB, monitorPlayback } from "./recording-audio.ts";
import type { RecordingEvidence } from "./recording-queries.ts";

export interface PreviewSource {
  video: RecordingEvidence["videos"][number];
  range?: [number, number];
}

/** A saturated peak and a silent sample are reasons to listen, never a verdict on an entire take. */
function PeakMeter({ peak }: { peak: number | null }) {
  if (peak === null) return <p role="status">Dale play para medir el audio.</p>;
  const label =
    peak === METER_FLOOR_DB
      ? "No se detecta sonido en este instante."
      : peak === 0
        ? "Pico cerca del límite. Escuchá si se distorsiona."
        : `Pico de audio · ${peak} dB`;
  return (
    <div className="grid gap-1 text-xs text-muted-foreground">
      <meter
        aria-label="Pico de audio"
        aria-valuetext={label}
        min={METER_FLOOR_DB}
        max={0}
        value={peak}
        className="w-full"
      />
      <span>{label}</span>
    </div>
  );
}

/** A native player honors the transcript's media fragment and keeps manual playback available. */
export function RecordingPreview({ source, onClose }: { source: PreviewSource; onClose: () => void }) {
  const { video, range } = source;
  const player = useRef<HTMLVideoElement>(null);
  const preview = useRef<HTMLElement>(null);
  const stopMeter = useRef<(() => void) | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [peak, setPeak] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [vertical, setVertical] = useState(false);
  const [noMeter, setNoMeter] = useState(false);
  const [frame, setFrame] = useState({ width: video.width, height: video.height });
  const ratio = frame.width && frame.height ? frame.width / frame.height : null;
  const visible = ratio ? Math.round(100 * Math.min(REEL_ASPECT / ratio, ratio / REEL_ASPECT)) : null;
  const title = video.title || "Video sin título";
  const url = `/raw/${video.id}${range ? `#t=${range.join(",")}` : ""}`;
  useLayoutEffect(() => {
    preview.current?.scrollIntoView?.({ block: "start" });
  }, [vertical, measuring]);
  useEffect(() => {
    const element = player.current;
    element?.focus({ preventScroll: true });
    return () => {
      if (element && !element.paused) element.pause();
      stopMeter.current?.();
    };
  }, []);

  function meterUnavailable(audioError: unknown) {
    console.warn(`recording-preview:measure could not analyze video ${video.id}`, audioError);
    setNoMeter(true);
  }

  function measure(): void {
    if (!player.current || stopMeter.current) return;
    try {
      stopMeter.current = monitorPlayback(player.current, setPeak, meterUnavailable);
      setMeasuring(Boolean(stopMeter.current));
      if (!stopMeter.current) setNoMeter(true);
    } catch (audioError) {
      meterUnavailable(audioError);
    }
  }

  return (
    <section aria-label="Audio y encuadre" ref={preview} className="grid gap-2 py-1">
      <div className="flex items-center justify-between gap-2">
        <h3 className="truncate font-semibold">{title}</h3>
        <IconButton label="Cerrar vista previa" icon={<X />} onClick={onClose} />
      </div>
      {failed ? (
        <Notice title="No pude reproducir esta toma." tone="error">
          Verificá que el video siga en tu biblioteca y probá abrirlo de nuevo.
        </Notice>
      ) : (
        <>
          <video
            ref={player}
            aria-label={`Vista previa de ${title}`}
            tabIndex={0}
            controls
            playsInline
            preload="metadata"
            src={url}
            className={
              vertical ? "mx-auto aspect-9/16 w-[min(100%,24svh)] object-cover" : "max-h-[43svh] w-full object-contain"
            }
            onError={() => setFailed(true)}
            onLoadedMetadata={(event) => {
              const { videoWidth, videoHeight } = event.currentTarget;
              if (videoWidth && videoHeight) setFrame({ width: videoWidth, height: videoHeight });
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Toggle variant="outline" pressed={vertical} onPressedChange={setVertical}>
              <Crop aria-hidden="true" /> {vertical ? "Ver cuadro completo" : "Probar encuadre vertical"}
            </Toggle>
            {!measuring && !noMeter ? (
              <Button variant="outline" onClick={measure}>
                <AudioLines aria-hidden="true" /> Medir audio
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            {ratio ? `${frame.width} × ${frame.height} · ` : ""}
            {vertical && visible ? `Queda a la vista el ${visible} % del cuadro. ` : ""}
            El original queda igual.
          </p>
          {noMeter ? (
            <p role="status">Este navegador no puede medir el audio. Escuchá la toma con los controles del video.</p>
          ) : null}
          {measuring && !noMeter ? <PeakMeter peak={peak} /> : null}
        </>
      )}
    </section>
  );
}
