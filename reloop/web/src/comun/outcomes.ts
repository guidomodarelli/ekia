/** What the person knows about a published video. Every field is optional, with at least one measurement. */
import { tooLong } from "./length-limits.ts";
export const metrics = {
  views: "Reproducciones",
  likes: "Me gusta",
  comments: "Comentarios",
  saves: "Guardados",
  shares: "Compartidos",
  reach: "Cuentas alcanzadas",
  follows: "Seguidores nuevos",
  averageSeconds: "Tiempo medio (s)",
  initialRetention: "Retención a los 3 s (%)",
  completion: "Finalización (%)",
  inquiries: "Consultas",
  ctr: "CTR (%)",
  conversion: "Conversión (%)",
  costPerCustomer: "Costo por cliente",
} as const;
export const contextFields = { campaign: "Campaña", audience: "Audiencia", from: "Desde", to: "Hasta" } as const;
export type ContextField = keyof typeof contextFields;
export const contextNames = Object.keys(contextFields) as ContextField[];
export type Metric = keyof typeof metrics;
export const metricNames = Object.keys(metrics) as Metric[];
/** The ones every network shows first: an empty form asks for these, the rest stay folded. */
export const mainMetrics: readonly Metric[] = ["views", "likes", "comments", "saves", "shares"];
const decimals: readonly Metric[] = ["averageSeconds", "costPerCustomer"];
const percentages: readonly Metric[] = ["initialRetention", "completion", "ctr", "conversion"];
export type Outcome = Partial<Record<ContextField, string>> &
  Partial<Record<Metric, number>> & {
    currency?: string;
    retentionBySecond?: (number | null)[];
  };
/** `job` is the request whose reading of a screenshot the person confirmed. */
export type Revision = { revision: number; savedAt: string; values: Outcome; job?: string };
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

/** Use the same limits before sending a form and before committing an API write. */
export function validateOutcome(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "Revisá los datos de la medición.";
  const data = value as Outcome;
  const allowed = new Set<string>([...contextNames, ...metricNames, "currency", "retentionBySecond"]);
  if (Object.keys(data).some((key) => !allowed.has(key))) return "Hay campos de medición desconocidos.";
  for (const key of contextNames) {
    const text = data[key];
    if (text === undefined) continue;
    if (typeof text !== "string" || !text.trim()) return "Revisá " + contextFields[key] + ".";
    const problem = tooLong(text, 100, contextFields[key]);
    if (problem) return problem;
  }
  const { from, to } = data;
  if ((from && !validDay(from)) || (to && !validDay(to)) || (from && to && to < from))
    return "Revisá el inicio y el fin del período.";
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
  if (!curve && !metricNames.some((key) => data[key] !== undefined)) return "Ingresá al menos un número.";
  return null;
}
