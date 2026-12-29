/**
 * What a measured video teaches (`comun/evaluations.ts` says how) and the tests somebody chose from it:
 * `evaluations/<video>.json`, the last one first. The reading is made again each time; a test is written once. Nothing
 * here touches a script, a profile or a rule.
 */
import {
  changesBetween,
  evaluationOf,
  experimentProblem,
  topics,
  type Evaluation,
  type Evaluations,
  type Experiment,
  type OtherCut,
  type SavedExperiment,
} from "../../comun/evaluations.ts";
import { ofAnotherCut } from "../../comun/moments.ts";
import type { Forecast } from "../../comun/forecasts.ts";
import { firstSavedAt, type Outcome } from "../../comun/outcomes.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { cutsOf, readForecasts, readMoments, REPLACES_ANOTHER } from "./forecasts.ts";
import { readResults } from "./outcomes.ts";
import type { Script } from "./preproduction.ts";
import { readReference } from "./references.ts";
import { scriptKey } from "./script-documents.ts";
import { contentId } from "./script-verdicts.ts";

export const evaluationsKey = (vid: string) => `evaluations/${vid}.json`;
const NEWER_NUMBERS = "Los números cambiaron. Volvé a mirar qué dicen antes de anotar la prueba.";
const CONFLICT = "Alguien anotó otra prueba de este video. Volvé a intentar.";

async function otherCutsOf(env: Bindings, vid: string, forecast: Forecast, values: Outcome): Promise<OtherCut[]> {
  const script = await (await env.VIDEOS.get(scriptKey(forecast.script)))?.json<Script>();
  if (!script) return [];
  const cuts = (await cutsOf(env, script)).filter((cut) => cut.vid !== vid);
  const compared = await Promise.all(
    cuts.map(async (cut): Promise<OtherCut[]> => {
      const [results, { history }, file] = await Promise.all([
        readResults(env, cut.vid),
        readForecasts(env, cut.vid),
        env.VIDEOS.head(`v/${cut.vid}`),
      ]);
      const [measured] = results;
      const [other] = history;
      // one that nobody measured has nothing to compare: it does not take the numbers of this one
      if (!measured || !other || !file) return [];
      if (
        ofAnotherCut(
          {
            replaced: other.file.etag !== file.etag,
            cutSince: file.customMetadata?.[REPLACES_ANOTHER] ? file.uploaded.toISOString() : null,
          },
          { savedAt: firstSavedAt(results, measured), capturedAt: measured.values.capturedAt },
        )
      )
        return [];
      const comparison = changesBetween(
        { values, seconds: forecast.file.seconds, forecast },
        { values: measured.values, seconds: other.file.seconds, forecast: other },
      );
      return [{ vid: cut.vid, title: cut.title, ...comparison }];
    }),
  );
  return compared.flat();
}

async function evaluate(
  env: Bindings,
  vid: string,
): Promise<{ evaluation: Evaluation | null; forecast: Forecast | null }> {
  const [results, { history }, reference, file] = await Promise.all([
    readResults(env, vid),
    readForecasts(env, vid),
    readReference(env, vid),
    env.VIDEOS.head(`v/${vid}`),
  ]);
  const [measurement] = results;
  const forecast = history[0] ?? null;
  if (!measurement || !reference) return { evaluation: null, forecast };
  const prediction = history.find((one) => !one.retrospective && one.file.etag === file?.etag) ?? null;
  // a risk told once the numbers were known is not one that was foreseen
  const moments = await readMoments(env, vid, prediction?.id);
  const savedAt = firstSavedAt(results, measurement);
  const otherCuts =
    forecast && !ofAnotherCut(moments, { savedAt, capturedAt: measurement.values.capturedAt })
      ? await otherCutsOf(env, vid, forecast, measurement.values)
      : [];
  return {
    evaluation: evaluationOf({
      measurement,
      firstSavedAt: savedAt,
      reference,
      prediction,
      moments,
      otherCuts,
    }),
    forecast,
  };
}

export async function readEvaluations(env: Bindings, vid: string): Promise<Evaluations> {
  const [{ evaluation }, stored] = await Promise.all([evaluate(env, vid), env.VIDEOS.get(evaluationsKey(vid))]);
  return { evaluation, experiments: stored ? await stored.json<SavedExperiment[]>() : [] };
}

/**
 * Keeps the next test with what was known when it was chosen. The same one, sent again, answers the one that is there.
 *
 * @throws a 409 when there are newer numbers or another test was saved meanwhile.
 */
export async function saveExperiment(
  env: Bindings,
  vid: string,
  sent: Record<string, unknown>,
): Promise<SavedExperiment> {
  const problem = experimentProblem(sent);
  if (problem) return fail(400, problem);
  if (typeof sent.topic !== "string" || !Object.hasOwn(topics, sent.topic))
    return fail(400, "Indicá de qué conclusión sale la prueba.");
  const object = await env.VIDEOS.get(evaluationsKey(vid));
  const { evaluation, forecast } = await evaluate(env, vid);
  if (!evaluation) return fail(400, "Ese video todavía no tiene números.");
  if (sent.revision !== evaluation.revision) return fail(409, NEWER_NUMBERS);
  const finding = evaluation.findings.find(({ topic }) => topic === sent.topic);
  if (!finding) return fail(400, "Este video no tiene esa conclusión.");
  const { variable, control, signal } = sent as Experiment;
  const experiment = { variable: variable.trim(), control: control.trim(), signal: signal.trim() };
  const { topic, result, observation, conclusion, explanations } = finding;
  const history = object ? await object.json<SavedExperiment[]>() : [];
  const id = await contentId({ ...experiment, topic, revision: evaluation.revision });
  const repeated = history.find((one) => one.id === id);
  if (repeated) return repeated;
  const entry: SavedExperiment = {
    id,
    at: new Date().toISOString(),
    revision: evaluation.revision,
    topic,
    result,
    observation,
    conclusion,
    explanations,
    ...experiment,
    forecast: forecast?.id ?? null,
  };
  const written = await env.VIDEOS.put(evaluationsKey(vid), JSON.stringify([entry, ...history]), {
    onlyIf: object ? { etagMatches: object.etag } : { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" },
  });
  return written ? entry : fail(409, CONFLICT);
}
