/**
 * How a video did next to the person's own ones that can be compared with it. Two numbers of the same network can mean
 * different things: another account, an ad, a video that was out for a month or one made for something else. Those stay
 * out, each one with its reason, and without enough videos left there is no reference: only what is missing.
 */
import {
  attributedTo,
  basedMetrics,
  baseOf,
  metricNames,
  originMetrics,
  replaces,
  sameContext,
  type ContextField,
  type Metric,
  type Outcome,
  type Revision,
} from "./outcomes.ts";

/** With fewer videos a median is one video with another name. `tools/editorial/reel_results.py` asks for the same ones. */
export const MIN_COMPARABLE = 5;
/** How far apart two videos can be when they are measured: a day, or this part of the longest time. */
const AGE_SHARE = 0.25;
/** How many times longer one can be before what depends on its length says another thing. */
const DURATION_RATIO = 1.5;
/** The longer a video is, the fewer people reach its end and the more seconds they stay. */
const lengthMetrics: readonly Metric[] = ["averageSeconds", "completion"];

/** What two videos need to have in common, in the order it is checked. */
export const requirements = {
  platform: "Red",
  account: "Cuenta",
  distribution: "Distribución",
  intent: "Para qué es",
  format: "Formato",
  days: "Días publicado",
} as const;
export type Requirement = keyof typeof requirements;
const requirementNames = Object.keys(requirements) as Requirement[];
/** Why a video stays out: it says another thing, or it does not say it. */
export type LeftOut = { field: Requirement | "audience" | "publication"; told: boolean; count: number };

/**
 * What is known of a video made to sell: `met` with at least one inquiry or sale that came from it for sure, however
 * few views it has; `unattributed` when there are some and nobody knows where they came from.
 */
export type SalesState = "met" | "unattributed" | "none" | "unmeasured";

export interface MeasuredVideo {
  vid: string;
  title: string;
  /** From the script of its forecast. */
  intent?: string;
  format?: string;
  seconds?: number;
  history: Revision[];
}
export interface ReferenceMetric {
  metric: Metric;
  value: number;
  median: number;
  lowest: number;
  highest: number;
  videos: number;
}
export interface Reference {
  /** What this video does not say and nobody can guess. */
  missing: Requirement[];
  intent: string;
  format: string;
  days: number | null;
  videos: { vid: string; title: string; days: number }[];
  metrics: ReferenceMetric[];
  /** The numbers of this video that too few of those have, or that they count over something else. */
  unmatched: { metric: Metric; videos: number }[];
  leftOut: LeftOut[];
  /** What is not the same among the ones that were compared. */
  differences: {
    seconds: [number, number] | null;
    field: Partial<Record<"campaign" | "audience", string[]>>;
    untold: number;
  };
  /** Business numbers of this video without an origin: not compared, because they may not be of this video. */
  unattributed: Metric[];
  /** Only for the ones made to sell. */
  sales: SalesState | null;
  /** There were more measured videos than the ones that were read. */
  truncated?: boolean;
}

const DAY = 24 * 60 * 60 * 1000;
/**
 * Days from its publication to the end of what the numbers cover, or undefined when a date is missing or they only
 * cover a stretch that starts later: that is not how it had done by then.
 */
export function daysCovered({ publishedAt, capturedAt, from, to }: Outcome): number | undefined {
  const end = to ?? capturedAt;
  if (!publishedAt || !end || (from && from > publishedAt) || end < publishedAt) return undefined;
  return Math.round((Date.parse(end) - Date.parse(publishedAt)) / DAY);
}
const sameAge = (first: number, second: number) =>
  Math.abs(first - second) <= Math.max(1, AGE_SHARE * Math.max(first, second));
const sameLength = (first: number | undefined, second: number | undefined) =>
  !!first && !!second && Math.max(first, second) <= DURATION_RATIO * Math.min(first, second);

type Reading = Omit<MeasuredVideo, "history"> & { values: Outcome };
const valueOf = ({ values, intent, format }: Reading, field: Requirement) => {
  if (field === "days") return daysCovered(values);
  return field === "intent" ? intent : field === "format" ? format : values[field];
};
const says = (reading: Reading, field: Requirement) => {
  const value = valueOf(reading, field);
  return value !== undefined && value !== "";
};
function agree(first: Reading, second: Reading, field: Requirement): boolean {
  if (field === "days") return sameAge(daysCovered(first.values)!, daysCovered(second.values)!);
  if (field === "intent" || field === "format") return first[field] === second[field];
  return sameContext(field, first.values, second.values);
}

/** Why the second one cannot be compared with the first, or null. */
function obstacle(own: Reading, other: Reading): Omit<LeftOut, "count"> | null {
  for (const field of requirementNames) {
    if (!says(other, field)) return { field, told: false };
    if (!agree(own, other, field)) return { field, told: true };
  }
  if (own.values.audience && other.values.audience && !sameContext("audience", own.values, other.values))
    return { field: "audience", told: true };
  return null;
}

/** The measurement of a video closest in age to this one, among the ones nobody corrected. Without any, its last one. */
function readingFor(own: Reading, { history, ...video }: MeasuredVideo): Reading | null {
  const standing = history.filter((entry) => !history.some((later) => replaces(later, entry)));
  const readings = standing.map(({ values }): Reading => ({ ...video, values }));
  const days = daysCovered(own.values)!;
  let best: Reading | null = null;
  let distance = Infinity;
  for (const reading of readings) {
    const covered = obstacle(own, reading) ? undefined : daysCovered(reading.values);
    if (covered !== undefined && Math.abs(covered - days) < distance) {
      best = reading;
      distance = Math.abs(covered - days);
    }
  }
  return best ?? readings[0] ?? null;
}

