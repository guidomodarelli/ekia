/**
 * What the person knows about a published video: one observation of one publication, over one stretch of time. Every
 * field is optional, with at least one measurement or the reason why a network does not give it. A number keeps what it
 * means: where and when it was read, over which days, and what a percentage is a part of.
 */
import { tooLong } from "./length-limits.ts";
export const metrics = {
  views: "Reproducciones",
  replays: "Repeticiones",
  likes: "Me gusta",
  comments: "Comentarios",
  saves: "Guardados",
  shares: "Compartidos",
  reach: "Cuentas alcanzadas",
  profileVisits: "Visitas al perfil",
  follows: "Seguidores nuevos",
  averageSeconds: "Tiempo medio (s)",
  initialRetention: "Retención a los 3 s (%)",
  completion: "Finalización (%)",
  ctr: "CTR (%)",
  inquiries: "Consultas",
  conversions: "Conversiones",
  conversion: "Conversión (%)",
  costPerCustomer: "Costo por cliente",
} as const;
/** What each number is a sign of. A video with few views can still bring customers, and one that is saved a lot, none. */
export const metricGroups = {
  "Alcance y atención": ["views", "replays", "reach", "averageSeconds", "initialRetention", "completion"],
  Interacción: ["likes", "comments", "saves", "shares"],
  Visitas: ["profileVisits", "follows", "ctr"],
  "Acciones comerciales": ["inquiries", "conversions", "conversion", "costPerCustomer"],
} as const satisfies Record<string, readonly (keyof typeof metrics)[]>;
/** What happens outside the network: nobody but the person knows whether it came from this video. */
export const originMetrics = ["inquiries", "conversions"] as const satisfies readonly (keyof typeof metrics)[];
export type OriginMetric = (typeof originMetrics)[number];
/** How it is known that they came from this video. Arriving after it was published is not one of them. */
export const originKinds = {
  link: "Entró por un enlace propio de este video",
  code: "Usó un código o una palabra de este video",
  reply: "Escribió desde este video",
  mention: "Dijo que venía de este video",
  report: "Lo cuenta el informe de este video",
} as const;
/** `count` is how many of them have it. The rest stay without an origin. */
export type Origin = { kind: keyof typeof originKinds; reference: string; count: number };
/** Which publication was measured. It stays the same from one measurement to the next. */
export const publicationFields = {
  platform: "Red",
  account: "Cuenta",
  publication: "Enlace o identificador",
  publishedAt: "Publicado el",
  publishedTime: "Hora de publicación (hora de la cuenta)",
  firstFrame: "Primera imagen del video",
} as const;
export type PublicationField = keyof typeof publicationFields;
export const publicationNames = Object.keys(publicationFields) as PublicationField[];
/** Without `from` and `to`, the numbers go from the day it was published to the day they were read. */
export const contextFields = {
  ...publicationFields,
  capturedAt: "Números leídos el",
  source: "De dónde salen",
  from: "Desde",
  to: "Hasta",
  distribution: "Distribución",
  campaign: "Campaña",
  audience: "Audiencia",
} as const;
export type ContextField = keyof typeof contextFields;
export const contextNames = Object.keys(contextFields) as ContextField[];
export const dayNames = ["publishedAt", "capturedAt", "from", "to"] as const satisfies readonly ContextField[];
export const platforms = {
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  facebook: "Facebook",
  other: "Otra red",
} as const;
/** Whether somebody paid for people to see it: an ad reaches who would never have found it. */
export const distributions = {
  organic: "Orgánica",
  paid: "Con publicidad",
  mixed: "Orgánica y con publicidad, sin separar",
} as const;
export const sources = { typed: "Anotado a mano", capture: "Captura", export: "Archivo exportado" } as const;
/** Why a number is missing. A field left empty is one nobody looked at; zero is a number. */
export const missingReasons = {
  noAccess: "Sin permiso para verlo",
  notApplicable: "No corresponde",
  smallSample: "Muy pocos datos",
} as const;
export type MissingReason = keyof typeof missingReasons;
/** What a percentage is a part of, when each network or person counts it over something else. */
export const bases = {
  views: "reproducciones",
  reach: "cuentas alcanzadas",
  impressions: "impresiones",
  clicks: "clics",
  inquiries: "consultas",
} as const;
export type Base = keyof typeof bases;
export type Metric = keyof typeof metrics;
export const metricNames = Object.keys(metrics) as Metric[];
/** The ones every network shows first: an empty form asks for these, the rest stay folded. */
export const mainMetrics: readonly Metric[] = ["views", "likes", "comments", "saves", "shares"];
const decimals: readonly Metric[] = ["averageSeconds", "costPerCustomer"];
export const percentages: readonly Metric[] = ["initialRetention", "completion", "ctr", "conversion"];
/** The percentages whose base has to be told. Retention and completion are always over the views. */
export const basedMetrics = ["ctr", "conversion"] as const satisfies readonly Metric[];
export type BasedMetric = (typeof basedMetrics)[number];
/** Counts within the reported total. A missing category is unknown, never the complement of the other. */
export type CommentKind = "spontaneous" | "prompted";
export const commentKinds: Record<CommentKind, string> = {
  spontaneous: "Comentarios espontáneos",
  prompted: "Respuestas a una consigna",
};
export const commentNames = Object.keys(commentKinds) as CommentKind[];
export type Outcome = Partial<Record<Exclude<ContextField, "platform" | "source" | "distribution">, string>> &
  Partial<Record<Metric, number>> & {
    platform?: keyof typeof platforms;
    source?: keyof typeof sources;
    distribution?: keyof typeof distributions;
    bases?: Partial<Record<BasedMetric, Base>>;
    unavailable?: Partial<Record<Metric, MissingReason>>;
    origins?: Partial<Record<OriginMetric, Origin>>;
    commentBreakdown?: Partial<Record<CommentKind, number>>;
    currency?: string;
    retentionBySecond?: (number | null)[];
  };
