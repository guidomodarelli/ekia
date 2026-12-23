/** How a saved decision reads in the history, the editor and the request to Claude. */
import { expect, it } from "vitest";
import { describeChoices, PICTURE_DIMENSIONS } from "../../web/src/comun/comparison.ts";

it("names the whole picture the way the person chose it", () => {
  const picture = Object.fromEntries(PICTURE_DIMENSIONS.map((dimension) => [dimension, "alternative" as const]));
  expect(
    describeChoices({ ...picture, mix: "base" }),
    "ERROR: La imagen completa se cuenta parte por parte. POR QUÉ: la persona tocó un solo botón y tiene que reconocer su elección. CÓMO: revisá wholePictureOf en web/src/comun/comparison.ts.",
  ).toEqual(["Imagen completa de B", "Mezcla de audio de A"]);
  expect(
    describeChoices({ ...picture, color: "base" }),
    "ERROR: Se pierde la parte elegida aparte. POR QUÉ: Claude armaría otra versión. CÓMO: describeChoices (web/src/comun/comparison.ts) solo agrupa si todas las partes son de la misma edición.",
  ).toContain("Color de A");
});
