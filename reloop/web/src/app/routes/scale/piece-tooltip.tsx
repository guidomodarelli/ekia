/**
 * What a piece says, on hover and on keyboard focus: over a line of the sheet, a block of a strip or a builder chip, the
 * shared tooltip shows each piece's id, kind, where it is in the raw video, its text and its note.
 */
import { pieceLabel } from "../../../comun/scale-labels.ts";
import type { ReactElement } from "react";
import { Tooltip } from "../../../ui/tooltip.tsx";
import type { SheetPart } from "../../api/queries/scale.ts";
import { PIECE_TYPE_NAMES, mmss } from "./scale-model.ts";

/** Where a piece is, after its kind. */
function whereOf(piece: SheetPart): string {
  if (piece.donde) return ` · ${piece.donde}`;
  if (piece.t) return ` · ${mmss(piece.t[0])}–${mmss(piece.t[1])} de la grabación`;
  if (piece.falta) return piece.grabada ? " · grabada, sin editar" : " · falta";
  return "";
}

/**
 * Shows `pieces` next to `children` on hover. Without pieces, the child goes alone.
 *
 * @param props the pieces and the element they belong to (it must take a ref).
 * @returns the element with its tip.
 */
export function PieceTip({ pieces, children }: { pieces: readonly SheetPart[]; children: ReactElement }) {
  if (!pieces.length) return children;
  return (
    <Tooltip
      className="block max-w-80 leading-[1.45]"
      label={pieces.map((piece, index) => (
        <div key={`${piece.id}-${index}`} className={index ? "mt-2" : undefined}>
          <div className="mb-1 font-medium opacity-70">
            {pieceLabel(piece.id)}
            {pieceLabel(piece.id) === piece.id ? ` · ${PIECE_TYPE_NAMES[piece.tipo]}` : null}
            {whereOf(piece)}
          </div>
          <div>{piece.texto}</div>
          {piece.nota ? <div className="mt-1.5 text-warning">{piece.nota}</div> : null}
        </div>
      ))}
    >
      {children}
    </Tooltip>
  );
}
