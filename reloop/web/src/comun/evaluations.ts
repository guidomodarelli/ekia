/**
 * What can be learned from one measured video, and what to try next. Each finding keeps apart what was measured, what
 * can be said with that, what else could explain it and one thing to change. It is one video: it helps to choose the
 * next test and never changes a rule or a profile. What is not known is a finding too, not a guess.
 */
import type { Forecast } from "./forecasts.ts";
import type { VideoMoments } from "./moments.ts";
import {
  distributions,
  metrics,
  percentages,
  platforms,
  type Metric,
  type Outcome,
  type Revision,
} from "./outcomes.ts";
import { MIN_COMPARABLE, type Reference, type ReferenceMetric } from "./references.ts";
import { isApproved } from "./script-verdicts.ts";

export const experimentLimit = 400;
export const experimentFields = {
  variable: "Qué cambiar",
  control: "Qué dejar igual",
  signal: "Qué mirar",
} as const;
export type Experiment = Record<keyof typeof experimentFields, string>;
export const experimentNames = Object.keys(experimentFields) as (keyof Experiment)[];

export const topics = { opening: "Inicio", reach: "Contra tus videos", sales: "Ventas" } as const;
export type Topic = keyof typeof topics;
/** `unknown` when what was measured does not answer it. */
export type FindingResult = "favorable" | "unfavorable" | "even" | "unknown";

export interface Finding {
  topic: Topic;
  result: FindingResult;
  /** What was measured, or what is not there. */
  observation: string;
  /** As far as that goes. */
  conclusion: string;
  /** What else could explain it. */
  explanations: string[];
  experiment: Experiment;
  /** What had been said of the script before its numbers, against what happened. Null when there is nothing to check. */
  before: "right" | "wrong" | null;
}

/** Another published cut of the same script, and everything that is not the same: with two, no effect can be told apart. */
export interface OtherCut {
  vid: string;
  title: string;
  changed: string[];
}

export interface Evaluation {
  /** The measurement it reads. */
  revision: number;
  source: Pick<Outcome, "platform" | "source" | "publishedAt" | "capturedAt">;
  /** How many comparable videos there are. */
  comparable: number;
  findings: Finding[];
  otherCuts: OtherCut[];
}

/** A test somebody chose, with what was known that day. It is written once. */
export interface SavedExperiment extends Experiment, Pick<Finding, "topic" | "result" | "observation" | "conclusion"> {
  id: string;
  at: string;
  revision: number;
  explanations: string[];
  /** The last forecast of that day, when there was one. */
  forecast: string | null;
}

export interface Evaluations {
  /** Null until the video has numbers. */
  evaluation: Evaluation | null;
  experiments: SavedExperiment[];
}
export type ExperimentRequest = Experiment & { revision: number; topic: Topic };

export const ONE_VIDEO =
  "Es un solo video: sirve para elegir qué probar, no para cambiar tus reglas. Para hablar de un patrón hace falta que se " +
  "repita en videos comparables y que alguien lo revise.";

/** The second the networks call «the start». */
const OPENING_SECOND = 3;
const decimal = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
const show = (metric: Metric, value: number) => `${decimal.format(value)}${percentages.includes(metric) ? " %" : ""}`;
const videosText = (count: number) => (count === 1 ? "1 video comparable" : `${count} videos comparables`);

const against = ({ value, median }: ReferenceMetric): FindingResult =>
  value > median ? "favorable" : value < median ? "unfavorable" : "even";
const besides = ({ median, metric, lowest, highest, videos }: ReferenceMetric) =>
  `La mediana de ${videosText(videos)} es ${show(metric, median)}, entre ${show(metric, lowest)} y ${show(metric, highest)}.`;
/** Half of any group is under its median: only leaving the group stands out. */
const usual = ({ value, lowest, highest }: ReferenceMetric) => value >= lowest && value <= highest;

export interface Evidence {
  measurement: Revision;
  reference: Reference;
  /** The last forecast written before the numbers, of the file that is there now. */
  prediction: Forecast | null;
  moments: VideoMoments;
  otherCuts: OtherCut[];
}

type Judged = Omit<Finding, "before">;

