/** The numbers of a version, counted over its own text (`comun/version-figures.ts`). */
import { countSpokenWords } from "../../comun/spoken-text.ts";
import type { DocumentKind, RevisionContent } from "../../comun/revisions.ts";
import type { VersionFigures } from "../../comun/version-figures.ts";
import type { Bindings } from "../env.ts";
import { measuredPace } from "./speaking-pace.ts";
import type { Script } from "./preproduction.ts";
import { countWords, isShortText, readingSeconds } from "./short-text.ts";
import { checkedSignalsOf } from "./script-signals.ts";
import { changesSince, listVerdicts, versionsOf } from "./script-verdicts.ts";

export async function figuresOf(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  content: RevisionContent,
  revision?: number,
): Promise<VersionFigures> {
  if (kind === "ideas") return { words: countWords(content.body), seconds: null, reading: null, signals: null };
  const script = { ...content, id } as unknown as Script;
  const phrases = [script.ganchos[0].dice, ...script.partes.map(({ texto }) => texto), script.cierre];
  const shortText = isShortText(script.forma);
  const count = shortText ? countWords : countSpokenWords;
  const words = phrases.reduce((total, phrase) => total + count(phrase), 0);
  const [versions, verdicts, pace] = await Promise.all([versionsOf(script), listVerdicts(env, id), measuredPace(env)]);
  const [first] = versions;
  // A newer reading of identical words may belong to a different audience or source.
  const verdict = verdicts
    .sort((a, b) => b.revision - a.revision)
    .find(
      (known) =>
        (revision === undefined || known.revision === revision) &&
        known.versions.some(
          (read) =>
            read.id === first!.id &&
            !changesSince(known, read, first!, script, revision === undefined ? pace : (known.pace ?? pace)).length,
        ),
    );
  const signals = await checkedSignalsOf(env, id, first!, versions);
  return {
    words,
    seconds: shortText ? readingSeconds(phrases) : words / pace,
    reading: verdict
      ? {
          at: verdict.at,
          decision: verdict.decision,
          score: verdict.score,
          rubric: verdict.rubric,
          pace: verdict.pace,
          audience: verdict.basis?.audience ?? null,
        }
      : null,
    signals: signals?.length ?? null,
  };
}
