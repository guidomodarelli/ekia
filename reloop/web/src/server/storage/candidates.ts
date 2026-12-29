/**
 * The proposals that wait for a decision (`history/candidates/<kind>/<id>/<candidate>.json`). The text of a proposal is
 * written once. Deciding only adds the decision, so what was proposed can still be read next to what was applied.
 */
import type { Candidate, CandidateDecision, CandidateSummary, DocumentKind } from "../../comun/revisions.ts";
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

/** The proposals without a decision and without their text, newest first. */
export async function pendingCandidates(env: Bindings, kind: DocumentKind, id: string): Promise<CandidateSummary[]> {
  const pending: CandidateSummary[] = [];
  for (const key of await candidateKeys(env, kind, id)) {
    const stored = await env.VIDEOS.get(key);
    if (!stored) continue;
    const { content: _content, document: _document, ...summary } = await stored.json<Candidate>();
    if (!summary.decision) pending.push(summary);
  }
  return pending.sort((first, second) => second.at.localeCompare(first.at));
}

/** Writes the decision. The first one stays: a second tab gets what was already decided. */
export async function decideCandidate(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  candidateId: string,
  decision: CandidateDecision,
): Promise<Candidate | null> {
  const key = candidateKey(kind, id, candidateId);
  const stored = await env.VIDEOS.get(key);
  if (!stored) return null;
  const candidate = await stored.json<Candidate>();
  if (candidate.decision) return candidate;
  const decided: Candidate = { ...candidate, decision };
  const written = await env.VIDEOS.put(key, JSON.stringify(decided), {
    ...jsonHeaders,
    onlyIf: { etagMatches: stored.etag },
  });
  return written ? decided : await readCandidate(env, kind, id, candidateId);
}

/** Forgets the proposals of a document that left the trash for good. */
export async function deleteCandidates(env: Bindings, kind: DocumentKind, id: string): Promise<void> {
  for (const key of await candidateKeys(env, kind, id)) await env.VIDEOS.delete(key);
}
