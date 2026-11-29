/**
 * The looks Contenido a escala repeats in several of its pieces, as Tailwind classes over Felia's tokens: the small
 * line above a title, the title of a dialog, the little pill with where an imported piece comes from, the «Claude» gold
 * chip, and the strip of the sending mascot. What only one piece uses stays in that piece.
 */

/** The small line above a title («Contenido a escala», «Vista previa · sin renderizar»). */
export const EYEBROW = "m-0 text-[12.5px] font-medium text-ink-mute";

/** A dialog's big title (Shrikhand). */
export const DIALOG_TITLE = "m-0 mt-1 font-serif text-[28px] leading-[1.08] [overflow-wrap:anywhere] sm:text-[31px]";

/** «↗ Otro contenido»: where an imported piece comes from. */
export const FROM_PILL =
  "inline-flex flex-none rounded-[4px] border border-ink/12 bg-white/75 px-[5px] py-px text-[10px] font-medium whitespace-nowrap text-ink-soft";

/** The soft gold of what waits for Claude or is on its way («Espera a Claude», «Renderizando»). */
export const GOLD_SOFT = "border border-gold-line bg-linear-to-b from-gold-from to-gold-to text-gold-ink";

/** A small plain action of a row or a list («Reintentar», «Abrir en Felia», «Copiar para Claude»). */
export const SMALL_ACTION = "h-auto rounded-lg px-[11px] py-1.5 text-[13px]";