/**
 * `job` is the request whose reading of a screenshot the person confirmed, and `captures` the files the numbers were
 * read in. `corrects` is the revision this one replaces: the same measurement, with other numbers or another day.
 */
export type Revision = {
  revision: number;
  savedAt: string;
  values: Outcome;
  job?: string;
  captures?: string[];
  corrects?: number;
};
export type Results = {
  truncated?: boolean;
  history: Revision[];
  comparable: (Revision & { vid: string; title: string })[];
};

const percent = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
const validDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

const isIn = (options: object, value: unknown) => typeof value === "string" && Object.hasOwn(options, value);

/** The base of a percentage in this observation, or undefined when nobody told it. */
export function baseOf(data: Outcome, metric: Metric): Base | undefined {
  if (metric === "initialRetention" || metric === "completion") return "views";
  return metric === "ctr" || metric === "conversion" ? data.bases?.[metric] : undefined;
}

function problemOfBases(data: Outcome): string | null {
  if (data.bases !== undefined) {
    if (!data.bases || typeof data.bases !== "object") return "Revisá sobre qué se calcula cada porcentaje.";
    for (const [key, base] of Object.entries(data.bases))
      if (!basedMetrics.some((name) => name === key && data[name] !== undefined) || !isIn(bases, base))
        return "Revisá sobre qué se calcula cada porcentaje.";
  }
  for (const key of percentages) {
    const base = baseOf(data, key);
    if (data[key] === undefined || !base || base === "impressions" || base === "clicks") continue;
    if (data[base] === 0)
      return metrics[key] + " no puede calcularse sobre cero " + bases[base] + ". Dejalo vacío o marcá por qué falta.";
  }
  return null;
}

