/**
 * The color of each kind of piece (the same on the sheet, the builder, the strips and the preview), and of each group's
 * arrows.
 */
import type { JSX } from "@solidjs/web";
import type { PieceType } from "../../api/queries/scale.ts";

/** A kind's line (`accent`), background and text. */
export const PIECE_COLORS: Record<PieceType, { accent: string; background: string; text: string }> = {
  hook: { accent: "#D97706", background: "#FEF3C7", text: "#92400E" },
  cuerpo: { accent: "#3B82F6", background: "#DBEAFE", text: "#1E40AF" },
  oferta: { accent: "#0D9488", background: "#CCFBF1", text: "#115E59" },
  cta: { accent: "#16A34A", background: "#DCFCE7", text: "#166534" },
  ext: { accent: "#8B5CF6", background: "#EDE9FE", text: "#5B21B6" },
  rmk: { accent: "#E11D48", background: "#FFE4E6", text: "#9F1239" },
  pausa: { accent: "#475569", background: "#E2E8F0", text: "#1E293B" },
  nuevo: { accent: "#121215", background: "#fff", text: "#121215" },
};

/** A piece's colors as an inline style (background, text and its left line). */
export const pieceStyle = (type: PieceType): JSX.CSSProperties => {
  const colors = PIECE_COLORS[type];
  return { background: colors.background, color: colors.text, "border-left-color": colors.accent };
};

/** The arrows' color of the usual groups (a board can bring its own). */
const GROUP_COLORS: Record<string, string> = { frio: "#6c58e6", ext: "#8B5CF6", pausa: "#475569", rmk: "#E11D48" };
/** The colors given in order to the board's other groups. */
const GROUP_PALETTE = ["#6c58e6", "#8B5CF6", "#475569", "#E11D48", "#0D9488", "#D97706", "#16A34A"];

/**
 * A group's color: its own, the usual one, or one of the palette by its place.
 *
 * @param groups the board's groups.
 * @param id the group.
 * @returns a CSS color.
 */
export function groupColor(groups: readonly { id: string; color?: string }[], id: string): string {
  const index = groups.findIndex((group) => group.id === id);
  const group = groups[index];
  return (
    group?.color ||
    GROUP_COLORS[id] ||
    (index >= 0 ? (GROUP_PALETTE[index % GROUP_PALETTE.length] as string) : "#7b798e")
  );
}
