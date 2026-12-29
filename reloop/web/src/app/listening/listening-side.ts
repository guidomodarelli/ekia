/** A script, or one of its openings, as something to hear beside another. */
import { automaticHookCard } from "../../comun/script-review.ts";
import type { RevisionContent } from "../../comun/revisions.ts";
import { piecesOf, type Piece } from "../../comun/document-pieces.ts";
import type { Shot } from "../../server/storage/shots.ts";
import { planShot } from "../routes/preproduction/camera/shot-plan.ts";
import { shotInstruction } from "../routes/preproduction/camera/shot-words.ts";
import { plainTextOf } from "../routes/preproduction/script-text.ts";

export interface ListeningSide {
  id: string;
  /** «Gancho 2», «V3», «Opción 1». */
  name: string;
  opening: string;
  /** What is said after it. */
  rest: readonly string[];
  /** What the first image shows, or nothing when the script does not say. */
  image: string;
}

/** The first thing that is seen: what the person does and what is written on screen. */
function firstImageOf({ text, extra }: Piece, wordsPerSecond: number): string {
  const [shot] = (extra.tomas ?? []) as Shot[];
  const card = plainTextOf(extra.placa as string | undefined).trim();
  // the card is the hook itself until someone writes another one
  const written = card && card !== plainTextOf(automaticHookCard(text)).trim() ? `En pantalla dice «${card}».` : "";
  const action = shot && (shot.accion?.trim() || shotInstruction(planShot(shot, { text, wordsPerSecond })));
  return [action, written].filter(Boolean).join(" ");
}

function sideOf(id: string, name: string, opening: Piece, rest: readonly string[], pace: number): ListeningSide {
  return { id, name, opening: plainTextOf(opening.text), rest, image: firstImageOf(opening, pace) };
}

function partsOf(content: RevisionContent) {
  const { openings = [], lines = [], closings = [] } = piecesOf("scripts", content).lists;
  return { openings, rest: [...lines, ...closings.slice(0, 1)].map(({ text }) => plainTextOf(text)) };
}

/** Each opening of a script, before the same words. */
export function openingSides(content: RevisionContent, pace: number): ListeningSide[] {
  const { openings, rest } = partsOf(content);
  return openings.flatMap((opening, index) =>
    opening.text.trim() ? [sideOf(`hook-${index + 1}`, `Gancho ${index + 1}`, opening, rest, pace)] : [],
  );
}

/** A whole version, with the opening it was saved with. */
export function versionSide(id: string, name: string, content: RevisionContent, pace: number): ListeningSide {
  const { openings, rest } = partsOf(content);
  return sideOf(id, name, openings[0] ?? { text: "", extra: {} }, rest, pace);
}
