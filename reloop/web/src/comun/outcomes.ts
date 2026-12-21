/** Manual observations for one publishing window, with no implied attribution. */
export const metrics = {
  initialRetention: "Retención a los 3 s (%)",
  averageSeconds: "Tiempo medio (s)",
  completion: "Finalización (%)",
  shares: "Compartidos",
  inquiries: "Consultas",
  ctr: "CTR (%)",
  conversion: "Conversión (%)",
  costPerCustomer: "Costo por cliente",
} as const;
export const contextFields = { campaign: "Campaña", audience: "Audiencia", from: "Desde", to: "Hasta" } as const;
export const metricNames = Object.keys(metrics) as (keyof typeof metrics)[];
export const contextNames = Object.keys(contextFields) as (keyof typeof contextFields)[];
export type Outcome = Record<keyof typeof contextFields, string> &
  Partial<Record<keyof typeof metrics, number>> & {
    currency?: string;
    retentionBySecond?: (number | null)[];
  };
export type Revision = { revision: number; savedAt: string; values: Outcome };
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
    if (typeof data[key] !== "string" || !data[key].trim() || data[key].length > 100)
      return "Completá " + contextFields[key] + " (hasta 100 caracteres).";
  }
  if (!validDay(data.from) || !validDay(data.to) || data.to < data.from)
    return "Revisá el inicio y el fin del período.";
  for (const key of metricNames) {
    const number = data[key];
    if (number === undefined) continue;
    if (
      typeof number !== "number" ||
      !Number.isFinite(number) ||
      number < 0 ||
      (key === "shares" || key === "inquiries"
        ? !Number.isSafeInteger(number)
        : key !== "averageSeconds" && key !== "costPerCustomer" && !percent(number))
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
  if (!curve && !metricNames.some((key) => data[key] !== undefined)) return "Ingresá al menos una medición.";
  return null;
}
