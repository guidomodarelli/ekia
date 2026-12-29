/**
 * The history of an idea or a script (`comun/revisions.ts`): the list of its confirmed revisions with the draft over
 * them, one revision with its text, and «Guardar versión», which confirms what is on the page.
 */
import type { Context } from "hono";
import { Hono } from "hono";
import { isContentId, newContentId } from "../../comun/content-id.ts";
import { isPick, type Pick } from "../../comun/document-pieces.ts";
import {
  DOCUMENT_KINDS,
  type ApplyPreview,
  type ApplyRequest,
  type DocumentHistory,
  type DocumentKind,
  type Revision,
  type RevisionContent,
} from "../../comun/revisions.ts";
import type { ReloopEnv } from "../env.ts";
import { ApiFailure, fail, isPlainObject, jsonBody, objectOrEmpty, sendJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import {
  documentWithContent,
  ideaWithContent,
  mergeContent,
  settleReferences,
  type Alive,
} from "../storage/apply-content.ts";
import {
  claimCandidate,
  releaseCandidate,
  decideCandidate,
  pendingCandidates,
  readCandidate,
  saveCandidate,
} from "../storage/candidates.ts";
import { changeIdeas, editedIdea, MISSING_IDEA, readIdeas, type Idea } from "../storage/ideas.ts";
import { isScriptId, newScript, type Script } from "../storage/preproduction.ts";
import {
  confirmRevision,
  contentOf,
  lastRevision,
  listRevisions,
  readRevision,
  revisionOfDraft,
  sameContent,
  signatureOf,
  versionOf,
  type Signature,
} from "../storage/revisions.ts";
import { changeScript, savedAt, scriptKey } from "../storage/script-documents.ts";
import { episodeExists } from "../storage/series.ts";

const MISSING_SCRIPT = "Ese guion no existe (¿lo borraste?)";
const MISSING_CANDIDATE = "Esa propuesta no está. Volvé a abrir el historial.";
const BEING_APPLIED = "Otra pestaña está sumando esta propuesta. Esperá un momento y volvé a intentar.";
const DECIDED = "Esa propuesta ya se resolvió. Pedí otra si todavía la necesitás.";
const CHANGED_MEANWHILE = "El documento cambió mientras elegías. Mirá la versión de ahora y confirmá de nuevo.";
const LATE_PROPOSAL = "Esta propuesta salió de una versión anterior. Elegí qué partes sumás a lo que hay ahora.";
const MISSING_REVISION = "Esa versión no está en el historial. Volvé a abrir la lista de versiones.";

/** The live document of the path and when it was saved. @throws a 404 when it is not there. */
async function liveDocument(
  c: Context<ReloopEnv>,
): Promise<{ kind: DocumentKind; document: Idea | Script; at: string }> {
  const kind = DOCUMENT_KINDS.find((known) => known === c.req.param("kind"));
  const id = c.req.param("id") ?? "";
  if (kind === "ideas") {
    const idea = (await readIdeas(c.env)).find((known) => known.id === id);
    return idea ? { kind, document: idea, at: idea.updatedAt } : fail(404, MISSING_IDEA);
  }
  if (kind !== "scripts") return fail(404, "No encontrado");
  const stored = isScriptId(id) ? await c.env.VIDEOS.get(scriptKey(id)) : null;
  if (!stored) return fail(404, MISSING_SCRIPT);
  const script = await stored.json<Script>();
  return { kind, document: script, at: savedAt(script) };
}

const isPicks = (value: unknown): value is Pick[] => Array.isArray(value) && value.length > 0 && value.every(isPick);

/** The decision as it was sent, checked. @throws a 400 that says what is wrong. */
function applyRequest(sent: Record<string, unknown>): ApplyRequest {
  const source = isPlainObject(sent.source) ? sent.source : {};
  if (typeof sent.request !== "string" || !isContentId(sent.request) || typeof sent.expected !== "string")
    fail(400, "Falta indicar la versión que estabas mirando. Volvé a abrir el historial.");
  if (!Number.isInteger(source.revision) && typeof source.candidate !== "string")
    fail(400, "Elegí una versión o una propuesta.");
  if (sent.picks !== undefined && !isPicks(sent.picks)) fail(400, "Elegí al menos un cambio para recuperar.");
  return sent as unknown as ApplyRequest;
}

/** What a decision brings, read once: it never changes while the live document is written. */
interface Incoming {
  content: RevisionContent;
  /** The text the proposal was written from. Null for an older revision, which is brought back on purpose. */
  original: RevisionContent | null;
  candidate: string | null;
}

async function incomingOf(
  c: Context<ReloopEnv>,
  kind: DocumentKind,
  id: string,
  source: ApplyRequest["source"],
): Promise<Incoming> {
  if ("revision" in source) {
    const revision = (await readRevision(c.env, kind, id, source.revision)) ?? fail(404, MISSING_REVISION);
    return { content: revision.content, original: null, candidate: null };
  }
  const candidate = isContentId(source.candidate) ? await readCandidate(c.env, kind, id, source.candidate) : null;
  if (!candidate) return fail(404, MISSING_CANDIDATE);
  if (candidate.decision) return fail(409, DECIDED);
  const base = await readRevision(c.env, kind, id, candidate.base);
  return { content: candidate.content, original: base?.content ?? {}, candidate: candidate.id };
}

/** What the document would have. @throws a 409 with the texts to compare when it is not the one that was on screen. */
function bring(
  kind: DocumentKind,
  document: Idea | Script,
  incoming: Incoming,
  request: ApplyRequest,
  alive: Alive,
): ApplyPreview {
  const current = contentOf(kind, document);
  const { content, original } = incoming;
  const conflict = { conflict: true, version: versionOf(document), current, proposal: content, original };
  if (request.expected !== versionOf(document)) fail(409, CHANGED_MEANWHILE, conflict);
  if (original && !request.picks && !sameContent(original, current)) fail(409, LATE_PROPOSAL, conflict);
  return settleReferences(kind, document.id, mergeContent(kind, current, content, request.picks), alive);
}

/** Writes the document with what the decision brings. A repeated request leaves it as it is. */
async function applyTo(
  c: Context<ReloopEnv>,
  kind: DocumentKind,
  id: string,
  signature: Signature,
  change: (document: Idea | Script, ideas?: ReadonlySet<string>) => RevisionContent,
): Promise<Idea | Script> {
  const now = new Date().toISOString();
  const changed = <Doc extends Idea | Script>(document: Doc, ideas?: ReadonlySet<string>): Doc =>
    document.draft?.id === signature.draftId
      ? document
      : documentWithContent(kind, document, change(document, ideas), now);
  if (kind === "scripts")
    return await changeScript(c.env, id, (script) => changed(script ?? fail(404, MISSING_SCRIPT)), signature);
  const { ideas } = await changeIdeas(
    c.env,
    (all) => {
      const known = new Set(all.map((idea) => idea.id));
      if (!known.has(id)) fail(404, MISSING_IDEA);
      return { ideas: all.map((idea) => (idea.id === id ? changed(idea, known) : idea)), result: undefined };
    },
    signature,
  );
  return ideas.find((idea) => idea.id === id)!;
}

/** The text a proposal would leave, checked as if it were saved. */
function proposedContent(
  kind: DocumentKind,
  document: Idea | Script,
  base: RevisionContent,
  sent: Record<string, unknown>,
): RevisionContent {
  if (kind === "ideas") {
    const { status: _status, ...change } = sent;
    const idea = document as Idea;
    return contentOf(kind, editedIdea(ideaWithContent(idea, base, idea.updatedAt), change, idea.updatedAt));
  }
  try {
    return contentOf(kind, newScript({ ...base, ...sent, estado: undefined }, document.id, document as Script));
  } catch (caughtError) {
    if (caughtError instanceof ApiFailure) throw caughtError;
    return fail(400, caughtError instanceof Error ? caughtError.message : String(caughtError));
  }
}

export const historyRoutes = new Hono<ReloopEnv>()
  .use("/api/history/*", onlyOnTheComputer, requireOwner)
  .get("/api/history/:kind/:id", async (c) => {
    const { kind, document, at } = await liveDocument(c);
    const content = contentOf(kind, document);
    const last = await lastRevision(c.env, kind, document.id);
    const history: DocumentHistory = {
      document: { kind, id: document.id },
      version: versionOf(document),
      draft:
        last && sameContent(last.content, content)
          ? null
          : {
              author: document.draft?.author ?? null,
              origin: document.draft?.origin ?? "edit",
              base: document.draft ? document.draft.base : (last?.number ?? null),
              at: document.draft?.at ?? at,
              content,
            },
      revisions: await listRevisions(c.env, kind, document.id),
      candidates: await pendingCandidates(c.env, kind, document.id),
    };
    return sendJson(c, history);
  })
  .post("/api/history/:kind/:id", async (c) => {
    const { kind, document, at } = await liveDocument(c);
    return sendJson(c, await confirmRevision(c.env, kind, document, at));
  })
  .post("/api/history/:kind/:id/apply", jsonBody<ApplyRequest>(), async (c) => {
    const { kind, document, at } = await liveDocument(c);
    const { id } = document;
    const request = applyRequest(objectOrEmpty(c.req.valid("json")));
    const settle = async (revision: Revision, live: Idea | Script, lost: string[]) => {
      if ("candidate" in request.source)
        await decideCandidate(c.env, kind, id, request.source.candidate, {
          result: "accepted",
          at: new Date().toISOString(),
          revision: revision.number,
        });
      return sendJson(c, { revision, document: live, lost });
    };
    if (!request.preview) {
      const repeated =
        document.draft?.id === request.request
          ? await confirmRevision(c.env, kind, document, at)
          : await revisionOfDraft(c.env, kind, id, request.request);
      if (repeated) return await settle(repeated, document, []);
    }
    const incoming = await incomingOf(c, kind, id, request.source);
    const episodeId = kind === "scripts" ? incoming.content.episodio_id : "";
    const episodeAlive = !!episodeId && (await episodeExists(c.env, String(episodeId)));
    const ideas = new Set((await readIdeas(c.env)).map((idea) => idea.id));
    // only the episode that is brought back is checked, not the one the open document already names
    const episode = (episodio: string) => episodio !== episodeId || episodeAlive;
    if (request.preview) return sendJson(c, bring(kind, document, incoming, request, { ideas, episode }));
    let lost: string[] = [];
    const signature: Signature = {
      ...signatureOf(c.req),
      origin: incoming.candidate ? "proposal" : "restore",
      source: { ...request.source, partial: !!request.picks },
      draftId: request.request,
    };
    // discarding and writing are two objects: the claim keeps a discarded proposal out of the document
    if (incoming.candidate) {
      const claimed = await claimCandidate(c.env, kind, id, incoming.candidate, request.request);
      if (claimed?.applying?.request !== request.request) fail(409, DECIDED);
    }
    let saved: Idea | Script;
    try {
      saved = await applyTo(c, kind, id, signature, (live, known) => {
        const result = bring(kind, live, incoming, request, { ideas: known ?? ideas, episode });
        lost = result.lost;
        return result.content;
      });
    } catch (caughtError) {
      if (incoming.candidate) await releaseCandidate(c.env, kind, id, incoming.candidate, request.request);
      throw caughtError;
    }
    const when = "updatedAt" in saved ? saved.updatedAt : savedAt(saved);
    return await settle(await confirmRevision(c.env, kind, saved, when), saved, lost);
  })
  .post("/api/history/:kind/:id/candidates", jsonBody<Record<string, unknown>>(), async (c) => {
    const { kind, document, at } = await liveDocument(c);
    const { id: sentId, base: sentBase, ...sent } = objectOrEmpty(c.req.valid("json"));
    const base =
      sentBase === undefined
        ? await confirmRevision(c.env, kind, document, at)
        : (Number.isInteger(sentBase) && (await readRevision(c.env, kind, document.id, Number(sentBase)))) ||
          fail(404, MISSING_REVISION);
    const content = proposedContent(kind, document, base.content, sent);
    if (sameContent(content, base.content)) fail(400, "La propuesta deja el texto igual. Indicá qué cambia.");
    const candidate = await saveCandidate(c.env, {
      id: typeof sentId === "string" && isContentId(sentId) ? sentId : newContentId(),
      document: { kind, id: document.id },
      base: base.number,
      author: signatureOf(c.req).author,
      at: new Date().toISOString(),
      content,
    });
    return sendJson(c, candidate);
  })
  .get("/api/history/:kind/:id/candidates/:candidate", async (c) => {
    const { kind, document } = await liveDocument(c);
    const candidateId = c.req.param("candidate");
    const candidate = isContentId(candidateId) ? await readCandidate(c.env, kind, document.id, candidateId) : null;
    return sendJson(c, candidate ?? fail(404, MISSING_CANDIDATE));
  })
  .delete("/api/history/:kind/:id/candidates/:candidate", async (c) => {
    const { kind, document, at } = await liveDocument(c);
    const candidateId = c.req.param("candidate");
    const known = isContentId(candidateId) ? await readCandidate(c.env, kind, document.id, candidateId) : null;
    // it was written and the answer was cut before saying so
    const request = known?.decision ? undefined : known?.applying?.request;
    const written =
      request && document.draft?.id === request
        ? await confirmRevision(c.env, kind, document, at)
        : request && (await revisionOfDraft(c.env, kind, document.id, request));
    if (written) {
      const decision = { result: "accepted", at: new Date().toISOString(), revision: written.number } as const;
      await decideCandidate(c.env, kind, document.id, candidateId, decision);
      fail(409, DECIDED);
    }
    const discarded = isContentId(candidateId)
      ? await decideCandidate(c.env, kind, document.id, candidateId, {
          result: "discarded",
          at: new Date().toISOString(),
        })
      : null;
    if (discarded?.decision?.result === "accepted") fail(409, DECIDED);
    if (discarded && !discarded.decision) fail(409, BEING_APPLIED);
    return sendJson(c, discarded ?? fail(404, MISSING_CANDIDATE));
  })
  .get("/api/history/:kind/:id/:number", async (c) => {
    const { kind, document } = await liveDocument(c);
    const number = Number(c.req.param("number"));
    const revision =
      Number.isInteger(number) && number > 0 ? await readRevision(c.env, kind, document.id, number) : null;
    return sendJson(c, revision ?? fail(404, MISSING_REVISION));
  });
