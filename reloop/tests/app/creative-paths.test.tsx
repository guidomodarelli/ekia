import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PromiseCheck } from "../../web/src/app/history/creative-paths.tsx";
import { piecesOf } from "../../web/src/comun/document-pieces.ts";

afterEach(cleanup);
it.each([
  ["Compará dos títulos.", "Solo se ve un título.", true],
  ["Compará dos títulos.", "Hay un solo título. No aparece el segundo.", true],
  ["Compará dos títulos.", "Hay un solo título y no aparece el segundo.", true],
  ["Compará dos títulos.", "Hay un solo título y nunca se ve el segundo.", true],
  ["Compará dos títulos.", "Hay un solo título y tampoco aparece el segundo.", true],
  ["Compará dos títulos.", "Hay un solo título. No se ve el segundo.", true],
  ["Compará dos títulos.", "Hay un solo título. Aparece el segundo precio.", true],
  ["Compará dos títulos.", "No hay un solo título. Hay dos títulos.", false],
  ["Compará dos títulos.", "Al principio hay un solo título. Después aparece el segundo título.", false],
  ["Compará dos títulos.", "Mostrá el primero y el segundo.", false],
  ["Te muestro dos ofertas.", "Hay una sola oferta.", true],
  ["Te muestro dos ofertas.", "Hay una sola fecha.", false],
  ["Compará dos títulos.", "Al principio hay un solo título. Después aparece el segundo.", false],
  ["Elegí un título.", "Hay un solo título.", false],
] as const)("contrasta «%s» con la evidencia de «%s»", (dice, texto, missing) => {
  const result = piecesOf("scripts", { ganchos: [{ dice }], partes: [{ texto }] });
  const { container } = render(<PromiseCheck result={result} />);
  expect(container.textContent?.includes("Revisá la línea 1")).toBe(missing);
});
