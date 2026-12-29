/** The options of a set: several takes on one request, and a new one made with parts of them. */
import { isContentId } from "../../comun/content-id.ts";
import { wordsLost } from "../../comun/protections.ts";
import { setOf, type Candidate, type CombineRequest, type RevisionAuthor } from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { combineContent } from "./apply-content.ts";
import { allCandidates, numbered, saveCandidate } from "./candidates.ts";
import { checkedProposal, type LiveDocument } from "./proposals.ts";
import { readProtections } from "./protections.ts";
import { readRevision } from "./revisions.ts";

const NOT_PARTS = "Elegí qué partes combinar.";
const GONE_OPTION = "Una de las opciones que elegiste ya se resolvió. Volvé a mirar las que quedan.";
const OTHER_BASE =
  "Esas opciones salieron de versiones distintas y no se pueden combinar. Pedí otra sobre la de ahora.";

const together = new Intl.ListFormat("es-AR", { type: "conjunction" });

/**
 * A new proposal with parts of others, over the text they were written from. The others stay as they were.
 *
 * @throws a 400 when the parts clash or come from different versions, or a 409 when one was already decided.
 */
export async function combineCandidates(
  env: Bindings,
  { kind, document }: LiveDocument,
  { id, parts }: CombineRequest,
  author: RevisionAuthor,
): Promise<Candidate> {
  if (!isContentId(id) || !parts.length) fail(400, NOT_PARTS);
  const all = numbered(await allCandidates(env, kind, document.id));
  const repeated = all.find((one) => one.id === id);
  if (repeated) {
    const { number: _number, of: _of, ...candidate } = repeated;
    return candidate;
  }
  const chosen = parts.map(({ candidate, picks }) => {
    const source = all.find((one) => one.id === candidate);
    return source && !source.decision ? { source, picks } : fail(409, GONE_OPTION);
  });
  const { source: first } = chosen[0]!;
  if (chosen.some(({ source }) => source.base !== first.base || setOf(source) !== setOf(first))) fail(400, OTHER_BASE);
  const revision = (await readRevision(env, kind, document.id, first.base)) ?? fail(409, GONE_OPTION);
  const base = revision.content;
  const combined = combineContent(
    kind,
    base,
    chosen.map(({ source, picks }) => ({ source: source.content, picks })),
  );
  const protections = await readProtections(env, kind, document.id);
  const lost = wordsLost(kind, protections, base, combined).map((protection) => protection.id);
  const claims = {
    keeps: Object.assign({}, ...chosen.map(({ source }) => source.keeps ?? {})),
    breaks: [...new Set([...lost, ...chosen.flatMap(({ source }) => source.breaks ?? [])])],
  };
  const checked = await checkedProposal(env, { kind, document }, base, { ...combined, ...claims }, false);
  const numbers = [...new Set(chosen.map(({ source }) => source.number))].map((number) => `la ${number}`);
  const approach = `${numbers.length > 1 ? "Combinación" : "Una parte"} de ${together.format(numbers)}`;
  return await saveCandidate(env, {
    id,
    document: { kind, id: document.id },
    base: first.base,
    ...(first.exploring ? { exploring: true } : {}),
    origins: chosen.map(({ source, picks }) => ({
      candidate: source.id,
      number: source.number,
      ...(source.option ? { approach: source.option.approach } : {}),
      picks: picks.map((pick) => {
        if ("field" in pick) return { field: pick.field };
        if ("remove" in pick) return { list: pick.list, remove: pick.remove };
        const { list, from, place } = pick;
        return {
          list,
          from,
          ...(place ? { place: "over" in place ? { over: place.over } : { before: place.before } } : {}),
        };
      }),
    })),
    author,
    at: new Date().toISOString(),
    option: { set: setOf(first), order: 0, approach },
    ...checked,
  });
}
