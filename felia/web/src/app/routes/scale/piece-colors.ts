/**
 * The color of each kind of piece (the same on the sheet, the builder, the strips and the preview), and of each group's
 * arrows. They are CSS values for inline styles (each piece and group is colored by its data), over ReUI's tokens:
 * hook → `warning`, closing ext. → `info`, CTA → `success`, «ya lo vio» → `destructive`, action → `muted`, a new scene
 * → `foreground` on `background`.
 */
import type { CSSProperties } from "react";
import type { PieceType } from "../../api/queries/scale.ts";

/** A kind's line (`accent`), background and text. */
interface PieceColors {
  accent: string;
  background: string;
  text: string;
}

/**
 * A kind on a ReUI token: the token's line, its soft background (as ReUI's `-light` badges) and its dark text. The
 * background mixes in `oklab`: in `oklch` the white's hue (0) drags the mix toward pink.
 */
const onToken = (token: string): PieceColors => ({
  accent: `var(--${token})`,
  background: `color-mix(in oklab, var(--${token}) 14%, var(--background))`,
  text: `var(--${token}-foreground)`,
});

/** A kind's colors. */
export const PIECE_COLORS: Record<PieceType, PieceColors> = {
  hook: onToken("warning"),
  /*
   * The body (blue) and the offer (teal) keep a color of their own on purpose: the strip, the sheet and the builder
   * tell the kinds apart only by their color, and ReUI has no token left for them (its `info` is violet, the closing
   * ext.'s, and `primary` is violet too). Their values are data of the visualization, not of the page's look.
   */
  cuerpo: { accent: "#3B82F6", background: "#DBEAFE", text: "#1E40AF" },
  oferta: { accent: "#0D9488", background: "#CCFBF1", text: "#115E59" },
  cta: onToken("success"),
  ext: onToken("info"),
  rmk: onToken("destructive"),
  pausa: { accent: "var(--muted-foreground)", background: "var(--muted)", text: "var(--foreground)" },
  nuevo: { accent: "var(--foreground)", background: "var(--background)", text: "var(--foreground)" },
};

/** A piece's colors as an inline style (background, text and its left line). */
export const pieceStyle = (type: PieceType): CSSProperties => {
  const colors = PIECE_COLORS[type];
  return { background: colors.background, color: colors.text, borderLeftColor: colors.accent };
};

/** The arrows' color of the usual groups (a board can bring its own). */
const GROUP_COLORS: Record<string, string> = {
  frio: "var(--primary)",
  ext: PIECE_COLORS.ext.accent,
  pausa: PIECE_COLORS.pausa.accent,
  rmk: PIECE_COLORS.rmk.accent,
};
/** The colors given in order to the board's other groups. */
const GROUP_PALETTE = [
  "var(--primary)",
  PIECE_COLORS.ext.accent,
  PIECE_COLORS.pausa.accent,
  PIECE_COLORS.rmk.accent,
  PIECE_COLORS.oferta.accent,
  PIECE_COLORS.hook.accent,
  PIECE_COLORS.cta.accent,
];
/** A group that is not on the board. */
const NO_GROUP_COLOR = "var(--muted-foreground)";

/**
 * A group's color: its own (the board's data), the usual one, or one of the palette by its place.
 *
 * @param groups the board's groups.
 * @param id the group.
 * @returns a CSS color (for an inline style).
 */
export function groupColor(groups: readonly { id: string; color?: string }[], id: string): string {
  const index = groups.findIndex((group) => group.id === id);
  const group = groups[index];
  return (
    group?.color ||
    GROUP_COLORS[id] ||
    (index >= 0 ? (GROUP_PALETTE[index % GROUP_PALETTE.length] as string) : NO_GROUP_COLOR)
  );
}
