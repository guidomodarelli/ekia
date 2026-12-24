/** Names shared by the board, the variant builder and the queue. Stored identifiers stay unchanged. */
export const SCALE_TITLE = "Variantes de video";
export const CUTS_ONLY = "Solo cortes";
export const GENERATE_VIDEO = "Generar con Claude";
/** Maximum title length for a variant sent to the queue. */
export const JOB_NAME_LENGTH = 120;

// scale.py can extract both a call to action in the body (CTA1) and a distinct ending (CIERRE1).
const PIECES: Record<string, string> = { H: "Gancho", C: "Cuerpo", O: "Oferta", CTA: "Cierre", CIERRE: "Final" };

/**
 * Expands the kit's piece codes for display, leaving custom names and the IDs used by drafts and Claude intact.
 *
 * @param id The ID on the source sheet.
 * @returns The label for this piece.
 */
export function pieceLabel(id = ""): string {
  if (id === "H?") return "Gancho ganador";
  if (id === "CTA") return "Cierre";
  return id.replace(/^([A-Z]+)(\d+)$/, (code, prefix: string, number: string) =>
    PIECES[prefix] ? `${PIECES[prefix]} ${number}` : code,
  );
}

/** The same explanation for an unavailable piece in the builder and in a rejected request. */
export function missingPieceReason(piece: { id: string; grabada?: boolean }): string {
  const reason = piece.grabada ? "todavía no está editada" : "todavía no está grabada";
  return `${pieceLabel(piece.id)} ${reason}: sacala para generar el video`;
}