function openingOf({ measurement: { values }, reference, moments }: Evidence): Judged {
  const curve = values.retentionBySecond ?? [];
  const early = values.initialRetention ?? curve[OPENING_SECOND - 1] ?? undefined;
  const compared = reference.metrics.find(({ metric }) => metric === "initialRetention");
  const shared = {
    topic: "opening" as const,
    explanations: [
      "la primera imagen",
      "una entrada lenta o el sonido",
      "a quién se lo mostró la red",
      "que no se entienda qué propone",
    ],
    experiment: {
      variable: "Solo la apertura: mostrar el resultado en la primera frase.",
      control: "El mismo desarrollo, cierre, duración y primera imagen. Si cambia la imagen, anotalo.",
      signal: `Retención a los ${OPENING_SECOND} s, leída con los mismos días de publicado.`,
    },
  };
  const unproven = "La caída al inicio sigue sin comprobarse.";
  if (moments.replaced)
    return {
      ...shared,
      result: "unknown",
      observation: "El archivo cambió después de la previsión.",
      conclusion: `No se sabe si los números son de este corte. ${unproven}`,
    };
  if (early === undefined) {
    const first = curve.findIndex((value) => value !== null);
    const observation =
      first >= 0
        ? `La red mide la retención al segundo ${first + 1} (${show("initialRetention", curve[first]!)}), no al ${OPENING_SECOND}.`
        : values.averageSeconds === undefined
          ? "No hay datos de retención."
          : `Solo está el tiempo medio: ${decimal.format(values.averageSeconds)} s.`;
    return { ...shared, result: "unknown", observation, conclusion: unproven };
  }
  const seen = `Al segundo ${OPENING_SECOND} quedaba ${show("initialRetention", early)}.`;
  if (compared) {
    const result = against(compared);
    const conclusion = {
      favorable: "El inicio retuvo más que tus videos comparables.",
      unfavorable: "El inicio perdió más gente que tus videos comparables.",
      even: "El inicio retuvo lo mismo que tus videos comparables.",
      unknown: "",
    }[result];
    return { ...shared, result, observation: `${seen} ${besides(compared)}`, conclusion };
  }
  const last = curve.filter((value) => value !== null).at(-1);
  const lost = 100 - early;
  if (last !== undefined && curve.length > OPENING_SECOND && lost > 0 && lost >= early - last)
    return {
      ...shared,
      result: "unfavorable",
      observation: `${seen} En el resto se fueron ${decimal.format(Math.max(0, early - last))} de cada 100.`,
      conclusion: `La mayor pérdida del video fue en los primeros ${OPENING_SECOND} segundos.`,
    };
  return {
    ...shared,
    result: "unknown",
    observation: seen,
    conclusion: `Sin ${MIN_COMPARABLE} videos comparables que tengan ese dato no se sabe si es mucho o poco.`,
  };
}

function reachOf({ measurement: { values }, reference }: Evidence): Judged {
  const compared = (["views", "reach"] as const).flatMap(
    (name) => reference.metrics.find(({ metric }) => metric === name) ?? [],
  )[0];
  const shared = {
    topic: "reach" as const,
    explanations: ["el tema del momento", "el día y la hora", "a quién se lo mostró la red", "la primera imagen"],
    experiment: {
      variable: "Solo el tema, con la misma forma de abrir.",
      control: "La misma estructura, duración, distribución y horario.",
      signal: "Reproducciones con los mismos días de publicado, contra la mediana de tus comparables.",
    },
  };
  if (!compared) {
    const count = reference.videos.length;
    return {
      ...shared,
      result: "unknown",
      observation:
        values.views === undefined
          ? "Faltan las reproducciones."
          : `Tuvo ${show("views", values.views)} reproducciones.`,
      conclusion: reference.missing.length
        ? "Falta saber más de este video para compararlo."
        : `Todavía no se puede comparar: hay ${videosText(count)} y hacen falta ${MIN_COMPARABLE} con ese dato.`,
    };
  }
  const result = against(compared);
  const within = usual(compared) ? " Está dentro de lo habitual." : "";
  const conclusion = {
    favorable: `Superó tu referencia.${within}`,
    unfavorable: `Quedó por debajo de tu referencia.${within}`,
    even: "Quedó igual que tu referencia.",
    unknown: "",
  }[result];
  return {
    ...shared,
    result,
    observation: `${metrics[compared.metric]}: ${show(compared.metric, compared.value)}. ${besides(compared)}`,
    conclusion,
    experiment:
      result === "favorable"
        ? shared.experiment
        : {
            ...shared.experiment,
            variable: "Solo la apertura, con el mismo tema.",
            control: "El mismo desarrollo, duración, distribución y horario.",
          },
  };
}

