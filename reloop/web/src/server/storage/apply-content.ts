/**
 * Brings a text to the live document: an older revision or a proposal, whole or only the pieces that were picked. What
 * belongs to the document and not to its text stays (its conversation, its state, its recording), and nothing here
 * approves: a script that was ready to record goes back to review when its words change.
 */
import { picksFor } from "../../comun/document-diff.ts";
import { applyPicks, contentFrom, PickError, piecesOf, type Pick } from "../../comun/document-pieces.ts";
import type { ApplyPreview, DocumentKind, PendingPlace, RevisionContent } from "../../comun/revisions.ts";
import { fail } from "../http.ts";
import { MAX_BODY_LENGTH, type Idea } from "./ideas.ts";
import type { IdeaLink } from "./idea-links.ts";
import { replaceScriptContent, type Script } from "./preproduction.ts";

/** What is still there, to leave out the references to what was deleted. */
export interface Alive {
  ideas: ReadonlySet<string>;
  episode: (id: string) => boolean;
}

const CHOOSE_PLACE = "Cambió el orden del documento. Elegí dónde va cada frase marcada.";

/** The content after bringing `source`, before looking at its references. @throws a 422 with the places to choose. */
export function mergeContent(
  kind: DocumentKind,
  current: RevisionContent,
  source: RevisionContent,
  picks: readonly Pick[] | undefined,
): RevisionContent {
  if (!picks) return source;
  const open = piecesOf(kind, current);
  const other = piecesOf(kind, source);
  const pending: PendingPlace[] = [];
  const placed = picks.flatMap((pick): Pick[] => {
    if (!("from" in pick) || pick.place) return [pick];
    const settled = picksFor(pick.list, other.lists[pick.list] ?? [], open.lists[pick.list] ?? [], pick.from, false);
    if (!settled) pending.push({ list: pick.list, from: pick.from });
    return settled ?? [pick];
  });
  if (pending.length) fail(422, CHOOSE_PLACE, { places: pending });
  try {
    return contentFrom(kind, applyPicks(open, other, placed));
  } catch (caughtError) {
    if (caughtError instanceof PickError) fail(400, caughtError.message);
    throw caughtError;
  }
}

/** The idea with that text. Its first dictation and what was merged into it are receipts, so they stay. */
export function ideaWithContent(idea: Idea, content: RevisionContent, now: string): Idea {
  const { title, body = "", tags, links } = content as Partial<Idea>;
  if (body.length > MAX_BODY_LENGTH)
    fail(400, `El texto quedaría con ${body.length} caracteres y van hasta ${MAX_BODY_LENGTH}. Elegí menos partes.`);
  return {
    ...idea,
    // an idea that was organized never goes back to waiting for a title
    title: title || idea.title,
    body,
    tags: tags ?? [],
    links: links ?? [],
    updatedAt: now,
  };
}

/** Leaves out the references to what is not there any more and says which ones. */
export function settleReferences(kind: DocumentKind, id: string, content: RevisionContent, alive: Alive): ApplyPreview {
  if (kind === "ideas") {
    const links = (content.links as IdeaLink[] | undefined) ?? [];
    const kept = links.filter((link) => link.id !== id && alive.ideas.has(link.id));
    const gone = links.length - kept.length;
    return {
      content: { ...content, links: kept },
      lost: gone ? [gone === 1 ? "El vínculo con una idea borrada" : `Los vínculos con ${gone} ideas borradas`] : [],
    };
  }
  const settled = { ...content };
  const lost: string[] = [];
  if (content.idea_id && !alive.ideas.has(String(content.idea_id))) {
    settled.idea_id = "";
    lost.push("El vínculo con la idea de la que salió, porque se borró");
  }
  if (content.episodio_id && !alive.episode(String(content.episodio_id))) {
    settled.episodio_id = "";
    lost.push("El vínculo con el episodio de la serie, porque se borró");
  }
  return { content: settled, lost };
}

/** The live document with the content of a preview. */
export const documentWithContent = <Doc extends Idea | Script>(
  kind: DocumentKind,
  document: Doc,
  content: RevisionContent,
  now: string,
): Doc =>
  (kind === "ideas"
    ? ideaWithContent(document as Idea, content, now)
    : replaceScriptContent(document as Script, content)) as Doc;
