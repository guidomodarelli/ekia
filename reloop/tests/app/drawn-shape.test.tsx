/**
 * A drawn shape (a comment's mark on the video or on a slide of the Estudio) as SVG: each tool gives its elements with
 * SVG's attribute names (`stroke-width`, not React's `strokeWidth` written as is), in the shape's color, and the text
 * tool writes its text.
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DrawnShape } from "../../web/src/app/components/drawn-shape.tsx";
import type { DrawShape } from "../../web/src/app/routes/video/model/video-meta.ts";

afterEach(() => cleanup());

/** Paints a shape in a 200 × 100 layer and returns the layer. */
function paint(shape: DrawShape): SVGSVGElement {
  const { container } = render(
    <svg viewBox="0 0 200 100">
      <DrawnShape shape={shape} width={200} height={100} />
    </svg>,
  );
  return container.querySelector("svg")!;
}

describe("drawn shapes", () => {
  it("paints a rectangle, an ellipse and a pen stroke with SVG's attribute names, in the shape's color", () => {
    const rectangle = paint({ tool: "rect", color: "#EF4444", x1: 0.1, y1: 0.2, x2: 0.5, y2: 0.6 }).querySelector(
      "rect",
    );
    expect(rectangle?.getAttribute("stroke")).toBe("#EF4444");
    expect(rectangle?.getAttribute("stroke-width")).toBeTruthy();
    expect(rectangle?.getAttribute("width")).toBe("80");

    expect(
      paint({ tool: "ellipse", color: "#22C55E", x1: 0, y1: 0, x2: 1, y2: 1 }).querySelector("ellipse"),
    ).toBeTruthy();

    const stroke = paint({
      tool: "pen",
      color: "#3B82F6",
      pts: [
        [0, 0],
        [0.5, 0.5],
      ],
    }).querySelector("polyline");
    expect(stroke?.getAttribute("points")).toBe("0,0 100,50");
    expect(stroke?.getAttribute("stroke-linecap")).toBe("round");
  });

  it("paints an arrow as its line and its head, and writes the text tool's text", () => {
    const arrow = paint({ tool: "arrow", color: "#EF4444", x1: 0, y1: 0, x2: 1, y2: 1 });
    expect(arrow.querySelector("line")).toBeTruthy();
    expect(arrow.querySelector("polygon")?.getAttribute("fill")).toBe("#EF4444");

    const text = paint({ tool: "text", color: "#EF4444", x1: 0.5, y1: 0.5, x2: 0.5, y2: 0.5, text: "más grande" });
    expect(text.querySelector("text")?.textContent).toBe("más grande");
  });
});
