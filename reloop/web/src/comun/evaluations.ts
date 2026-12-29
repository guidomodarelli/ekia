/**
 * What can be learned from one measured video, and what to try next. Each finding keeps apart what was measured, what
 * can be said with that, what else could explain it and one thing to change. It is one video: it helps to choose the
 * next test and never changes a rule or a profile. What is not known is a finding too, not a guess.
 */
import type { Forecast } from "./forecasts.ts";
import { ofAnotherCut, type Moment, type Reading, type VideoMoments } from "./moments.ts";
import {
  distributions,
  metrics,
  percentages,
  platforms,
  sameContext,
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

export const topics = {
  opening: "Inicio",
  development: "Desarrollo",
  reach: "Contra tus videos",
  sales: "Ventas",
} as const;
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
  missing: string[];
}

const sourceFields = [
  "platform",
  "account",
  "publication",
  "distribution",
  "publishedAt",
  "publishedTime",
  "firstFrame",
  "audience",
  "campaign",
  "from",
  "to",
  "capturedAt",
  "source",
] as const satisfies readonly (keyof Outcome)[];

export interface Evaluation {
  /** The measurement it reads. */
  revision: number;
  /** Which publication it is, over which days and who read it. */
  source: Partial<Pick<Outcome, (typeof sourceFields)[number]>>;
  /** What was expected of this file before its numbers, or null when nobody wrote it down in time. */
  prediction: Pick<Forecast, "id" | "at" | "hypothesis" | "risk" | "reading"> | null;
  /** How far one video goes. */
  scope: string;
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

const ONE_VIDEO =
  "Es un solo video: sirve para elegir qué probar, no para cambiar tus reglas. Para hablar de un patrón hace falta que se " +
  "repita en videos comparables y que alguien lo revise.";

/** The second the networks call «the start». */
const OPENING_SECOND = 3;
const decimal = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
const show = (metric: Metric, value: number) => `${decimal.format(value)}${percentages.includes(metric) ? " %" : ""}`;
const videosText = (count: number) => (count === 1 ? "1 video comparable" : `${count} videos comparables`);

/** Only values outside the observed range distinguish a video from the comparison group. */
const against = ({ value, lowest, highest }: ReferenceMetric): FindingResult =>
  value > highest ? "favorable" : value < lowest ? "unfavorable" : "even";
const USUAL = "Está dentro de lo habitual.";
const besides = ({ median, metric, lowest, highest, videos }: ReferenceMetric) =>
  `La mediana de ${videosText(videos)} es ${show(metric, median)}, entre ${show(metric, lowest)} y ${show(metric, highest)}.`;

export interface Evidence {
  measurement: Revision;
  /** Date of the original measurement, retained across corrections. */
  firstSavedAt: string;
  reference: Reference;
  /** The last forecast written before the numbers, of the file that is there now. */
  prediction: Forecast | null;
  /** The phrases of that forecast. Without one, those of the last analysis. */
  moments: VideoMoments;
  otherCuts: OtherCut[];
}

type Judged = Omit<Finding, "before">;

const OTHER_FILE = "El archivo cambió y estos números pueden ser del anterior.";
const OLD_FORECAST =
  "El archivo cambió. Registrá una previsión para este corte y verificá que tenga su propia medición.";

interface Drop {
  from: Reading;
  to: Reading;
  points: number;
}
/** The steepest stretch between two measured seconds once the opening is over. The first one, when several are. */
function steepestAfterOpening(curve: Outcome["retentionBySecond"]): Drop | null {
  const readings = (curve ?? []).flatMap((value, index) =>
    value === null || index + 1 < OPENING_SECOND ? [] : [{ second: index + 1, value }],
  );
  let steepest: Drop | null = null;
  for (const [index, to] of readings.entries()) {
    const from = readings[index - 1];
    if (from && from.value - to.value > (steepest?.points ?? 0)) steepest = { from, to, points: from.value - to.value };
  }
  return steepest;
}
const saidIn = ({ heard }: Moment, { from, to }: Drop) => !!heard && heard.start < to.second && heard.end > from.second;

/** What was being said there. With more than one phrase, the drop is of none of them. */
function dropText(drop: Drop, moments: readonly Moment[]): string {
  const said = moments.filter((moment) => saidIn(moment, drop));
  const where =
    said.length === 1
      ? ` Ahí se dice «${said[0]!.text.replace(/\.$/, "")}».`
      : said.length
        ? ` Ahí se dicen ${said.length} frases y no se sabe en cuál se fueron.`
        : "";
  const points = `${decimal.format(drop.points)} ${decimal.format(drop.points) === "1" ? "punto" : "puntos"}`;
  return `La mayor caída medida después del inicio es de ${points}, del segundo ${drop.from.second} al ${drop.to.second}.${where}`;
}

function developmentOf({ measurement: { values }, reference, moments }: Evidence, otherFile: boolean): Judged {
  const compared = reference.metrics.find(({ metric }) => metric === "completion");
  const curve = values.retentionBySecond ?? [];
  const drop = otherFile ? null : steepestAfterOpening(curve);
  const shared = {
    topic: "development" as const,
    explanations: [
      "una idea repetida",
      "que la duda se resuelva demasiado pronto",
      "un plano largo",
      "el sonido",
      "a quién se lo mostró la red",
    ],
    experiment: {
      variable: "Solo el desarrollo: dejar la respuesta para más adelante.",
      control: "La misma apertura, cierre, duración y distribución.",
      signal: drop
        ? `Retención del segundo ${drop.from.second} al ${drop.to.second}, leída con los mismos días de publicado.`
        : "Finalización, leída con los mismos días de publicado.",
    },
  };
  if (otherFile)
    return {
      ...shared,
      result: "unknown",
      observation: OTHER_FILE,
      conclusion: "No se sabe en qué parte de este corte se fue la gente.",
    };
  const where = drop ? dropText(drop, moments.moments) : "";
  const finished =
    values.completion === undefined ? "" : `${metrics.completion}: ${show("completion", values.completion)}.`;
  if (compared) {
    const result = against(compared);
    const conclusion = {
      favorable: "Llegó al final más gente que en tus videos comparables.",
      unfavorable: "Llegó al final menos gente que en tus videos comparables.",
      even: USUAL,
      unknown: "",
    }[result];
    return {
      ...shared,
      result,
      observation: [`${show("completion", compared.value)} llegó al final.`, besides(compared), where]
        .filter(Boolean)
        .join(" "),
      conclusion,
    };
  }
  const seen = [finished, where].filter(Boolean).join(" ");
  return {
    ...shared,
    result: "unknown",
    observation:
      seen ||
      (values.averageSeconds === undefined
        ? "No hay datos de lo que pasó después del inicio."
        : `Solo está el tiempo medio: ${decimal.format(values.averageSeconds)} s.`),
    conclusion: seen
      ? `Sin ${MIN_COMPARABLE} videos comparables que tengan la finalización no se sabe si es mucho o poco.`
      : "No se sabe en qué parte se fue la gente.",
  };
}

function openingOf({ measurement: { values }, reference }: Evidence, otherFile: boolean): Judged {
  const curve = values.retentionBySecond ?? [];
  const early = values.initialRetention ?? curve[OPENING_SECOND - 1] ?? undefined;
  const compared = reference.metrics.find(({ metric }) => metric === "initialRetention");
  const shared = {
    topic: "opening" as const,
    explanations: [
      "la primera imagen",
      "una entrada lenta",
      "el sonido",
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
  if (otherFile)
    return {
      ...shared,
      result: "unknown",
      observation: OTHER_FILE,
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
      even: USUAL,
      unknown: "",
    }[result];
    return { ...shared, result, observation: `${seen} ${besides(compared)}`, conclusion };
  }
  return {
    ...shared,
    result: "unknown",
    observation: seen,
    conclusion: `Sin ${MIN_COMPARABLE} videos comparables que tengan ese dato no se sabe si es mucho o poco.`,
  };
}

function reachOf({ measurement: { values }, reference }: Evidence, otherFile: boolean): Judged {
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
  if (otherFile)
    return {
      ...shared,
      result: "unknown",
      observation: OTHER_FILE,
      conclusion: "No se puede comparar el alcance de este corte.",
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
  const conclusion = {
    favorable: "Superó tu referencia.",
    unfavorable: "Quedó por debajo de tu referencia.",
    even: USUAL,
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

function salesOf({ measurement: { values }, reference: { sales } }: Evidence, otherFile: boolean): Judged | null {
  if (!sales) return null;
  const interest = (["views", "saves", "comments"] as const).flatMap((metric) =>
    values[metric] ? [`${show(metric, values[metric])} ${metrics[metric].toLowerCase()}`] : [],
  );
  const seen = interest.length ? `Tuvo ${interest.join(", ")}. ` : "";
  const arrived = (["inquiries", "conversions"] as const).flatMap((metric) =>
    values[metric] === undefined ? [] : [`${metrics[metric]}: ${show(metric, values[metric])}.`],
  );
  const untold = (["inquiries", "conversions"] as const).filter((metric) => values[metric] === undefined);
  const nobody = untold.length
    ? `No trajo ${untold[0] === "inquiries" ? "conversiones. Falta anotar las consultas" : "consultas. Falta anotar las conversiones"}.`
    : "No trajo consultas ni conversiones.";
  const said: Record<NonNullable<typeof sales>, Pick<Finding, "result" | "conclusion">> = {
    met: { result: "favorable", conclusion: "Trajo gente con origen comprobable, más allá de cuántos lo vieron." },
    none: { result: "unfavorable", conclusion: nobody },
    unattributed: {
      result: "unknown",
      conclusion: "No se sabe si vinieron de este video. Que hayan llegado después de publicarlo no lo prueba.",
    },
    unmeasured: { result: "unknown", conclusion: "Falta anotar si trajo consultas o ventas." },
  };
  return {
    topic: "sales",
    ...(otherFile
      ? {
          result: "unknown" as const,
          observation: OTHER_FILE,
          conclusion: "No se sabe si las consultas o ventas corresponden a este corte.",
        }
      : { ...said[sales], observation: `${seen}${arrived.join(" ") || "No hay consultas ni conversiones anotadas."}` }),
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
function checked(
  { topic, result }: Judged,
  { prediction, moments: { moments }, measurement }: Evidence,
): Finding["before"] {
  if (!prediction || result === "even" || result === "unknown") return null;
  const feared = moments.filter(
    ({ heard, risks }) =>
      heard &&
      (heard.start < OPENING_SECOND ? "opening" : "development") === topic &&
      risks.some(({ by }) => by === "forecast"),
  );
  if (topic === "development" && result === "unfavorable" && feared.length) {
    const drop = steepestAfterOpening(measurement.values.retentionBySecond);
    if (!drop) return null;
    const said = moments.filter((moment) => saidIn(moment, drop));
    const only = said[0];
    if (said.length !== 1 || !only?.heard || !feared.includes(only)) return null;
    if (only.heard.start > drop.from.second || only.heard.end < drop.to.second) return null;
  }
  if (feared.length) return result === "unfavorable" ? "right" : "wrong";
  if (!prediction.reading || prediction.reading.decision === "pending") return null;
  return isApproved(prediction.reading.decision) === (result === "favorable") ? "right" : "wrong";
}

const ORDER: readonly FindingResult[] = ["unfavorable", "favorable", "even", "unknown"];
export function evaluationOf(evidence: Evidence): Evaluation {
  const { measurement, reference, prediction, otherCuts } = evidence;
  const { values } = measurement;
  const otherFile = ofAnotherCut(evidence.moments, { savedAt: evidence.firstSavedAt, capturedAt: values.capturedAt });
  const judged = [openingOf, developmentOf, reachOf, salesOf].flatMap((assess) => assess(evidence, otherFile) ?? []);
  const findings = judged.map((one): Finding => ({
    ...one,
    observation: evidence.moments.replaced ? OLD_FORECAST : one.observation,
    before: checked(one, evidence),
  }));
  return {
    revision: measurement.revision,
    source: Object.fromEntries(sourceFields.flatMap((key) => (values[key] ? [[key, values[key]]] : []))),
    prediction: prediction && {
      id: prediction.id,
      at: prediction.at,
      hypothesis: prediction.hypothesis,
      ...(prediction.risk ? { risk: prediction.risk } : {}),
      reading: prediction.reading,
    },
    scope: ONE_VIDEO,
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
/** Differences are directional, from this video to the other one. Unknown factors cannot count as changes. */
export function changesBetween(own: PublishedCut, other: PublishedCut): Pick<OtherCut, "changed" | "missing"> {
  const changed: string[] = [];
  const missing: string[] = [];
  if (own.forecast.hook !== other.forecast.hook) changed.push("la apertura");
  if (JSON.stringify(own.forecast.lines) !== JSON.stringify(other.forecast.lines)) changed.push("el desarrollo");
  if (own.forecast.closing !== other.forecast.closing) changed.push("el cierre");
  if (!own.seconds || !other.seconds) missing.push("la duración");
  else if (Math.round(own.seconds) !== Math.round(other.seconds)) changed.push("la duración");
  for (const [key, label] of [
    ["platform", "la red"],
    ["account", "la cuenta"],
    ["distribution", "la distribución"],
    ["publishedAt", "el día de publicación"],
    ["publishedTime", "la hora de publicación"],
    ["firstFrame", "la primera imagen"],
    ["audience", "la audiencia"],
    ["campaign", "la campaña"],
  ] as const) {
    if (!own.values[key] || !other.values[key]) missing.push(label);
    else if (!sameContext(key, own.values, other.values)) {
      const display = (values: Outcome) => {
        if (key === "platform" && values.platform) return platforms[values.platform];
        if (key === "distribution" && values.distribution) return distributions[values.distribution];
        return values[key];
      };
      changed.push(`${label} (${display(own.values)} → ${display(other.values)})`);
    }
  }
  return { changed, missing };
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