function problemOfMissing(data: Outcome): string | null {
  if (data.unavailable === undefined) return null;
  if (!data.unavailable || typeof data.unavailable !== "object") return "Revisá los números que faltan.";
  for (const [key, reason] of Object.entries(data.unavailable)) {
    if (!isIn(metrics, key) || !isIn(missingReasons, reason)) return "Revisá los números que faltan.";
    if (data[key as Metric] !== undefined)
      return metrics[key as Metric] + " tiene un número y también un motivo para no tenerlo. Dejá uno de los dos.";
  }
  return null;
}

function problemOfOrigins(data: Outcome): string | null {
  const wrong = "Revisá de dónde vinieron las consultas o las conversiones.";
  if (data.origins === undefined) return null;
  if (!data.origins || typeof data.origins !== "object" || Array.isArray(data.origins)) return wrong;
  for (const [key, origin] of Object.entries(data.origins)) {
    const metric = originMetrics.find((name) => name === key);
    if (!metric || !origin || typeof origin !== "object") return wrong;
    const { kind, reference, count, ...unknown } = origin;
    if (Object.keys(unknown).length) return wrong;
    const name = metrics[metric];
    if (!data[metric]) return `${name}: anotá cuántas hubo antes de decir de dónde vinieron.`;
    if (!isIn(originKinds, kind)) return `${name}: elegí cómo sabés que vinieron de este video.`;
    if (typeof reference !== "string" || !reference.trim())
      return `${name}: falta la referencia que lo prueba, por ejemplo el enlace o el código.`;
    const problem = tooLong(reference, 200, `La referencia de «${name}»`);
    if (problem) return problem;
    if (!Number.isSafeInteger(count) || count < 1 || count > data[metric])
      return `${name}: las que tienen origen van de 1 a ${data[metric]}.`;
  }
  return null;
}

/**
 * How many of them came from this video for sure, or undefined when nobody can tell. None is known without an origin.
 */
export function attributedTo(data: Outcome, metric: OriginMetric): number | undefined {
  return data[metric] ? data.origins?.[metric]?.count : data[metric];
}

function problemOfComments({ comments, commentBreakdown }: Outcome): string | null {
  if (commentBreakdown === undefined) return null;
  if (comments === undefined) return "Anotá el total de comentarios antes de clasificarlos.";
  if (
    !commentBreakdown ||
    typeof commentBreakdown !== "object" ||
    Array.isArray(commentBreakdown) ||
    !Object.keys(commentBreakdown).length ||
    Object.entries(commentBreakdown).some(
      ([key, count]) => !isIn(commentKinds, key) || !Number.isSafeInteger(count) || count < 0,
    )
  )
    return "Revisá los comentarios. Usá cantidades enteras y no negativas.";
  if ((commentBreakdown.spontaneous ?? 0) + (commentBreakdown.prompted ?? 0) > comments)
    return "Los comentarios clasificados superan el total. Contá cada comentario una sola vez.";
  return null;
}

