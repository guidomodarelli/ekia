/**
 * The history of an idea, a script or the scenes of a video (`comun/revisions.ts`): the list of its confirmed revisions with the draft over
 * them, one revision with its text, and «Guardar versión», which confirms what is on the page.
 */
import type { Context } from "hono";
import { Hono } from "hono";
import { isContentId } from "../../comun/content-id.ts";
import { isPick, type Pick } from "../../comun/document-pieces.ts";
import { textFields } from "../../comun/document-selection.ts";
import {
  DOCUMENT_KINDS,
  type ApplyPreview,
  type Candidate,
  type CombineRequest,
  type ApplyRequest,
  type DocumentHistory,
  type DocumentKind,
  type ProtectedPreview,
  type Revision,
  type RevisionContent,
} from "../../comun/revisions.ts";
import { locatedComments, type CommentDraft, type CommentEdit } from "../../comun/document-comments.ts";
import { versionStamp } from "../../comun/document-selection.ts";
import type { VersionMarkChange } from "../../comun/version-marks.ts";
import type { Bindings, ReloopEnv } from "../env.ts";
import { fail, isPlainObject, jsonBody, objectOrEmpty, sendJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import { documentWithContent, mergeContent, settleReferences, type Alive } from "../storage/apply-content.ts";
import {
  claimCandidate,
  releaseCandidate,
  decideCandidate,
  markCandidate,
  pendingCandidates,
  readCandidate,
} from "../storage/candidates.ts";
import {
  addComment,
  editComment,
  readComments,
  removeComment,
  replyToComment,
  settleComments,
} from "../storage/document-comments.ts";
import { changeIdeas, MISSING_IDEA, readIdeas } from "../storage/ideas.ts";
import { isVideoId } from "../../comun/video-id.ts";
import { isScriptId, type Script } from "../storage/preproduction.ts";
import { partOf, timesThere, wordsLost, type Protection, type ProtectionDraft } from "../../comun/protections.ts";
import { combineCandidates } from "../storage/proposal-options.ts";
import {
  checkCombined,
  liveBase,
  propose,
  type LiveDocument,
  type LiveText,
  type ProposalBase,
} from "../storage/proposals.ts";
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
import { addProtection, readProtections, refuseLocked, removeProtection, unlock } from "../storage/protections.ts";
import { observationOf, readingsLost } from "../storage/script-verdicts.ts";
import { boardWithContent, impactOf, changeScenes, MISSING_SCENES, readScenes } from "../storage/scenes.ts";
import { episodeExists } from "../storage/series.ts";
import { figuresOf } from "../storage/version-figures.ts";
import { changeMark, checkedMark, readMarks } from "../storage/version-marks.ts";

const MISSING_SCRIPT = "Ese guion no existe (¿lo borraste?)";
const ONLY_THE_PERSON_SETTLES =
  "Los comentarios los edita, resuelve y borra la persona. Contestá con reply y proponé el cambio.";
const MISSING_CANDIDATE = "Esa propuesta no está. Volvé a abrir el historial.";
const BEING_APPLIED = "Otra pestaña está sumando esta propuesta. Esperá un momento y volvé a intentar.";
const DECIDED = "Esa propuesta ya se resolvió. Pedí otra si todavía la necesitás.";
const CHANGED_MEANWHILE = "El documento cambió mientras elegías. Mirá la versión de ahora y confirmá de nuevo.";
const LATE_PROPOSAL = "Esta propuesta salió de una versión anterior. Elegí qué partes sumás a lo que hay ahora.";
const ONLY_THE_PERSON = "Solo la persona quita una protección, desde Reloop.";
const LOCKED = "Este cambio toca algo que protegiste. Desbloquealo para que entre:";
const MISSING_REVISION = "Esa versión no está en el historial. Volvé a abrir la lista de versiones.";

/** The live document of the path and when it was saved. @throws a 404 when it is not there. */
export async function liveDocument(c: Context<ReloopEnv>): Promise<LiveDocument> {
  const kind = DOCUMENT_KINDS.find((known) => known === c.req.param("kind"));
  const id = c.req.param("id") ?? "";
  if (kind === "ideas") {
    const idea = (await readIdeas(c.env)).find((known) => known.id === id);
    return idea ? { kind, document: idea, at: idea.updatedAt } : fail(404, MISSING_IDEA);
  }
  if (kind === "scenes") {
    const board = isVideoId(id) ? await readScenes(c.env, id) : null;
    return board ? { kind, document: board, at: board.updatedAt } : fail(404, MISSING_SCENES);
  }
  if (kind !== "scripts") return fail(404, "No encontrado");
  const stored = isScriptId(id) ? await c.env.VIDEOS.get(scriptKey(id)) : null;
  if (!stored) return fail(404, MISSING_SCRIPT);
  const script = await stored.json<Script>();
  return { kind, document: script, at: savedAt(script) };
}

/** The confirmed revision of the path. @throws a 404 when it is not there. */
async function namedRevision(env: Bindings, kind: DocumentKind, id: string, named: string): Promise<Revision> {
  const number = Number(named);
  const revision = Number.isInteger(number) && number > 0 ? await readRevision(env, kind, id, number) : null;
  return revision ?? fail(404, MISSING_REVISION);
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
  if (sent.unlock !== undefined && !(Array.isArray(sent.unlock) && sent.unlock.every((id) => typeof id === "string")))
    fail(400, "Elegí qué protecciones desbloqueás.");
  return sent as unknown as ApplyRequest;
}

type Noted = { protections: DocumentHistory["protections"]; comments: DocumentHistory["comments"] };

/** What was noted about the words of a document, with where they are now. */
async function notedOn(env: Bindings, kind: DocumentKind, document: LiveText): Promise<Noted> {
  const protections = await readProtections(env, kind, document.id);
  const comments = await readComments(env, kind, document.id);
  const content = contentOf(kind, document);
  return { protections, comments: locatedComments(kind, content, versionStamp(kind, document), comments, protections) };
}

/** What a decision brings, read once: it never changes while the live document is written. */
interface Incoming {
  content: RevisionContent;
  /** The text the proposal was written from. Null for an older revision, which is brought back on purpose. */
  original: RevisionContent | null;
  candidate: Candidate | null;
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
  return { content: candidate.content, original: base?.content ?? {}, candidate };
}

/** What the document would have. @throws a 409 with the texts to compare when it is not the one that was on screen. */
function bring(
  kind: DocumentKind,
  document: LiveText,
  incoming: Incoming,
  request: ApplyRequest,
  alive: Alive,
): ApplyPreview {
  const current = contentOf(kind, document);
  const { content, original } = incoming;
  const conflict = { conflict: true, version: versionOf(document), current, proposal: content, original };
  if (request.expected !== versionOf(document)) fail(409, CHANGED_MEANWHILE, conflict);
  if (original && !request.picks && !sameContent(original, current)) fail(409, LATE_PROPOSAL, conflict);
  if ((!original || kind === "scenes") && request.picks?.some((pick) => "text" in pick))
    fail(400, "Solo podés editar texto al aceptar una propuesta de idea o guion.");
  const merged = mergeContent(kind, current, content, request.picks);
  if (original && request.picks) checkCombined(kind, document, current, merged);
  return settleReferences(kind, document.id, merged, alive);
}

/**
 * Whether what goes in is what breaks a protected meaning, as the proposal says. It is not when that part stays as it
 * was, nor when the proposal rewrote its phrase and the phrase was left out.
 */
function reachesMeaning(
  kind: DocumentKind,
  protection: Protection,
  current: RevisionContent,
  accepted: RevisionContent,
  proposed: RevisionContent,
): boolean {
  const partIn = (content: RevisionContent) =>
    JSON.stringify(textFields(kind, content).filter(({ id }) => partOf(id) === protection.part));
  if (partIn(current) === partIn(accepted)) return false;
  const now = timesThere(kind, current, protection);
  return timesThere(kind, proposed, protection) >= now || timesThere(kind, accepted, protection) < now;
}

/** What a change does to what the person protected. Whoever proposed it may say that it breaks a meaning too. */
function protectedIn(
  kind: DocumentKind,
  protections: readonly Protection[],
  current: RevisionContent,
  { content, lost }: ApplyPreview,
  candidate: Candidate | null,
): Omit<ProtectedPreview, "unread"> {
  if (sameContent(current, content)) return { content, lost, broken: [], meanings: [] };
  const words = wordsLost(kind, protections, current, content);
  const broken = protections.filter(
    (protection) =>
      words.includes(protection) ||
      (protection.mode === "meaning" &&
        !!candidate?.breaks?.includes(protection.id) &&
        reachesMeaning(kind, protection, current, content, candidate.content)),
  );
  const meanings = protections
    .filter((protection) => protection.mode === "meaning" && !broken.includes(protection))
    .map((protection) => {
      const kept = candidate?.keeps?.[protection.id];
      return { protection, ...(kept ? { kept } : {}) };
    });
  return { content, lost, broken, meanings };
}

/** Writes the document with what the decision brings. A repeated request leaves it as it is. */
async function applyTo(
  c: Context<ReloopEnv>,
  kind: DocumentKind,
  id: string,
  signature: Signature,
  change: (document: LiveText, ideas?: ReadonlySet<string>) => RevisionContent,
): Promise<LiveText> {
  const now = new Date().toISOString();
  const changed = <Doc extends LiveText>(document: Doc, ideas?: ReadonlySet<string>): Doc =>
    document.draft?.id === signature.draftId
      ? document
      : documentWithContent(kind, document, change(document, ideas), now);
  if (kind === "scripts")
    return await changeScript(c.env, id, (script) => changed(script ?? fail(404, MISSING_SCRIPT)), signature);
  if (kind === "scenes")
    return await changeScenes(c.env, id, (board) => changed(board ?? fail(404, MISSING_SCENES)), signature);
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

export const historyRoutes = new Hono<ReloopEnv>()
  .use("/api/history/*", onlyOnTheComputer, requireOwner)
  .get("/api/history/:kind/:id", async (c) => {
    const { kind, document, at } = await liveDocument(c);
    const content = contentOf(kind, document);
    const last = await lastRevision(c.env, kind, document.id);
    const marks = await readMarks(c.env, kind, document.id);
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
      revisions: (await listRevisions(c.env, kind, document.id)).map((revision) => {
        const mark = marks[revision.number];
        return mark ? { ...revision, mark } : revision;
      }),
      candidates: await pendingCandidates(c.env, kind, document.id),
      ...(await notedOn(c.env, kind, document)),
    };
    return sendJson(c, history);
  })
  .post("/api/history/:kind/:id", async (c) => {
    const { kind, document, at } = await liveDocument(c);
    // Crear guion lleva el borrador que se mostró al abrir el formulario, incluso si otra pestaña avanzó.
    const draft = c.req.query("draft");
    if (kind === "ideas" && draft !== undefined && draft !== versionOf(document)) {
      const pinned = await revisionOfDraft(c.env, kind, document.id, draft);
      if (!pinned) fail(409, "La idea cambió. Volvé a abrirla desde Ideas para elegir el texto de origen.");
      return sendJson(c, pinned);
    }
    return sendJson(c, await confirmRevision(c.env, kind, document, at));
  })
  .post("/api/history/:kind/:id/apply", jsonBody<ApplyRequest>(), async (c) => {
    const { kind, document, at } = await liveDocument(c);
    const { id } = document;
    const request = applyRequest(objectOrEmpty(c.req.valid("json")));
    if (request.unlock?.length && signatureOf(c.req).author === "claude") fail(403, ONLY_THE_PERSON);
    const settle = async (revision: Revision, live: LiveText, lost: string[], currentDraft = true) => {
      await unlock(c.env, kind, id, request.unlock ?? []);
      if ("candidate" in request.source)
        await decideCandidate(c.env, kind, id, request.source.candidate, {
          result: "accepted",
          at: new Date().toISOString(),
          revision: revision.number,
        });
      // Complete the acceptance receipt without changing comments from a later draft.
      if (!currentDraft) return sendJson(c, { revision, document: live, lost, comments: { resolved: 0, left: 0 } });
      const { source } = request;
      const comments = await settleComments(c.env, revision, {
        picks: request.picks,
        addresses:
          "candidate" in source ? (await readCandidate(c.env, kind, id, source.candidate))?.addresses : undefined,
        restored: "revision" in source ? source.revision : null,
      });
      return sendJson(c, { revision, document: live, lost, comments });
    };
    if (!request.preview) {
      const currentDraft = document.draft?.id === request.request;
      const repeated = currentDraft
        ? await confirmRevision(c.env, kind, document, at)
        : await revisionOfDraft(c.env, kind, id, request.request);
      if (repeated) return await settle(repeated, document, [], currentDraft);
    }
    const incoming = await incomingOf(c, kind, id, request.source);
    const episodeId = kind === "scripts" ? incoming.content.episodio_id : "";
    const episodeAlive = !!episodeId && (await episodeExists(c.env, String(episodeId)));
    const ideas = new Set((await readIdeas(c.env)).map((idea) => idea.id));
    // only the episode that is brought back is checked, not the one the open document already names
    const episode = (episodio: string) => episodio !== episodeId || episodeAlive;
    const protections = await readProtections(c.env, kind, id);
    const checked = (live: LiveText, known: ReadonlySet<string>) =>
      protectedIn(
        kind,
        protections,
        contentOf(kind, live),
        bring(kind, live, incoming, request, { ideas: known, episode }),
        incoming.candidate,
      );
    if (request.preview) {
      const result = checked(document, ideas);
      const unread = "ganchos" in document ? await readingsLost(c.env, document, result.content) : [];
      const scenes =
        "scenes" in document ? { impact: await impactOf(document, boardWithContent(document, result.content)) } : {};
      return sendJson(c, { ...result, unread, ...scenes } satisfies ProtectedPreview);
    }
    let lost: string[] = [];
    const signature: Signature = {
      ...signatureOf(c.req),
      origin: incoming.candidate ? "proposal" : "restore",
      source: { ...request.source, partial: !!request.picks },
      draftId: request.request,
    };
    // discarding and writing are two objects: the claim keeps a discarded proposal out of the document
    if (incoming.candidate) {
      const claimed = await claimCandidate(c.env, kind, id, incoming.candidate.id, request.request);
      if (claimed?.applying?.request !== request.request) fail(409, DECIDED);
    }
    let saved: LiveText;
    try {
      saved = await applyTo(c, kind, id, signature, (live, known) => {
        const result = checked(live, known ?? ideas);
        refuseLocked(result.broken, request.unlock ?? [], LOCKED);
        lost = result.lost;
        return result.content;
      });
    } catch (caughtError) {
      if (incoming.candidate) await releaseCandidate(c.env, kind, id, incoming.candidate.id, request.request);
      throw caughtError;
    }
    const when = "updatedAt" in saved ? saved.updatedAt : savedAt(saved);
    return await settle(await confirmRevision(c.env, kind, saved, when), saved, lost);
  })
  .post("/api/history/:kind/:id/candidates", jsonBody<Record<string, unknown>>(), async (c) => {
    const live = await liveDocument(c);
    const { kind, document } = live;
    const { id: sentId, base: sentBase, ...sent } = objectOrEmpty(c.req.valid("json"));
    let base: ProposalBase = liveBase(c.env, live);
    if (sentBase !== undefined) {
      const number = Number.isInteger(sentBase) ? Number(sentBase) : 0;
      const revision = (await readRevision(c.env, kind, document.id, number)) ?? fail(404, MISSING_REVISION);
      base = { content: revision.content, number: () => Promise.resolve(number) };
    }
    const id = typeof sentId === "string" && isContentId(sentId) ? sentId : undefined;
    const candidate = await propose(c.env, live, base, sent, { id, author: signatureOf(c.req).author });
    return sendJson(c, candidate);
  })
  .post("/api/history/:kind/:id/candidates/combine", jsonBody<CombineRequest>(), async (c) => {
    const live = await liveDocument(c);
    const { id, parts } = objectOrEmpty(c.req.valid("json"));
    const chosen =
      Array.isArray(parts) &&
      parts.every((part) => isPlainObject(part) && isPicks(part.picks) && !part.picks.some((pick) => "text" in pick))
        ? parts
        : [];
    const request = { id: String(id), parts: chosen as CombineRequest["parts"] };
    return sendJson(c, await combineCandidates(c.env, live, request, signatureOf(c.req).author));
  })
  .put("/api/history/:kind/:id/candidates/:candidate/favorite", jsonBody<{ favorite: boolean }>(), async (c) => {
    const { kind, document } = await liveDocument(c);
    const { favorite } = objectOrEmpty(c.req.valid("json"));
    if (typeof favorite !== "boolean") fail(400, "Decí si es favorita (favorite): true o false.");
    const id = c.req.param("candidate");
    const marked = isContentId(id) ? await markCandidate(c.env, kind, document.id, id, favorite === true) : null;
    return sendJson(c, marked ?? fail(404, MISSING_CANDIDATE));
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
  // what the person does not want to lose
  .post("/api/history/:kind/:id/protections", jsonBody<ProtectionDraft>(), async (c) => {
    const { kind, document } = await liveDocument(c);
    const sent = objectOrEmpty(c.req.valid("json"));
    return sendJson(c, {
      protections: await addProtection(c.env, kind, document.id, contentOf(kind, document), sent),
    });
  })
  .delete("/api/history/:kind/:id/protections/:protection", async (c) => {
    const { kind, document } = await liveDocument(c);
    if (signatureOf(c.req).author === "claude") fail(403, ONLY_THE_PERSON);
    return sendJson(c, {
      protections: await removeProtection(c.env, kind, document.id, c.req.param("protection")),
    });
  })
  // what is noted about some words, apart from the text and from the reading of the whole script
  .post("/api/history/:kind/:id/comments", jsonBody<CommentDraft>(), async (c) => {
    const { kind, document, at } = await liveDocument(c);
    const talked = { kind, id: document.id, content: contentOf(kind, document), stamp: versionStamp(kind, document) };
    const version = async () => (await confirmRevision(c.env, kind, document, at)).number;
    const sent = objectOrEmpty(c.req.valid("json"));
    const answered =
      sent.observation === undefined
        ? undefined
        : await observationOf(c.env, "partes" in document ? document : null, sent.observation);
    await addComment(c.env, talked, sent, signatureOf(c.req).author, answered, version);
    return sendJson(c, await notedOn(c.env, kind, document));
  })
  .post("/api/history/:kind/:id/comments/:comment/replies", jsonBody<{ id: string; text: string }>(), async (c) => {
    const { kind, document } = await liveDocument(c);
    const sent = objectOrEmpty(c.req.valid("json"));
    await replyToComment(c.env, kind, document.id, c.req.param("comment"), sent, signatureOf(c.req).author);
    return sendJson(c, await notedOn(c.env, kind, document));
  })
  .put("/api/history/:kind/:id/comments/:comment", jsonBody<CommentEdit>(), async (c) => {
    const { kind, document } = await liveDocument(c);
    if (signatureOf(c.req).author === "claude") fail(403, ONLY_THE_PERSON_SETTLES);
    await editComment(c.env, kind, document.id, c.req.param("comment"), objectOrEmpty(c.req.valid("json")));
    return sendJson(c, await notedOn(c.env, kind, document));
  })
  .delete("/api/history/:kind/:id/comments/:comment", async (c) => {
    const { kind, document } = await liveDocument(c);
    if (signatureOf(c.req).author === "claude") fail(403, ONLY_THE_PERSON_SETTLES);
    await removeComment(c.env, kind, document.id, c.req.param("comment"));
    return sendJson(c, await notedOn(c.env, kind, document));
  })
  // what the person writes about a version, never inside it
  .put("/api/history/:kind/:id/:number/mark", jsonBody<VersionMarkChange>(), async (c) => {
    const { kind, document } = await liveDocument(c);
    const change = checkedMark(objectOrEmpty(c.req.valid("json")));
    const { number } = await namedRevision(c.env, kind, document.id, c.req.param("number"));
    return sendJson(c, await changeMark(c.env, kind, document.id, number, change));
  })
  .get("/api/history/:kind/:id/:number/figures", async (c) => {
    const { kind, document } = await liveDocument(c);
    const { id } = document;
    const named = c.req.param("number");
    if (kind === "scenes") return fail(400, "Los indicadores de texto se consultan en Ideas y Guiones.");
    const revision = named === "now" ? null : await namedRevision(c.env, kind, id, named);
    const content = revision ? { ...revision.content, readingBasis: revision.readingBasis } : { ...document };
    return sendJson(c, await figuresOf(c.env, kind, id, content, revision?.number));
  })
  .get("/api/history/:kind/:id/:number", async (c) => {
    const { kind, document } = await liveDocument(c);
    return sendJson(c, await namedRevision(c.env, kind, document.id, c.req.param("number")));
  });
