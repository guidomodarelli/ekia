import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "../../../ui/button.tsx";

const PREVIEW_SECONDS = 3;
let activeTake: HTMLAudioElement | undefined;

/**
 * Plays a local file for the lifetime of its opening or observation.
 * The comparison previews three seconds. A clip already cut to the observed passage plays in full.
 */
export function TakeAudio({ label, mode }: { label?: string; mode: "opening" | "passage" }) {
  const opening = mode === "opening";
  const [file, setFile] = useState<File>();
  const [error, setError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [resume, setResume] = useState(false);
  const primary = useRef<HTMLButtonElement>(null);
  const player = useRef<HTMLAudioElement>(null);
  const preview = useRef(false);

  useEffect(() => {
    const audio = player.current;
    if (!file || !audio) return;
    const url = URL.createObjectURL(file);
    audio.src = url;
    return () => {
      audio.pause();
      if (activeTake === audio) activeTake = undefined;
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(url);
    };
  }, [file]);

  function checkTime(audio: HTMLAudioElement) {
    if (preview.current && audio.currentTime >= PREVIEW_SECONDS && audio.duration > PREVIEW_SECONDS) {
      preview.current = false;
      audio.pause();
      audio.currentTime = PREVIEW_SECONDS;
    }
  }
  useEffect(() => {
    const audio = player.current;
    if (!playing || !audio || !preview.current) return;
    const timer = window.setInterval(() => checkTime(audio), 25);
    return () => window.clearInterval(timer);
  }, [playing]);

  function play(fromStart: boolean) {
    const audio = player.current;
    if (!audio) return;
    preview.current = opening && fromStart;
    if (fromStart) audio.currentTime = 0;
    const source = audio.src;
    void audio.play().catch((reason: unknown) => {
      if (
        player.current === audio &&
        audio.src === source &&
        !(reason instanceof DOMException && reason.name === "AbortError")
      )
        setError(true);
    });
  }

  const fileAction = file && !opening ? "Cambiar audio" : opening ? "Elegir audio" : "Elegir audio del tramo";
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
      {file && !opening && (
        <span className="max-w-full truncate text-muted-foreground" title={file.name}>
          {file.name}
        </span>
      )}
      <label className="relative min-w-0 cursor-pointer truncate rounded-md px-1 py-1 text-primary underline underline-offset-4 focus-within:ring-2">
        {opening && file ? file.name : fileAction}
        <input
          type="file"
          accept="audio/*"
          aria-label={label ?? fileAction}
          className="absolute inset-0 w-full cursor-pointer opacity-0"
          onChange={(event) => {
            const next = event.currentTarget.files?.[0];
            if (!next) return;
            event.currentTarget.value = "";
            setError(false);
            setResume(false);
            setPlaying(false);
            setFile(next);
          }}
        />
      </label>
      {!file && !opening && (
        <span className="text-xs text-muted-foreground">Elegí un recorte. Solo en este dispositivo.</span>
      )}
      {file && !error && (
        <>
          <audio
            ref={player}
            preload="auto"
            onError={() => setError(true)}
            onPlay={(event) => {
              const audio = event.currentTarget;
              if (activeTake !== audio) activeTake?.pause();
              activeTake = audio;
              setPlaying(true);
            }}
            onPause={(e) => {
              setPlaying(false);
              setResume(!e.currentTarget.ended && e.currentTarget.currentTime > 0);
            }}
            onEnded={() => {
              setPlaying(false);
              setResume(false);
            }}
            onTimeUpdate={(e) => checkTime(e.currentTarget)}
          />
          <Button
            ref={primary}
            size="sm"
            variant="outline"
            onClick={() => (playing ? player.current?.pause() : play(!resume))}
          >
            {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            {playing ? "Pausar" : resume ? "Continuar" : opening ? "Probar 3 s" : "Escuchar"}
          </Button>
          {!playing && resume && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                primary.current?.focus();
                play(true);
              }}
            >
              <RotateCcw aria-hidden="true" /> {opening ? "Probar 3 s" : "Volver al inicio"}
            </Button>
          )}
        </>
      )}
      {error && <span role="alert">No se pudo reproducir. Elegí otro audio.</span>}
    </div>
  );
}