/** Use the same limits before sending a form and before committing an API write. */
export function validateOutcome(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "Revisá los datos de la medición.";
  const data = value as Outcome;
  const allowed = new Set<string>([
    ...contextNames,
    ...metricNames,
    "currency",
    "retentionBySecond",
    "bases",
    "unavailable",
    "origins",
    "commentBreakdown",
  ]);
  if (Object.keys(data).some((key) => !allowed.has(key))) return "Hay campos de medición desconocidos.";
  for (const key of contextNames) {
    const text = data[key];
    if (text === undefined) continue;
    if (typeof text !== "string" || !text.trim()) return "Revisá " + contextFields[key] + ".";
    const problem = tooLong(text, key === "publication" ? 300 : 100, contextFields[key]);
    if (problem) return problem;
  }
  if (
    (data.platform !== undefined && !isIn(platforms, data.platform)) ||
    (data.source !== undefined && !isIn(sources, data.source)) ||
    (data.distribution !== undefined && !isIn(distributions, data.distribution))
  )
    return "Elegí la red, la distribución y de dónde salen los números entre las opciones.";
  for (const key of dayNames)
    if (data[key] && !validDay(data[key])) return "Revisá la fecha de «" + contextFields[key] + "».";
  if (data.publishedTime !== undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(data.publishedTime))
    return "Revisá la hora de publicación. Usá HH:mm en el horario de la cuenta.";
  const { from, to, publishedAt, capturedAt } = data;
  if (from && to && to < from) return "Revisá el inicio y el fin del período.";
  if (capturedAt && [publishedAt, from, to].some((day) => day && day > capturedAt))
    return "Los números se leyeron antes de la publicación o del período que cubren. Revisá las fechas.";
  for (const key of metricNames) {
    const number = data[key];
    if (number === undefined) continue;
    if (
      typeof number !== "number" ||
      !Number.isFinite(number) ||
      number < 0 ||
      (percentages.includes(key) ? number > 100 : !decimals.includes(key) && !Number.isSafeInteger(number))
    )
      return "Revisá " + metrics[key] + ". Usá porcentajes entre 0 y 100, cantidades enteras y valores no negativos.";
  }
  if (data.costPerCustomer !== undefined || data.currency !== undefined) {
    if (data.costPerCustomer === undefined || typeof data.currency !== "string" || !/^[A-Z]{3}$/.test(data.currency))
      return "Ingresá el costo y su moneda de tres letras, por ejemplo ARS.";
  }
  const curve = data.retentionBySecond;
  if (
    curve !== undefined &&
    (!Array.isArray(curve) ||
      curve.length > 3600 ||
      !curve.some(percent) ||
      curve.some((point) => point !== null && !percent(point)))
  )
    return "Revisá la retención. Usá hasta 3600 porcentajes entre 0 y 100 o un guion para un segundo sin dato.";
  const problem = problemOfBases(data) ?? problemOfMissing(data) ?? problemOfOrigins(data) ?? problemOfComments(data);
  if (problem) return problem;
  if (data.unavailable && Object.keys(data.unavailable).length) return null;
  if (!curve && !metricNames.some((key) => data[key] !== undefined)) return "Ingresá al menos un número.";
  return null;
}

const windowNames = [
  "platform",
  "account",
  "publication",
  "publishedAt",
  "publishedTime",
  "from",
  "to",
  "capturedAt",
  "distribution",
] as const;

/** What a link carries to tell who shared it, not what it points to. */
const sharingNotes = /^(utm_.*|igsh|igshid|fbclid|si|_r|_t|is_from_webapp|sender_device|feature)$/;

/** An account with or without its @, and a link shared from the phone or copied from the computer, are the same. */
function plain(key: ContextField, text: string | undefined) {
  if (key === "account") return text?.replace(/^@/, "").toLowerCase();
  if (key !== "publication" || !text || !URL.canParse(text)) return text;
  const { hostname, pathname, searchParams } = new URL(text);
  const kept = [...searchParams].filter(([name]) => !sharingNotes.test(name)).map((pair) => pair.join("="));
  return hostname.replace(/^(www|m)\./, "") + pathname.replace(/\/+$/, "") + "?" + kept.join("&");
}
/** Whether both say the same there, however it was written. */
export const sameContext = (key: ContextField, first: Outcome, second: Outcome) =>
  plain(key, first[key]) === plain(key, second[key]);

/** True when both read the same publication over the same days: one can only repeat or correct the other. */
export const sameWindow = (first: Outcome, second: Outcome) =>
  windowNames.every((key) => sameContext(key, first, second));

/** True when a later save tells the same measurement again: the earlier one is not another moment of the video. */
export const replaces = (later: Revision, earlier: Revision) =>
  later.revision > earlier.revision &&
  (later.corrects === earlier.revision || sameWindow(later.values, earlier.values));

/**
 * When a measurement was saved for the first time. Correcting it later does not make it a measurement of another day, nor
 * of another file.
 *
 * @param history every save, the last one first.
 */
