/**
 * The loading mascot: the Editar con IA clapperboard (curso/marca/marca.py) in pixels. While something loads it walks in
 * place and opens and closes the clapperboard, like Claude's little mascot.
 */
import { useEffect, useState } from "react";

const PIXELS = [
  "..KKWWKKWWKKWWK.",
  ".K..............",
  ".KKWWKKWWKKWWKK.",
  ".OOOOOOOOOOOOOO.",
  ".OLLOOOOOOOOOOO.",
  ".OLOEEOOOOOEEOO.",
  "OOOOEPOOOOOEPOOO",
  "OOOOOOOOOOOOOOOO",
  ".OOOOOOKKOOOOOO.",
  ".OOOOOOOOOOOOOO.",
  "...OO......OO...",
  "...KK......KK...",
];
/**
 * The clapperboard's own colors: they are the brand's drawing (curso/marca/marca.py paints it with these), content and
 * not the page's look, so they stay as hex instead of ReUI's tokens.
 */
const PIXEL_COLORS: Record<string, string> = {
  K: "#15123a",
  W: "#ffffff",
  O: "#FF6B2C",
  L: "#FFB38A",
  E: "#ffffff",
  P: "#15123a",
};
/** How often it takes a step while walking. */
const STEP_MS = 130;
/** How far the clapperboard's top opens, in degrees. */
const OPEN_DEGREES = -26;

interface PixelRun {
  x: number;
  y: number;
  width: number;
  fill: string;
}

/** The runs of same-colored pixels of some rows (and columns), as rectangles. */
function pixelRuns(fromRow: number, toRow: number, fromColumn = 0, toColumn = 16): PixelRun[] {
  const runs: PixelRun[] = [];
  for (let y = fromRow; y < toRow; y++) {
    const row = PIXELS[y]!;
    let x = fromColumn;
    while (x < toColumn) {
      const pixel = row[x]!;
      if (pixel === ".") {
        x++;
        continue;
      }
      let width = 1;
      while (x + width < toColumn && row[x + width] === pixel) width++;
      runs.push({ x, y, width, fill: PIXEL_COLORS[pixel]! });
      x += width;
    }
  }
  return runs;
}

const TOP = pixelRuns(0, 1);
const BODY = pixelRuns(1, 10);
const LEFT_LEG = pixelRuns(10, 12, 0, 8);
const RIGHT_LEG = pixelRuns(10, 12, 8, 16);

function Runs({ runs }: { runs: PixelRun[] }) {
  return runs.map((run) => (
    <rect key={`${run.x}-${run.y}`} x={run.x} y={run.y} width={run.width} height="1" fill={run.fill} />
  ));
}

/**
 * Counts steps while `walking` is true (one every {@link STEP_MS}).
 *
 * @param walking whether the mascot walks now.
 * @returns the step count.
 */
function useSteps(walking: boolean): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!walking) return;
    const timer = setInterval(() => setTick((value) => value + 1), STEP_MS);
    return () => clearInterval(timer);
  }, [walking]);
  return tick;
}

/**
 * The mascot.
 *
 * @param props `walking` while something loads; `opened` (0 to 1) opens the top without walking (pull to refresh).
 * @returns the SVG.
 */
export function Mascot({
  walking = false,
  opened = 0,
  className,
}: {
  walking?: boolean;
  opened?: number;
  className?: string;
}) {
  const tick = useSteps(walking);
  const step = walking ? tick % 2 : 0;
  const topAngle = walking ? (tick % 6 < 2 ? OPEN_DEGREES : 0) : OPEN_DEGREES * opened;
  return (
    <svg
      className={className}
      viewBox="-1 -7 18 20"
      shapeRendering="crispEdges"
      aria-hidden="true"
      data-walking={walking ? "true" : "false"}
    >
      <g transform={`translate(0 ${step ? -1 : 0})`}>
        <g transform={`rotate(${topAngle} 2 1)`}>
          <Runs runs={TOP} />
        </g>
        <Runs runs={BODY} />
      </g>
      <g transform={`translate(0 ${step ? -1 : 0})`}>
        <Runs runs={LEFT_LEG} />
      </g>
      <g transform={`translate(0 ${walking && !step ? -1 : 0})`}>
        <Runs runs={RIGHT_LEG} />
      </g>
    </svg>
  );
}
