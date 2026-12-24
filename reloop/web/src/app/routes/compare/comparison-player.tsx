/** One active video at a time, with a shared playhead, volume and repeat interval. */
import { cn } from "cn";
import { ArrowLeftRight, Check, Film, LogIn, LogOut, MessageSquare, Repeat2, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { EDITS, LETTERS, type Comparison, type EditSource } from "../../../comun/comparison.ts";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { TextInput } from "../../../ui/fields.tsx";
import { Notice } from "../../../ui/notice.tsx";
import { versionSuffix } from "../../lib/video-versions.ts";
import type { PlaybackStart } from "./compare-button.tsx";
import { DecisionHistory } from "./decision-history.tsx";
import type { DraftRange } from "./use-decision.ts";

/** A point comment has no duration. Give it context on both sides until the reviewer adjusts the fields. */
const POINT_CONTEXT_SECONDS = 1.5;
/** Like the desktop and Lite players, seek past the end of a browser recording that has no duration header. */
const WEBM_END_PROBE_SECONDS = 1e7;

/** Use the full row for a shared title. Unrelated edits and unnumbered originals keep their full names. */
function editTitles({ base, alternative }: Comparison) {
  const left = base.title.match(versionSuffix);
  const right = alternative.title.match(versionSuffix);
  const shared = base.title.slice(0, left?.index).trim();
  if (left && right && shared && shared === alternative.title.slice(0, right.index).trim()) {
    return { shared, base: `v${left[1]}${left[2]}`, alternative: `v${right[1]}${right[2]}` };
  }
  return { shared: null, base: base.title, alternative: alternative.title };
}

interface PlayerProps {
  pair: Comparison;
  initial: PlaybackStart | null;
  duration: number;
  range: DraftRange;
  valid: boolean;
  locked: boolean;
  failed: EditSource | undefined;
  report: (source: EditSource, failed: boolean) => void;
  choose: () => void;
  update: (range: DraftRange) => void;
  measure: (source: EditSource, duration: number) => void;
}

function transfer(
  { volume, muted, playbackRate, currentTime }: PlaybackStart,
  target: HTMLVideoElement,
  duration: number,
) {
  function syncVolume() {
    if (target.volume !== volume) target.volume = volume;
  }
  syncVolume();
  target.muted = muted;
  target.playbackRate = playbackRate;
  const position = Math.min(currentTime, duration);
  if (target.currentTime !== position) {
    // WebKit can restore the target's previous output volume during the first seek.
    target.addEventListener("seeked", syncVolume, { once: true });
    target.currentTime = position;
  }
}

function TimeBoundary({
  start,
  value,
  invalid,
  duration,
  locked,
  onChange,
  onBlur,
  mark,
}: {
  start: boolean;
  value: string;
  invalid: boolean;
  locked: boolean;
  duration: number;
  onChange: (value: string) => void;
  onBlur: () => void;
  mark: () => void;
}) {
  const label = start ? "Inicio" : "Fin";
  return (
    <div className="flex min-w-0 items-end">
      <label className="grid min-w-0 flex-1 gap-1 text-xs font-medium text-muted-foreground">
        {label} (s)
        <TextInput
          type="number"
          disabled={locked}
          inputMode="decimal"
          step="any"
          min={0}
          max={Number.isFinite(duration) ? duration : undefined}
          aria-label={`${label} en segundos`}
          value={value}
          aria-invalid={invalid}
          aria-describedby={invalid ? "comparison-range-error" : undefined}
          className="text-foreground tabular-nums"
          onBlur={onBlur}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      </label>
      <IconButton
        disabled={locked}
        label={`Marcar ${label.toLowerCase()} acá`}
        icon={start ? <LogIn /> : <LogOut />}
        onClick={mark}
      />
    </div>
  );
}

/**
 * Plays the same absolute seconds in A or B. Only the visible player can start audio.
 * @param props - The two edits, their current bounds and handlers for the shared interval.
 * @returns The switcher, native video controls, time marks and comment shortcuts.
 */
export function ComparisonPlayer({
  pair,
  initial,
  duration,
  range,
  valid,
  choose,
  update,
  measure,
  locked,
  failed,
  report,
}: PlayerProps) {
  const base = useRef<HTMLVideoElement>(null);
  const alternative = useRef<HTMLVideoElement>(null);
  const [active, setActive] = useState<EditSource>("base");
  const [loop, setLoop] = useState(false);
  const [playError, setPlayError] = useState(false);
  const [showError, setShowError] = useState(false);
  const [showMarkers, setShowMarkers] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const current = active === "base" ? base : alternative;
  const titles = editTitles(pair);
  const start = Number(range.start);
  const end = Number(range.end);
  const invalid = showError && !valid;

  function readDuration(source: EditSource, video: HTMLVideoElement) {
    if (Number.isFinite(video.duration) && video.duration > 0) measure(source, video.duration);
  }

  function loadMetadata(source: EditSource, video: HTMLVideoElement) {
    report(source, false);
    const resume = source === "base" && !video.currentTime ? initial : null;
    if (video.duration === Infinity) {
      const position = video.currentTime;
      video.addEventListener(
        "timeupdate",
        () => {
          readDuration(source, video);
          if (resume) transfer(resume, video, Math.min(duration, video.duration));
          else video.currentTime = position;
        },
        { once: true },
      );
      video.currentTime = WEBM_END_PROBE_SECONDS;
      return;
    }
    readDuration(source, video);
    if (resume) transfer(resume, video, duration);
  }

  function play(video: HTMLVideoElement) {
    setPlayError(false);
    void video.play()?.catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.warn("ComparisonPlayer:play no se pudo iniciar la reproducción", {
        baseId: pair.base.id,
        alternativeId: pair.alternative.id,
        name: error instanceof Error ? error.name : "unknown",
      });
      setPlayError(true);
    });
  }

  function switchTo(source: EditSource) {
    const from = current.current;
    const target = source === "base" ? base.current : alternative.current;
    if (!from || !target || source === active) return;
    const playing = !from.paused;
    if (playing) from.pause();
    transfer(from, target, duration);
    setActive(source);
    if (playing) play(target);
  }

  function repeat() {
    const video = current.current;
    if (!video || !valid) return;
    if (loop) {
      setLoop(false);
      if (!video.paused) video.pause();
    } else {
      setLoop(true);
      video.currentTime = start;
      play(video);
    }
  }

  // The native timeupdate event can arrive a quarter of a second late on a short loop.
  useEffect(() => {
    const video = current.current;
    if (!video) return;
    let frame = 0;
    const tick = () => {
      if (loop && valid && (video.currentTime >= end || video.currentTime < start)) {
        // Seeking clears the native ended flag, so remember whether playback must be restarted.
        const ended = video.ended;
        video.currentTime = start;
        if (ended) play(video);
      } else if (video.currentTime > duration) {
        video.pause();
        video.currentTime = duration;
      }
      if (!video.paused) frame = requestAnimationFrame(tick);
    };
    const check = () => {
      cancelAnimationFrame(frame);
      tick();
    };
    video.addEventListener("play", check);
    video.addEventListener("seeked", check);
    video.addEventListener("ended", check);
    check();
    return () => {
      cancelAnimationFrame(frame);
      video.removeEventListener("play", check);
      video.removeEventListener("seeked", check);
      video.removeEventListener("ended", check);
    };
  }, [current, loop, valid, start, end, duration]);

  function change(next: DraftRange) {
    const video = current.current;
    if (loop && video && !video.paused) video.pause();
    setLoop(false);
    update(next);
  }
  function jump(from: number, to: number) {
    const video = current.current;
    if (video) {
      if (!video.paused) video.pause();
      video.currentTime = from;
      video.focus({ preventScroll: true });
      video.scrollIntoView?.({ block: "center", inline: "nearest" });
    }
    change({ start: String(from), end: String(to) });
    setShowMarkers(false);
    setShowHistory(false);
  }
  function mark() {
    return String(Math.min(duration, Math.round((current.current?.currentTime ?? 0) * 1000) / 1000));
  }

  return (
    <section aria-label="Reproductor de comparación" className="flex min-w-0 flex-col gap-3 lg:min-h-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 lg:flex-nowrap">
        {titles.shared ? <span className="min-w-0 font-medium wrap-anywhere">{titles.shared}</span> : null}
        <div className="flex min-w-0 flex-1 basis-56 items-stretch gap-2">
          {EDITS.map((source) => (
            <Button
              key={source}
              variant={active === source ? "default" : "outline"}
              aria-pressed={active === source}
              aria-label={`Ver edición ${LETTERS[source]}`}
              title={pair[source].title}
              className="h-auto min-h-11 min-w-0 flex-1 justify-start py-1.5 text-left"
              onClick={() => switchTo(source)}
            >
              {active === source ? <Check aria-hidden="true" /> : <Film aria-hidden="true" />}
              <b>{LETTERS[source]}</b>
              <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">{titles[source]}</span>
            </Button>
          ))}
          <IconButton
            label="Elegir otra edición"
            size="icon-lg"
            className="self-center"
            icon={<ArrowLeftRight />}
            onClick={choose}
          />
        </div>
      </div>
      <div className="dark relative h-[42svh] min-h-44 bg-background lg:h-auto lg:flex-1">
        {EDITS.map((source) => (
          <video
            key={source}
            ref={source === "base" ? base : alternative}
            className={cn("absolute inset-0 size-full object-contain", source !== active && "invisible")}
            playsInline
            controls={source === active}
            aria-hidden={source !== active}
            aria-label={`Video ${LETTERS[source]}`}
            preload="metadata"
            src={`/raw/${pair[source].id}`}
            onPlay={() => setPlayError(false)}
            onLoadedMetadata={(event) => loadMetadata(source, event.currentTarget)}
            onDurationChange={(event) => readDuration(source, event.currentTarget)}
            onError={() => report(source, true)}
          />
        ))}
      </div>
      {failed ? (
        <Notice
          tone="error"
          title={`No pude abrir el video ${LETTERS[failed]}.`}
          action={
            <Button
              variant="outline"
              onClick={() => {
                (failed === "base" ? base : alternative).current?.load();
              }}
            >
              <RotateCw aria-hidden="true" />
              Volver a cargar
            </Button>
          }
        />
      ) : null}
      {playError ? <Notice tone="error" title="No arrancó el video. Tocá reproducir para seguir." /> : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="col-span-2 grid min-w-0 grid-cols-2 gap-2">
          <TimeBoundary
            start
            locked={locked}
            duration={duration}
            value={range.start}
            invalid={invalid}
            onBlur={() => setShowError(true)}
            mark={() => change({ ...range, start: mark() })}
            onChange={(value) => change({ ...range, start: value })}
          />
          <TimeBoundary
            start={false}
            locked={locked}
            duration={duration}
            value={range.end}
            invalid={invalid}
            onBlur={() => setShowError(true)}
            mark={() => change({ ...range, end: mark() })}
            onChange={(value) => change({ ...range, end: value })}
          />
        </div>
        <Button
          variant={loop ? "default" : "outline"}
          disabled={!valid || !!failed}
          aria-pressed={loop}
          onClick={repeat}
          className="col-span-2 min-h-10 sm:col-span-1 sm:min-h-8"
        >
          <Repeat2 aria-hidden="true" />
          {loop ? "Detener repetición" : "Repetir tramo"}
        </Button>
      </div>
      {!failed && !Number.isFinite(duration) ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          Midiendo la duración de las dos ediciones…
        </p>
      ) : invalid ? (
        <p id="comparison-range-error" role="alert" className="m-0 text-destructive">
          El inicio tiene que ser anterior al fin y ambos deben quedar dentro de las dos ediciones.
        </p>
      ) : null}
      {pair.base.duration !== pair.alternative.duration && Number.isFinite(duration) ? (
        <p className="m-0 text-xs text-muted-foreground">
          Las dos ediciones coinciden hasta {duration} s. El resto queda como en A.
        </p>
      ) : null}
      {pair.markers.length ? (
        <Collapsible
          label={`Tramos comentados (${pair.markers.length})`}
          open={showMarkers}
          onOpenChange={(visible) => {
            setShowMarkers(visible);
            setShowHistory(false);
          }}
        >
          <ul className="m-0 max-h-[22svh] list-none divide-y overflow-y-auto p-0">
            {pair.markers.map((marker, index) => (
              <li key={index}>
                <Button
                  disabled={locked}
                  variant="ghost"
                  className="h-auto w-full items-start justify-start py-2 text-left whitespace-normal"
                  onClick={() => {
                    const from = marker.end ? marker.start : Math.max(0, marker.start - POINT_CONTEXT_SECONDS);
                    jump(from, Math.min(duration, marker.end ?? marker.start + POINT_CONTEXT_SECONDS));
                  }}
                >
                  <MessageSquare aria-hidden="true" className="mt-0.5" />
                  <span className="grid min-w-0 gap-1 [overflow-wrap:anywhere]">
                    <span className="tabular-nums">
                      {LETTERS[marker.source]} · {marker.start}
                      {marker.end === null ? "" : `–${marker.end}`} s
                    </span>
                    <span className="font-normal">{marker.note || "Marca sobre la imagen"}</span>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </Collapsible>
      ) : null}
      {pair.history.length ? (
        <DecisionHistory
          history={pair.history}
          open={showHistory}
          locked={locked}
          setOpen={(visible) => {
            setShowHistory(visible);
            setShowMarkers(false);
          }}
          jump={jump}
        />
      ) : null}
    </section>
  );
}
