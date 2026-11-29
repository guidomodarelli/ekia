/**
 * The Tailwind classes several Lite screens share: its top bar and the space it leaves for the iPhone's safe areas.
 * Only placement: the controls inside are the shared ones (`ui/`), with ReUI's look as it is.
 */

/** The top bar of the reel and the script: «Volver», a title cut to one line and its controls. */
export const TOP_BAR = "flex h-[52px] flex-none items-center gap-1.5 py-1 pr-2 pl-0.5";

/** The title of {@link TOP_BAR}. */
export const TOP_BAR_TITLE = "min-w-0 flex-1 truncate text-base font-semibold";

/** Room at the bottom for the iPhone's gesture bar (at least 22 px). */
export const BOTTOM_SAFE_AREA = "max(env(safe-area-inset-bottom,0px),22px)";
