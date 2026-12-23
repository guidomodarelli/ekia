/** Easing curves and animation keys. Everything takes the instant, in seconds. */
export type Ease = (progress: number) => number;
export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
export const linear: Ease = (progress) => progress;
export const easeIn: Ease = (progress) => progress ** 3;
export const easeOut: Ease = (progress) => 1 - (1 - progress) ** 3;
export const easeInOut: Ease = (progress) =>
  progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
export const easeOutQuint: Ease = (progress) => 1 - (1 - progress) ** 5;

/** Progress from 0 to 1 between two moments. */
export const ramp = (time: number, from: number, to: number, ease: Ease = easeInOut) =>
  ease(clamp01((time - from) / (to - from)));
export const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;

type Value = number | readonly number[];
type Key<Kind extends Value> = readonly [number, Kind, Ease?];

/** Interpolates between keys [time, value, arrival curve]. */
export function keyed<Kind extends Value>(time: number, keys: readonly Key<Kind>[]): Kind {
  if (time <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [end, target, ease = easeInOut] = keys[i];
    if (time > end) continue;
    const [start, origin] = keys[i - 1];
    const amount = ease((time - start) / (end - start));
    if (typeof origin === "number") return mix(origin, target as number, amount) as Kind;
    return (origin as readonly number[]).map((part, axis) =>
      mix(part, (target as readonly number[])[axis], amount)) as unknown as Kind;
  }
  return keys[keys.length - 1][1];
}

/** Soft pulse that rises and falls between two moments. */
export const pulse = (time: number, from: number, to: number) =>
  time <= from || time >= to ? 0 : Math.sin(((time - from) / (to - from)) * Math.PI) ** 2;
