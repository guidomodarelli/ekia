/** Only the shareable fields of a passage may reach the history or a forecast. */
import { visibleText } from "./document-text.ts";
import { isShortText } from "./short-text.ts";
import { readingOf, wordRanges } from "../../comun/document-selection.ts";
import { passageOf, CHANGES, MODES, type InterestPoint } from "../../comun/script-interest.ts";
import { alternateClosingNumber } from "../../comun/script-review.ts";
import { OBSERVATION_FIELDS, type ScriptVersion } from "../../comun/script-verdicts.ts";
import { fail, isPlainObject } from "../http.ts";

const normalized = (value: string) => visibleText(value).replace(/\s+/g, " ").toLocaleLowerCase("es");

/** Check that the citation belongs to the indicated text, card or shot of the saved revision. */
export function hasPassage(
  content: Record<string, unknown>,
  point: Pick<InterestPoint, "at" | "opening" | "field" | "quote">,
) {
  if (point.at === "D" && !isShortText(typeof content.forma === "string" ? content.forma : undefined)) return false;
  const citation = normalized(point.quote);
  return passageOf(content, point).some(
    (words) => wordRanges(readingOf("plain", normalized(words)), citation).length > 0,
  );
}

const MAX_POINTS = 300;
const MAX_TEXT = 2000;
const invalid = () => fail(400, "Revisá el origen, la apertura y la frase del mapa de interés.");
function text(value: unknown): string {
  return typeof value === "string" && value.trim() && value.length <= MAX_TEXT ? value : invalid();
}

export function checkedInterest(
  sent: Record<string, unknown>,
  versions: readonly ScriptVersion[],
  content: Record<string, unknown>,
) {
  const raw = sent.interest ?? [];
  if (!Array.isArray(raw) || raw.length > MAX_POINTS) return invalid();
  const interest = raw.map((value: unknown): InterestPoint => {
    if (!isPlainObject(value)) return invalid();
    const { at, source, opening, mode, group, synthetic } = value;
    const field = OBSERVATION_FIELDS.find((key) => key === value.field);
    const alternate = typeof at === "string" && alternateClosingNumber(at) !== undefined;
    if (!field || typeof at !== "string" || (!/^(G|B[1-9]\d*|C|D)$/.test(at) && !alternate)) return invalid();
    if (alternate && (source === "participant" || opening !== undefined)) return invalid();
    if (opening !== undefined && !versions.some((version) => version.opening === opening)) return invalid();
    if (at === "G" && opening === undefined) return invalid();
    const point = {
      at,
      field,
      quote: text(value.quote),
      reason: text(value.reason),
      ...(typeof opening === "number" ? { opening } : {}),
    };
    if (!hasPassage(content, point)) return invalid();
    if (source === "participant") {
      const exposure = Object.keys(MODES).find((key) => key === mode) as keyof typeof MODES | undefined;
      if (
        !exposure ||
        typeof opening !== "number" ||
        value.authorized !== true ||
        typeof synthetic !== "boolean" ||
        (group !== "target" && group !== "outside")
      )
        return invalid();
      return { ...point, opening, source, authorized: true, mode: exposure, synthetic, group };
    }
    if (source === "prediction" || source === "reported")
      return { ...point, source, fix: text(value.fix), effect: text(value.effect) };
    const change = Object.keys(CHANGES).find((key) => key === value.change) as keyof typeof CHANGES | undefined;
    if (source !== "progress" || !change) return invalid();
    return {
      ...point,
      source,
      change,
      ...(change === "none" ? { fix: text(value.fix) } : {}),
      ...(value.question === undefined ? {} : { question: text(value.question) }),
    };
  });
  return {
    ...(interest.length ? { interest } : {}),
    ...(sent.noRisk === undefined ? {} : { noRisk: text(sent.noRisk) }),
  };
}
