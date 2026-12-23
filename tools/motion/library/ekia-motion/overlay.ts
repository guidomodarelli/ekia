/**
 * The dark band and the subtitles, drawn on a canvas that the engine composites on the GPU.
 * That way the finished frame is read straight from WebGL, without taking a screenshot of the page.
 */
import * as THREE from "three";
import { PALETTE } from "./palette";
import { FONT } from "./pieces";
import { FRAME_HEIGHT, FRAME_WIDTH } from "./frame";
import { within, type Movie } from "./movie";

/** Where the band starts, in pixels of the reel. */
export const OVERLAY_TOP = 1230;
const OVERLAY_HEIGHT = FRAME_HEIGHT - OVERLAY_TOP;
/** What Instagram leaves free next to its icons (x = 845) and above the user name (y = 1460). */
const CAPTION_LEFT = 130, CAPTION_RIGHT = 845;
const CAPTION_CENTER = (CAPTION_LEFT + CAPTION_RIGHT) / 2, FONT_SIZE = 52, LINE_RATIO = 1.2;
/** Two lines of any size end here, above the user name. */
const CAPTION_BOTTOM = 1390 - OVERLAY_TOP + FONT_SIZE * LINE_RATIO;
/** Over a visible scene the letters carry a dark outline, as a share of their size. */
const OUTLINE = 0.16;
const REGULAR = 600, STRONG = 800, FADE_SECONDS = 0.1, FIRST_FRAME_OPACITY = 0.34;
/** Usable subtitle width: two lines of about 28 characters. */
export const CAPTION_WIDTH = CAPTION_RIGHT - CAPTION_LEFT;

/** Pixels below the start of the band and opacity in hexadecimal: the soft one is darkest behind the subtitles. */
const BANDS = {
  solid: [[90, "d9"], [230, "ff"]],
  soft: [[90, "b8"], [230, "bf"], [420, "8c"], [OVERLAY_HEIGHT, "a6"]],
} as const;

interface Piece { text: string; color: string; weight: number }

/** Splits a line into pieces with their color and weight. */
export function parseLine(line: string): Piece[] {
  return line.split(/(\*.+?\*|_.+?_)/).filter(Boolean).map((part) => {
    if (/^\*.+\*$/.test(part)) return { text: part.slice(1, -1), color: PALETTE.accent, weight: STRONG };
    if (/^_.+_$/.test(part)) return { text: part.slice(1, -1), color: PALETTE.bone, weight: STRONG };
    return { text: part, color: PALETTE.bone, weight: REGULAR };
  });
}

/** Returns the texture and the function that prepares it for an instant. It redraws only when something changed. */
export function createOverlay({ subtitles = [], bareSpans = [], band: bandStyle = "solid", captionSize = FONT_SIZE }: Movie) {
  const lineHeight = captionSize * LINE_RATIO, captionMiddle = CAPTION_BOTTOM - lineHeight;
  const canvas = document.createElement("canvas");
  canvas.width = FRAME_WIDTH; canvas.height = OVERLAY_HEIGHT;
  const context = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.premultiplyAlpha = true; texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  context.letterSpacing = `${-0.012 * captionSize}px`; context.lineJoin = "round"; context.textBaseline = "alphabetic";

  const drawBand = () => {
    const band = context.createLinearGradient(0, 0, 0, OVERLAY_HEIGHT);
    band.addColorStop(0, `${PALETTE.background}00`);
    for (const [y, opacity] of BANDS[bandStyle]) band.addColorStop(y / OVERLAY_HEIGHT, `${PALETTE.background}${opacity}`);
    context.fillStyle = band; context.fillRect(0, 0, FRAME_WIDTH, OVERLAY_HEIGHT);
  };
  const measure = (pieces: Piece[]) => {
    const widths = pieces.map(({ text: words, weight }) => {
      context.font = `${weight} ${captionSize}px ${FONT}`;
      return context.measureText(words).width;
    });
    return { widths, width: widths.reduce((total, part) => total + part, 0) };
  };
  // Every line is checked before the first frame: a render takes minutes and must not stop halfway for this.
  for (const [, , text] of subtitles) {
    const lines = text.split("\n"), top = captionMiddle - lines.length / 2 * lineHeight;
    if (top < 0) throw new Error(`overlay:createOverlay: el subtítulo «${lines.join(" ")}» se sale ${Math.ceil(-top)} px por arriba de la franja con captionSize ${captionSize}. Usá un tamaño menor o menos líneas.`);
  }
  for (const [, , text] of subtitles) for (const pieces of text.split("\n").map(parseLine)) {
    const { width } = measure(pieces);
    if (width > CAPTION_WIDTH) throw new Error(`overlay:createOverlay: el subtítulo «${pieces.map((piece) => piece.text).join("")}» mide ${Math.round(width)} px y entran ${CAPTION_WIDTH}. Cortá la línea con \\n.`);
  }
  const drawCaption = (text: string) => {
    const lines = text.split("\n").map(parseLine);
    lines.forEach((pieces, index) => {
      const { widths, width } = measure(pieces);
      const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = context.measureText("x");
      const top = captionMiddle + (index - lines.length / 2) * lineHeight;
      let x = CAPTION_CENTER - width / 2;
      pieces.forEach(({ text: words, color, weight }, position) => {
        context.font = `${weight} ${captionSize}px ${FONT}`; context.fillStyle = color;
        const baseline = Math.round(top + (lineHeight - ascent - descent) / 2 + ascent);
        if (bandStyle === "soft") { context.strokeStyle = PALETTE.background; context.lineWidth = captionSize * OUTLINE; context.strokeText(words, x, baseline); }
        context.fillText(words, x, baseline);
        x += widths[position];
      });
    });
  };

  let shown = "";
  const update = (time: number) => {
    const bare = bareSpans.some((span) => within(time, span));
    const entry = bare ? undefined : subtitles.find(([start, end]) => within(time, [start, end]));
    const opacity = entry ? Math.min(1, (time - entry[0]) / FADE_SECONDS + FIRST_FRAME_OPACITY) : 0;
    const state = `${bare}|${opacity}|${entry?.[2] ?? ""}`;
    if (state === shown) return;
    shown = state;
    context.clearRect(0, 0, FRAME_WIDTH, OVERLAY_HEIGHT);
    if (!bare) drawBand();
    if (entry) { context.globalAlpha = opacity; drawCaption(entry[2]); context.globalAlpha = 1; }
    texture.needsUpdate = true;
  };
  return { texture, update };
}
