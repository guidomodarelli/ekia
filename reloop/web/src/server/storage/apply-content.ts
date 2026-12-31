/**
 * Brings a text to the live document: an older revision or a proposal, whole or only the pieces that were picked. What
 * belongs to the document and not to its text stays (its conversation, its state, its recording), and nothing here
 * approves: a script that was ready to record goes back to review when its words change.
 */
import { automaticHookCard } from "../../comun/script-review.ts";
import { picksFor } from "../../comun/document-diff.ts";
import { combineParts, contentFrom, PickError, piecesOf, separation, type Pick } from "../../comun/document-pieces.ts";
import type { ApplyPreview, DocumentKind, PendingPlace, RevisionContent } from "../../comun/revisions.ts";
import { fail } from "../http.ts";
import { oneLine, paragraphText, visibleText, withinLimit } from "./document-text.ts";
import { MAX_BODY_LENGTH, MAX_TITLE_LENGTH, type Idea } from "./ideas.ts";
import type { IdeaLink } from "./idea-links.ts";
import {
  MAX_POST_DESCRIPTION_LENGTH,
  MAX_SCRIPT_TITLE_LENGTH,
  preClean,
  replaceScriptContent,
  type Script,
} from "./preproduction.ts";
import { boardWithContent, cleanDirection } from "./scenes.ts";
import type { SceneBoard } from "../../comun/scenes.ts";

/** What is still there, to leave out the references to what was deleted. */
export interface Alive {
  ideas: ReadonlySet<string>;
  episode: (id: string) => boolean;
}

const CHOOSE_PLACE = "Cambió el orden del documento. Elegí dónde va cada frase marcada.";

/** Parts of two versions can go over the longest text together. @throws a 400 then, also in the preview. */
function withinLimits(kind: DocumentKind, content: RevisionContent): RevisionContent {
  // a part of a proposal can name a scene or a datum that the rest does not have
  if (kind === "scenes") return { ...cleanDirection(content) };
  const [length, limit] =
    kind === "ideas"
      ? [String(content.body ?? "").length, MAX_BODY_LENGTH]
      : [visibleText(content.descripcion).length, MAX_POST_DESCRIPTION_LENGTH];
  if (length > limit) fail(400, `El texto quedaría con ${length} caracteres y van hasta ${limit}. Elegí menos partes.`);
  return content;
}

/** The content after bringing `source`, before looking at its references. @throws a 422 with the places to choose. */
export function mergeContent(
  kind: DocumentKind,
  current: RevisionContent,
  source: RevisionContent,
  picks: readonly Pick[] | undefined,
): RevisionContent {
  return picks ? combineContent(kind, current, [{ source, picks }]) : source;
}

/** The content with parts of one or more texts. @throws a 422 with the places to choose, or a 400 when they clash. */
export function combineContent(
  kind: DocumentKind,
  current: RevisionContent,
  parts: readonly { source: RevisionContent; picks: readonly Pick[] }[],
): RevisionContent {
  const open = piecesOf(kind, current);
  const pending: PendingPlace[] = [];
  const placed = parts.map(({ source, picks }) => {
    const other = piecesOf(kind, source);
    const settledPicks = picks.flatMap((pick): Pick[] => {
      if (!("from" in pick) || pick.place) return [pick];
      const settled = picksFor(pick.list, other.lists[pick.list] ?? [], open.lists[pick.list] ?? [], pick.from, false);
      if (!settled) pending.push({ list: pick.list, from: pick.from });
      return settled ?? [pick];
    });
    // Resolve positions against the unedited proposal. Only its local copy receives the person's words.
    for (const pick of picks) {
      if (!("text" in pick) || pick.text === undefined) continue;
      const text = kind === "scripts" ? preClean(pick.text) : paragraphText(pick.text);
      if (!(kind === "scripts" ? visibleText(text) : text)) fail(400, "Escribí un texto para el cambio elegido.");
      if ("field" in pick) {
        if (pick.field !== (kind === "scripts" ? "titulo" : "title")) fail(400, "Solo podés editar el título.");
        if (kind === "scripts" && visibleText(other.fields[pick.field]) === pick.text) continue;
        if (kind === "scripts") withinLimit(visibleText(text), MAX_SCRIPT_TITLE_LENGTH, "El título");
        other.fields[pick.field] =
          kind === "scripts" ? text : withinLimit(oneLine(text), MAX_TITLE_LENGTH, "El título");
      } else {
        const piece = other.lists[pick.list]?.[pick.from];
        if (!piece) return fail(400, "Esa frase no está en la propuesta.");
        if (kind === "scripts" && visibleText(piece.text) === pick.text) continue;
        if (pick.list === "openings" && piece.extra.placa && piece.extra.placa === automaticHookCard(piece.text))
          piece.extra.placa = automaticHookCard(text);
        piece.text = pick.list === "body" ? text + separation(piece.text) : text;
      }
    }
    return { source: other, picks: settledPicks };
  });
  if (pending.length) fail(422, CHOOSE_PLACE, { places: pending });
  try {
    return withinLimits(kind, contentFrom(kind, combineParts(open, placed)));
  } catch (caughtError) {
    if (caughtError instanceof PickError) fail(400, caughtError.message);
    throw caughtError;
  }
}

/** The idea with that text. Its first dictation and what was merged into it are receipts, so they stay. */
export function ideaWithContent(idea: Idea, content: RevisionContent, now: string): Idea {
  const { title, body, tags, links } = content as Partial<Idea>;
  return {
    ...idea,
    // an idea that was organized never goes back to waiting for a title
    title: title || idea.title,
    body: body ?? "",
    tags: tags ?? [],
    links: links ?? [],
    // its first title organizes it, as when it is written by hand
    organizedAt: idea.organizedAt ?? (title ? now : null),
    updatedAt: now,
  };
}

/** Leaves out the references to what is not there any more and says which ones. */
export function settleReferences(kind: DocumentKind, id: string, content: RevisionContent, alive: Alive): ApplyPreview {
  if (kind === "scenes") return { content, lost: [] };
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
    delete settled.idea_revision;
    lost.push("El vínculo con la idea de la que salió, porque se borró");
  }
  if (content.episodio_id && !alive.episode(String(content.episodio_id))) {
    settled.episodio_id = "";
    lost.push("El vínculo con el episodio de la serie, porque se borró");
  }
  return { content: settled, lost };
}

/** The live document with the content of a preview. */
export const documentWithContent = <Doc extends Idea | Script | SceneBoard>(
  kind: DocumentKind,
  document: Doc,
  content: RevisionContent,
  now: string,
): Doc =>
  (kind === "ideas"
    ? ideaWithContent(document as Idea, content, now)
    : kind === "scenes"
      ? boardWithContent(document as SceneBoard, content)
      : replaceScriptContent(document as Script, content)) as Doc;
