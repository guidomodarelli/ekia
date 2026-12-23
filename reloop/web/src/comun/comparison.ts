/** A shared time axis for two edits of the same material, in seconds. */
export const LETTERS = { base: "A", alternative: "B" } as const;
export type EditSource = keyof typeof LETTERS;
export const EDITS = Object.keys(LETTERS) as EditSource[];

export interface ComparisonVideo {
  id: string;
  title: string;
  /** Legacy uploads can lack a duration. The player also measures the actual files. */
  duration: number | null;
  /** Identifies the bytes in the library even if someone replaces a video under its original id. */
  etag: string;
}

export interface ComparisonMarker {
  source: EditSource;
  start: number;
  /** A comment anchored at a single point has no explicit end. */
  end: number | null;
  note: string;
}

export interface ComparisonPair {
  base: ComparisonVideo;
  alternative: ComparisonVideo;
}

export const EDIT_DIMENSIONS = {
  text: "Textos",
  framing: "Encuadre",
  motion: "Movimiento",
  graphics: "Gráficos",
  cuts: "Cortes",
  color: "Color",
  mix: "Mezcla de audio",
} as const;
export type EditDimension = keyof typeof EDIT_DIMENSIONS;
export type EditChoices = Partial<Record<EditDimension, EditSource>>;
export const REASON_LIMIT = 500;
export const DIMENSIONS = Object.keys(EDIT_DIMENSIONS) as EditDimension[];
export const PICTURE_DIMENSIONS = DIMENSIONS.filter((dimension) => dimension !== "mix");

export const WHOLE_PICTURE = "Imagen completa";

/** The edit that keeps every dimension of the picture, or undefined when they are mixed or one is missing. */
export const wholePictureOf = (choices: EditChoices): EditSource | undefined =>
  EDITS.find((source) => PICTURE_DIMENSIONS.every((dimension) => choices[dimension] === source));

/** Use identical labels and source order in the history and the integrated edit request. */
export function describeChoices(choices: EditChoices) {
  const picture = wholePictureOf(choices);
  const dimensions = DIMENSIONS.filter((dimension) => !picture || dimension === "mix");
  return [
    ...(picture ? [`${WHOLE_PICTURE} de ${LETTERS[picture]}`] : []),
    ...dimensions.flatMap((dimension) => {
      const source = choices[dimension];
      return source ? [`${EDIT_DIMENSIONS[dimension]} de ${LETTERS[source]}`] : [];
    }),
  ];
}

/** Both edits must contain the entire interval, including fractional seconds. */
export function validInterval(start: number, end: number, duration: number) {
  return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start < end && end <= duration;
}

/** An explicit choice changes only the named dimensions on [start, end). */
export interface EditSelection {
  start: number;
  end: number;
  choices: EditChoices;
  reason: string;
}

/** Pin both the review revision and the actual media the reviewer watched. */
export interface SelectionRequest extends EditSelection {
  revision: number;
  baseEtag: string;
  alternativeEtag: string;
}

export interface SavedSelection extends EditSelection {
  revision: number;
  savedBy: string;
  savedAt: string;
}

export interface Comparison extends ComparisonPair {
  revision: number;
  history: SavedSelection[];
  markers: ComparisonMarker[];
}

/** A non-overlapping interval. A null picture means that the image needs its editable layers. */
export interface ComparisonSegment {
  start: number;
  end: number;
  choices: EditChoices;
  picture: EditSource | null;
  mix: EditSource;
}

export interface ComparisonManifest {
  baseId: string;
  alternativeId: string;
  baseEtag: string;
  alternativeEtag: string;
  revision: number;
  mode: "layers" | "streams";
  segments: ComparisonSegment[];
}

/**
 * Reports the end of the shared time axis. Unmeasured videos must also be checked in the player.
 * @param pair - The two library edits.
 * @returns The shortest known duration in seconds, or Infinity for two legacy uploads.
 */
export function sharedDuration(pair: ComparisonPair) {
  return Math.min(pair.base.duration ?? Infinity, pair.alternative.duration ?? Infinity);
}
