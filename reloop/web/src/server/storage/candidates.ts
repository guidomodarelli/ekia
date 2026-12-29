/**
 * The proposals that wait for a decision (`history/candidates/<kind>/<id>/<candidate>.json`). The text of a proposal is
 * written once. Deciding only adds the decision, so what was proposed can still be read next to what was applied.
 */
import {
  setOf,
  type Candidate,
  type CandidateDecision,
  type CandidateSummary,
  type DocumentKind,
  type NumberedCandidate,
} from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";

const CANDIDATES = "history/candidates/";
const jsonHeaders = { httpMetadata: { contentType: "application/json" } };

const folderOf = (kind: DocumentKind, id: string) => `${CANDIDATES}${kind}/${id}/`;
const candidateKey = (kind: DocumentKind, id: string, candidateId: string) =>
  `${folderOf(kind, id)}${candidateId}.json`;

async function candidateKeys(env: Bindings, kind: DocumentKind, id: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix: folderOf(kind, id), ...(cursor ? { cursor } : {}) });
    keys.push(...page.objects.map((object) => object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return keys;
}

export async function readCandidate(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  candidateId: string,
): Promise<Candidate | null> {
  const stored = await env.VIDEOS.get(candidateKey(kind, id, candidateId));
  return stored ? await stored.json<Candidate>() : null;
}

/** Keeps a proposal. The same id again gives the one that is already there. */
export async function saveCandidate(env: Bindings, candidate: Candidate): Promise<Candidate> {
  const { kind, id } = candidate.document;
  const written = await env.VIDEOS.put(candidateKey(kind, id, candidate.id), JSON.stringify(candidate), {
    ...jsonHeaders,
    onlyIf: { etagDoesNotMatch: "*" },
  });
  return written ? candidate : ((await readCandidate(env, kind, id, candidate.id)) ?? candidate);
}

/** Every proposal of a document, also the decided ones. */
export async function allCandidates(env: Bindings, kind: DocumentKind, id: string): Promise<Candidate[]> {
  const all: Candidate[] = [];
  for (const key of await candidateKeys(env, kind, id)) {
    const stored = await env.VIDEOS.get(key);
    if (stored) all.push(await stored.json<Candidate>());
  }
  return all;
}

/** The proposals in the order they were made, each with its number in its set. */
export function numbered<One extends CandidateSummary>(all: readonly One[]): (One & NumberedCandidate)[] {
  const counted = new Map<string, number>();
  for (const one of all) counted.set(setOf(one), (counted.get(setOf(one)) ?? 0) + 1);
  const given = new Map<string, number>();
  return [...all]
    .sort(
      (first, second) =>
        first.at.localeCompare(second.at) ||
        (first.option?.order ?? 0) - (second.option?.order ?? 0) ||
        first.id.localeCompare(second.id),
    )
    .map((one) => {
      const set = setOf(one);
      const number = (given.get(set) ?? 0) + 1;
      given.set(set, number);
      return { ...one, number, of: counted.get(set)! };
    });
}

/** The proposals without a decision and without their text: the newest set first, and inside it by number. */
export async function pendingCandidates(env: Bindings, kind: DocumentKind, id: string): Promise<NumberedCandidate[]> {
  const all = numbered(await allCandidates(env, kind, id));
  const started = new Map<string, string>();
  for (const one of all) if (one.number === 1) started.set(setOf(one), one.at);
  return all
    .filter(({ decision }) => !decision)
    .map(
      ({
        content: _content,
        document: _document,
        applying: _applying,
        origins: _origins,
        exploring: _exploring,
        ...summary
      }) => summary,
    )
    .sort(
      (first, second) =>
        started.get(setOf(second))!.localeCompare(started.get(setOf(first))!) ||
        setOf(first).localeCompare(setOf(second)) ||
        first.number - second.number,
    );
}

/** Keeps a proposal at hand, or stops doing it. */
export const markCandidate = (
  env: Bindings,
  kind: DocumentKind,
  id: string,
  candidateId: string,
  favorite: boolean,
): Promise<Candidate | null> =>
  changeCandidate(env, kind, id, candidateId, ({ favorite: _before, ...candidate }) =>
    favorite ? { ...candidate, favorite } : candidate,
  );

/** How long a request that never came back keeps a proposal from being discarded. */
const APPLYING_MS = 60_000;
const CHANGE_ATTEMPTS = 12;

/**
 * Changes a proposal without its text. It reads it again when someone else wrote it in between.
 *
 * @param change the proposal → the changed one, or null to leave it as it is.
 * @returns the proposal as it was left, or null when it is not there.
 */
async function changeCandidate(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  candidateId: string,
  change: (candidate: Candidate) => Candidate | null,
): Promise<Candidate | null> {
  const key = candidateKey(kind, id, candidateId);
  for (let attempt = 0; attempt < CHANGE_ATTEMPTS; attempt++) {
    const stored = await env.VIDEOS.get(key);
    if (!stored) return null;
    const candidate = await stored.json<Candidate>();
    const changed = change(candidate);
    if (!changed) return candidate;
    const written = await env.VIDEOS.put(key, JSON.stringify(changed), {
      ...jsonHeaders,
      onlyIf: { etagMatches: stored.etag },
    });
    if (written) return changed;
  }
  throw new Error(
    `changeCandidate: no se pudo guardar la propuesta ${candidateId} de ${kind}/${id} después de ${CHANGE_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}

/** Says a request is about to write the proposal in the document. It does nothing once it was decided. */
export const claimCandidate = (
  env: Bindings,
  kind: DocumentKind,
  id: string,
  candidateId: string,
  request: string,
): Promise<Candidate | null> =>
  changeCandidate(env, kind, id, candidateId, (candidate) =>
    candidate.decision ? null : { ...candidate, applying: { request, at: new Date().toISOString() } },
  );

/** The request did not write it: it can be discarded again. */
export const releaseCandidate = (
  env: Bindings,
  kind: DocumentKind,
  id: string,
  candidateId: string,
  request: string,
): Promise<Candidate | null> =>
  changeCandidate(env, kind, id, candidateId, ({ applying, ...candidate }) =>
    applying?.request === request ? candidate : null,
  );

/**
 * Writes the decision. The first one stays: a second tab gets what was already decided. A proposal that is being
 * written is not discarded, and comes back without a decision.
 */
export const decideCandidate = (
  env: Bindings,
  kind: DocumentKind,
  id: string,
  candidateId: string,
  decision: CandidateDecision,
): Promise<Candidate | null> =>
  changeCandidate(env, kind, id, candidateId, (candidate) => {
    const { applying, ...rest } = candidate;
    const busy = !!applying && Date.now() - Date.parse(applying.at) < APPLYING_MS;
    if (candidate.decision || (busy && decision.result === "discarded")) return null;
    return { ...rest, decision };
  });

/** Forgets the proposals of a document that left the trash for good. */
export async function deleteCandidates(env: Bindings, kind: DocumentKind, id: string): Promise<void> {
  for (const key of await candidateKeys(env, kind, id)) await env.VIDEOS.delete(key);
}
