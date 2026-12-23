/** How a saved decision reads in the history, the editor and the request to Claude. */
import { expect, it } from "vitest";
import { describeChoices, PICTURE_DIMENSIONS } from "../../web/src/comun/comparison.ts";

it("names the whole picture the way the person chose it", () => {
  const picture = Object.fromEntries(PICTURE_DIMENSIONS.map((dimension) => [dimension, "alternative" as const]));
  expect(describeChoices({ ...picture, mix: "base" })).toEqual(["Imagen completa de B", "Mezcla de audio de A"]);
  expect(describeChoices({ ...picture, color: "base" })).toContain("Color de A");
});
