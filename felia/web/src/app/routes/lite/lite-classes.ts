/**
 * The Tailwind classes several Lite screens share (over the shared `Button`): Lite's big touch buttons, its top bar and
 * the space it leaves for the iPhone's safe areas.
 */

/** The main action of a phone screen: ink on paper, big enough for a thumb. */
export const INK_BUTTON =
  "rounded-[14px] border-ink bg-ink text-base font-semibold text-paper hover:border-ink hover:bg-ink/90 disabled:opacity-45";

/** A Lite button with a line (the other action next to the main one). */
export const LINE_BUTTON = "rounded-[14px] border-line bg-white text-base font-semibold disabled:opacity-45";

/** The top bar of the reel and the script: «Volver», a title cut to one line and its controls. */
export const TOP_BAR = "flex h-[52px] flex-none items-center gap-1.5 py-1 pr-2 pl-0.5";

/** The title of {@link TOP_BAR}. */
export const TOP_BAR_TITLE = "min-w-0 flex-1 truncate text-base font-semibold";

/** Room at the bottom for the iPhone's gesture bar (at least 22 px). */
export const BOTTOM_SAFE_AREA = "max(env(safe-area-inset-bottom,0px),22px)";

/** A filter chip (a button with `aria-pressed`): white with a line, violet when it is the chosen one. */
export const FILTER_CHIP =
  "h-9 flex-none rounded-full border-line bg-white px-3.5 text-sm font-medium whitespace-nowrap aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white hover:aria-pressed:bg-brand [&_b]:font-medium [&_b]:text-ink-mute aria-pressed:[&_b]:text-white/75";

/** The row of {@link FILTER_CHIP}s, scrolling sideways without a bar. */
export const FILTER_CHIPS = "flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

/** A list's text when it has nothing to show. */
export const EMPTY_TEXT = "px-4 py-7 text-center text-sm text-ink-mute";
