/** Contract between a movie and the engine. */
import type { ReactNode } from "react";

/** Stretch in seconds: includes the start and excludes the end. */
export type Span = readonly [start: number, end: number];
/** Start, end and text. `*word*` takes the accent color, `_word_` a heavier bone, and `\n` breaks the line. */
export type Subtitle = readonly [start: number, end: number, text: string];

export interface Movie {
  /** The shots (`<Shot>`), all mounted at once: each one shows during its span. */
  scenes: ReactNode;
  subtitles?: readonly Subtitle[];
  /** Stretches of large type: they carry no subtitle and no dark band below. */
  bareSpans?: readonly Span[];
  /** `soft` lets the scene show through under the subtitles, down to the bottom edge. The default closes to black. */
  band?: "solid" | "soft";
}

export const within = (time: number, [start, end]: Span) => time >= start && time < end;