export function medianOf(numbers: readonly number[]): number {
  // oxlint-disable-next-line unicorn/no-array-sort -- a copy of its own; ES2022 has no toSorted
  const sorted = [...numbers].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function salesState(values: Outcome): SalesState {
  const measured = originMetrics.filter((metric) => values[metric] !== undefined);
  if (!measured.length) return "unmeasured";
  if (measured.some((metric) => attributedTo(values, metric))) return "met";
  return measured.some((metric) => values[metric]) ? "unattributed" : "none";
}

/** The number that speaks of the video: of what happens outside the network, only the ones with an origin. */
function numberOf(values: Outcome, metric: Metric): number | undefined {
  const outside = originMetrics.find((name) => name === metric);
  return outside ? attributedTo(values, outside) : values[metric];
}

/** Whether the number of another video counts the same thing as the one of this video. */
function sameMeaning(metric: Metric, own: Reading, other: Reading): boolean {
  if (lengthMetrics.includes(metric) && !sameLength(own.seconds, other.seconds)) return false;
  if (metric === "costPerCustomer") return own.values.currency === other.values.currency;
  if (!basedMetrics.some((name) => name === metric)) return true;
  const base = baseOf(own.values, metric);
  return base !== undefined && base === baseOf(other.values, metric);
}

function numbersOf(own: Reading, others: readonly Reading[]): Pick<Reference, "metrics" | "unmatched"> {
  const metrics: ReferenceMetric[] = [];
  const unmatched: Reference["unmatched"] = [];
  for (const metric of metricNames) {
    const value = numberOf(own.values, metric);
    if (value === undefined) continue;
    const numbers = others.flatMap((other) => {
      const number = numberOf(other.values, metric);
      return number !== undefined && sameMeaning(metric, own, other) ? [number] : [];
    });
    if (numbers.length < MIN_COMPARABLE) unmatched.push({ metric, videos: numbers.length });
    else
      metrics.push({
        metric,
        value,
        median: medianOf(numbers),
        lowest: Math.min(...numbers),
        highest: Math.max(...numbers),
        videos: numbers.length,
      });
  }
  return { metrics, unmatched };
}

function differencesOf(all: readonly Reading[]): Reference["differences"] {
  const seconds = all.flatMap((reading) => (reading.seconds ? [Math.round(reading.seconds)] : []));
  const [shortest, longest] = [Math.min(...seconds), Math.max(...seconds)];
  const told = (key: "campaign" | "audience") => [...new Set(all.map(({ values }) => values[key] ?? ""))];
  const field = Object.fromEntries(
    (["campaign", "audience"] as const).flatMap((key) => {
      const names = told(key);
      return names.length > 1 ? [[key, names.filter(Boolean)]] : [];
    }),
  );
  return {
    seconds: seconds.length && shortest !== longest ? [shortest, longest] : null,
    field,
    untold: all.length - seconds.length,
  };
}

const samePublication = (first: Outcome, second: Outcome) =>
  !!first.publication &&
  (["platform", "publication"] as const satisfies readonly ContextField[]).every((key) =>
    sameContext(key, first, second),
  );

/**
 * The reference of a video over its last measurement.
 *
 * @returns null when nobody measured it.
 */
export function referenceOf({ history, ...video }: MeasuredVideo, others: readonly MeasuredVideo[]): Reference | null {
  const [last] = history;
  if (!last) return null;
  const own: Reading = { ...video, values: last.values };
  const missing = requirementNames.filter((field) => !says(own, field));
  const reference: Reference = {
    missing,
    intent: video.intent ?? "",
    format: video.format ?? "",
    days: daysCovered(own.values) ?? null,
    videos: [],
    metrics: [],
    unmatched: [],
    unattributed: originMetrics.filter(
      (metric) => own.values[metric] && attributedTo(own.values, metric) === undefined,
    ),
    sales: video.intent === "vender" ? salesState(own.values) : null,
    leftOut: [],
    differences: { seconds: null, field: {}, untold: 0 },
  };
  if (missing.length) return reference;
  const compared: Reading[] = [];
  const leave = ({ field, told }: Omit<LeftOut, "count">) => {
    const known = reference.leftOut.find((one) => one.field === field && one.told === told);
    if (known) known.count++;
    else reference.leftOut.push({ field, told, count: 1 });
  };
  for (const other of others) {
    const reading = readingFor(own, other);
    if (!reading) continue;
    const reason = obstacle(own, reading);
    // the same publication measured in two videos of the library is one, and this one does not compare with itself
    if (reason) leave(reason);
    else if ([own, ...compared].some((known) => samePublication(known.values, reading.values)))
      leave({ field: "publication", told: true });
    else compared.push(reading);
  }
  reference.videos = compared.map(({ vid, title, values }) => ({ vid, title, days: daysCovered(values)! }));
  if (compared.length < MIN_COMPARABLE) return reference;
  return { ...reference, ...numbersOf(own, compared), differences: differencesOf([own, ...compared]) };
}
