/**
 * The drawings Contenido a escala uses: the spark of everything that asks Claude for something, the note, importing,
 * the builder, and the pixel mascot that jumps while a request goes to Claude. All decorative (`aria-hidden`).
 */
import { For } from "solid-js";
import type { JSX } from "@solidjs/web";

/** The gold buttons' spark. */
export const SparkIcon = (props: { size?: number }): JSX.Element => (
  <svg width={props.size ?? 14} height={props.size ?? 14} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2l2.2 6.3L21 10.5l-6.8 2.2L12 20l-2.2-7.3L3 10.5l6.8-2.2z" />
  </svg>
);

/** A note for Claude. */
export const NoteIcon = (): JSX.Element => (
  <svg
    width="13"
    height="13"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M4 4h16v11l-5 5H4z" />
    <path d="M15 20v-5h5" />
    <path d="M8 9h8M8 13h5" />
  </svg>
);

/** «Importar de otro contenido». */
export const ImportIcon = (): JSX.Element => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3v11m0 0-4-4m4 4 4-4" />
    <path d="M4 15v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3" />
  </svg>
);

/** «Armá una variante». */
export const BuilderIcon = (): JSX.Element => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    aria-hidden="true"
  >
    <rect x="3" y="4" width="7" height="7" rx="1.5" />
    <rect x="14" y="4" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <path d="M17.5 14v7M14 17.5h7" />
  </svg>
);

/** The search glass of the importer. */
export const SearchIcon = (): JSX.Element => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);

/** An arrow to the right («Abrir la carpeta …»). */
export const ArrowIcon = (): JSX.Element => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
    <path d="M5 12h14m-5-5 5 5-5 5" />
  </svg>
);

/** The mascot's pixels: [x, y, width, color]. */
const MASCOT_PIXELS: [number, number, number, string][] = [
  [2, 0, 2, "#15123a"],
  [4, 0, 2, "#ffffff"],
  [6, 0, 2, "#15123a"],
  [8, 0, 2, "#ffffff"],
  [10, 0, 2, "#15123a"],
  [12, 0, 2, "#ffffff"],
  [14, 0, 1, "#15123a"],
  [1, 1, 1, "#15123a"],
  [1, 2, 2, "#15123a"],
  [3, 2, 2, "#ffffff"],
  [5, 2, 2, "#15123a"],
  [7, 2, 2, "#ffffff"],
  [9, 2, 2, "#15123a"],
  [11, 2, 2, "#ffffff"],
  [13, 2, 2, "#15123a"],
  [1, 3, 14, "#FF6B2C"],
  [1, 4, 1, "#FF6B2C"],
  [2, 4, 2, "#FFB38A"],
  [4, 4, 11, "#FF6B2C"],
  [1, 5, 1, "#FF6B2C"],
  [2, 5, 1, "#FFB38A"],
  [3, 5, 1, "#FF6B2C"],
  [4, 5, 2, "#ffffff"],
  [6, 5, 5, "#FF6B2C"],
  [11, 5, 2, "#ffffff"],
  [13, 5, 2, "#FF6B2C"],
  [0, 6, 4, "#FF6B2C"],
  [4, 6, 1, "#ffffff"],
  [5, 6, 1, "#15123a"],
  [6, 6, 5, "#FF6B2C"],
  [11, 6, 1, "#ffffff"],
  [12, 6, 1, "#15123a"],
  [13, 6, 3, "#FF6B2C"],
  [0, 7, 16, "#FF6B2C"],
  [1, 8, 6, "#FF6B2C"],
  [7, 8, 2, "#15123a"],
  [9, 8, 6, "#FF6B2C"],
  [1, 9, 14, "#FF6B2C"],
  [3, 10, 2, "#FF6B2C"],
  [11, 10, 2, "#FF6B2C"],
  [3, 11, 2, "#15123a"],
  [11, 11, 2, "#15123a"],
];

/** The pixel mascot (Felia's cat) that jumps while something goes to Claude. */
export const Mascot = (props: { class?: string | undefined }): JSX.Element => (
  <svg
    class={props.class}
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 16 12"
    shape-rendering="crispEdges"
    aria-hidden="true"
  >
    <For each={MASCOT_PIXELS}>
      {(pixel) => <rect x={pixel[0]} y={pixel[1]} width={pixel[2]} height="1" fill={pixel[3]} />}
    </For>
  </svg>
);
