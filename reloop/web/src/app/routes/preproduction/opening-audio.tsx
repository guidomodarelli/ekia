import { useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "../../../ui/button.tsx";

import { Pause, Play, RotateCcw } from "lucide-react";

const PREVIEW_SECONDS = 3;

/** Keeps the chosen take in this panel only. Both options share the currently playing element. */
export function OpeningAudio({ letter, active }: { letter: string; active: RefObject<HTMLAudioElement | null> }) {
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
      if (active.current === audio) active.current = null;
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(url);
    };
  }, [file, active]);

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
    active.current?.pause();
    active.current = audio;
    preview.current = fromStart;
    if (fromStart) audio.currentTime = 0;
    void audio.play().catch((reason: unknown) => {
      if (player.current === audio && !(reason instanceof DOMException && reason.name === "AbortError")) setError(true);
    });
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
      <label className="relative min-w-0 cursor-pointer truncate rounded-md px-1 py-1 text-primary underline underline-offset-4 focus-within:ring-2">
        {file ? file.name : "Elegir audio"}
        <input
          type="file"
          accept="audio/*"
          aria-label={`Audio de ${letter}`}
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
      {file && !error && (
        <>
          <audio
            ref={player}
            preload="auto"
            onError={() => setError(true)}
            onPlay={() => setPlaying(true)}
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
            {playing ? "Pausar" : resume ? "Continuar" : "Probar 3 s"}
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
              <RotateCcw aria-hidden="true" /> Probar 3 s
            </Button>
          )}
        </>
      )}
      {error && <span role="alert">No se pudo reproducir. Elegí otro audio.</span>}
    </div>
  );
}
