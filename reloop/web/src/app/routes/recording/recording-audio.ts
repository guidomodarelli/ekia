/**
 * On-demand peak monitoring for local playback. Never requests a microphone or reads the whole file.
 * @module recording-audio
 */
import { wakeAudio } from "../preproduction/reading/reading-audio.ts";

/** The bottom of the displayed meter; this is a sampled peak, not an integrated loudness measurement. */
export const METER_FLOOR_DB = -60;
const READ_INTERVAL_MS = 100;
const WINDOW_SAMPLES = 8192;

/**
 * Taps the browser's playback signal while leaving a direct connection to the speakers.
 * @param player - One preview video, retained for the life of this meter.
 * @param report - Receives the latest sample peak in decibels relative to digital full scale.
 * @param unavailable - Called if connecting this media element fails after playback starts.
 * @returns Cleanup, or null if this browser cannot enable Web Audio. The shared sound context stays alive.
 */
export function monitorPlayback(
  player: HTMLVideoElement,
  report: (peak: number) => void,
  unavailable: (error: unknown) => void,
): (() => void) | null {
  const context = wakeAudio();
  if (!context) return null;
  const analyser = context.createAnalyser();
  analyser.fftSize = WINDOW_SAMPLES;
  const samples = new Float32Array(analyser.fftSize);
  let source: MediaElementAudioSourceNode | undefined;
  let timer: number | undefined;

  function read() {
    analyser.getFloatTimeDomainData(samples);
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    report(Math.max(METER_FLOOR_DB, Math.min(0, Math.round(20 * Math.log10(peak)))));
  }
  function stop() {
    window.clearInterval(timer);
  }
  function start() {
    stop();
    // WebKit can stall a preloaded video at the first frame when connected before playback.
    if (!source && context) {
      try {
        source = context.createMediaElementSource(player);
        source.connect(context.destination);
        source.connect(analyser);
      } catch (audioError) {
        player.removeEventListener("playing", start);
        unavailable(audioError);
        return;
      }
    }
    timer = window.setInterval(read, READ_INTERVAL_MS);
  }

  player.addEventListener("playing", start);
  player.addEventListener("pause", stop);
  player.addEventListener("waiting", stop);
  if (!player.paused && player.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) start();
  return () => {
    stop();
    player.removeEventListener("playing", start);
    player.removeEventListener("pause", stop);
    player.removeEventListener("waiting", stop);
    source?.disconnect();
    analyser.disconnect();
  };
}