function salesOf({ measurement: { values }, reference: { sales } }: Evidence): Judged | null {
  if (!sales) return null;
  const interest = (["views", "saves", "comments"] as const).flatMap((metric) =>
    values[metric] ? [`${show(metric, values[metric])} ${metrics[metric].toLowerCase()}`] : [],
  );
  const seen = interest.length ? `Tuvo ${interest.join(", ")}. ` : "";
  const arrived = (["inquiries", "conversions"] as const).flatMap((metric) =>
    values[metric] === undefined ? [] : [`${metrics[metric]}: ${show(metric, values[metric])}.`],
  );
  const said: Record<NonNullable<typeof sales>, Pick<Finding, "result" | "conclusion">> = {
    met: { result: "favorable", conclusion: "Trajo gente con origen comprobable, más allá de cuántos lo vieron." },
    none: { result: "unfavorable", conclusion: "Hubo gente que lo vio y nadie consultó ni compró." },
    unattributed: {
      result: "unknown",
      conclusion: "No se sabe si vinieron de este video. Que hayan llegado después de publicarlo no lo prueba.",
    },
    unmeasured: { result: "unknown", conclusion: "Falta anotar si trajo consultas o ventas." },
  };
  return {
    topic: "sales",
    ...said[sales],
    observation: `${seen}${arrived.join(" ") || "No hay consultas ni conversiones anotadas."}`,
    explanations: [
      "un pedido poco claro al final",
      "que lo vea gente que no compra",
      "la oferta o el precio",
      "la respuesta después de consultar",
    ],
    experiment: {
      variable: "Solo el pedido del cierre: uno, con una palabra propia de este video.",
      control: "La misma apertura, desarrollo, oferta y distribución.",
      signal: "Consultas que usan esa palabra.",
    },
  };
}

/** Whether what was said before the numbers saw this coming. An unread script or an unanswered question checks nothing. */
function checked({ topic, result }: Judged, { prediction, moments }: Evidence): Finding["before"] {
  if (!prediction || result === "even" || result === "unknown") return null;
  const feared =
    topic === "opening" &&
    moments.moments.some(
      ({ heard, risks }) => heard && heard.start < OPENING_SECOND && risks.some(({ by }) => by === "forecast"),
    );
  if (feared) return result === "unfavorable" ? "right" : "wrong";
  if (!prediction.reading || prediction.reading.decision === "pending") return null;
  return isApproved(prediction.reading.decision) === (result === "favorable") ? "right" : "wrong";
}

const ORDER: readonly FindingResult[] = ["unfavorable", "favorable", "even", "unknown"];
export function evaluationOf(evidence: Evidence): Evaluation {
  const { measurement, reference, otherCuts } = evidence;
  const { platform, source, publishedAt, capturedAt } = measurement.values;
  const judged = [openingOf(evidence), reachOf(evidence), salesOf(evidence)].flatMap((one) => (one ? [one] : []));
  const findings = judged.map((one): Finding => ({ ...one, before: checked(one, evidence) }));
  return {
    revision: measurement.revision,
    source: {
      ...(platform ? { platform } : {}),
      ...(source ? { source } : {}),
      ...(publishedAt ? { publishedAt } : {}),
      ...(capturedAt ? { capturedAt } : {}),
    },
    comparable: reference.videos.length,
    // what to work on first; each group keeps the order of the video
    findings: ORDER.flatMap((result) => findings.filter((finding) => finding.result === result)),
    otherCuts,
  };
}

export interface PublishedCut {
  values: Outcome;
  seconds?: number | undefined;
  forecast: Pick<Forecast, "opening" | "hook" | "lines" | "closing">;
}
/** What is not the same between two published cuts of a script. What nobody told may be another difference. */
export function changesBetween(own: PublishedCut, other: PublishedCut): string[] {
  const changes: string[] = [];
  if (own.forecast.hook !== other.forecast.hook) changes.push("la apertura");
  if (JSON.stringify(own.forecast.lines) !== JSON.stringify(other.forecast.lines)) changes.push("el desarrollo");
  if (own.forecast.closing !== other.forecast.closing) changes.push("el cierre");
  if (!own.seconds || !other.seconds || Math.round(own.seconds) !== Math.round(other.seconds))
    changes.push("la duración");
  const differs = (key: "platform" | "account" | "distribution" | "publishedAt") =>
    !own.values[key] || own.values[key] !== other.values[key];
  if (differs("platform"))
    changes.push(`la red (${other.values.platform ? platforms[other.values.platform] : "sin anotar"})`);
  if (differs("account")) changes.push("la cuenta");
  if (differs("distribution"))
    changes.push(
      `la distribución (${other.values.distribution ? distributions[other.values.distribution].toLowerCase() : "sin anotar"})`,
    );
  if (differs("publishedAt")) changes.push("el día de publicación");
  return changes;
}

/** What is wrong with a test somebody wrote, or null. */
export function experimentProblem(sent: Partial<Record<keyof Experiment, unknown>>): string | null {
  for (const name of experimentNames) {
    const value = sent[name];
    if (typeof value !== "string" || !value.trim()) return `Completá «${experimentFields[name]}».`;
    if (value.trim().length > experimentLimit)
      return `«${experimentFields[name]}» admite hasta ${experimentLimit} caracteres.`;
  }
  return null;
}