export function firstSavedAt(history: readonly Revision[], entry: Revision): string {
  const before = history.find(
    (earlier) =>
      earlier.revision < entry.revision &&
      (entry.corrects === earlier.revision || (!!entry.values.capturedAt && sameWindow(entry.values, earlier.values))),
  );
  return before ? firstSavedAt(history, before) : entry.savedAt;
}

/** The last measurement that was read in these same files, if somebody already confirmed one. */
export const readBefore = (history: readonly Revision[], captures: readonly string[] | undefined) =>
  captures?.length ? history.find((entry) => captures.every((id) => entry.captures?.includes(id))) : undefined;

/** The same text for the same content, whatever the order it was written in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join() + "]";
  if (!value || typeof value !== "object") return JSON.stringify(value);
  const entries = Object.entries(value).filter(([, item]) => item !== undefined);
  const written = new Map(entries.map(([key, item]) => [key, JSON.stringify(key) + ":" + canonical(item)]));
  const keys = [...written.keys()];
  // oxlint-disable-next-line unicorn/no-array-sort -- a copy of its own; ES2022 has no toSorted
  keys.sort();
  return "{" + keys.map((key) => written.get(key)).join() + "}";
}
export const sameOutcome = (first: Outcome, second: Outcome) => canonical(first) === canonical(second);

const DAY = 24 * 60 * 60 * 1000;
/** Days since it was published until the numbers were read, or undefined when a date is missing. */
export function daysLive({ publishedAt, capturedAt }: Outcome) {
  return publishedAt && capturedAt ? Math.round((Date.parse(capturedAt) - Date.parse(publishedAt)) / DAY) : undefined;
}

/** The publication and what goes with it, from what tells the most apart to what depends on it. */
export const publicationContext = [...publicationNames, "distribution", "campaign", "audience"] as const;

/**
 * What goes from one measurement to the next: the publication, never its numbers nor its dates of reading. When `read`
 * names another network, account or link, what comes after it belongs to the other publication and does not go.
 */
export function publicationOf(values: Outcome | undefined, read: Outcome = {}): Outcome {
  const other = (["platform", "account", "publication", "publishedAt", "publishedTime"] as const).find(
    (key) => values?.[key] && read[key] !== undefined && !sameContext(key, values, read),
  );
  const kept = other ? publicationContext.slice(0, publicationContext.indexOf(other)) : publicationContext;
  return Object.fromEntries(kept.flatMap((key) => (values?.[key] === undefined ? [] : [[key, values[key]]])));
}

/**
 * What a new reading leaves in the form. On the same publication and days it completes what was known: what it does not
 * show stays, and a number replaces the reason why it was missing (and the other way round). Over other days only the
 * publication stays, so no number passes for one read today.
 */
export function withReading(known: Outcome | undefined, read: Outcome): Outcome {
  const started: Outcome = { ...publicationOf(known, read), ...read };
  if (!known || !sameWindow(known, started)) return started;
  const joined: Outcome = { ...known, ...read };
  const unavailable = { ...known.unavailable, ...read.unavailable };
  for (const key of metricNames) {
    if (read[key] !== undefined) delete unavailable[key];
    else if (read.unavailable?.[key]) delete joined[key];
  }
  if (!read.commentBreakdown && joined.comments !== known.comments) delete joined.commentBreakdown;
  const told = { ...known.bases, ...read.bases };
  for (const key of basedMetrics) if (joined[key] === undefined) delete told[key];
  const origins = { ...known.origins, ...read.origins };
  for (const key of originMetrics) if ((joined[key] ?? 0) < (origins[key]?.count ?? 0)) delete origins[key];
  delete joined.origins;
  if (Object.keys(origins).length) joined.origins = origins;
  delete joined.unavailable;
  delete joined.bases;
  if (Object.keys(unavailable).length) joined.unavailable = unavailable;
  if (Object.keys(told).length) joined.bases = told;
  return joined;
}
