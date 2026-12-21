import { expect, it } from "vitest";
import { requestedPieces } from "../../web/src/comun/production/quantities.ts";

it.each([
  ["Con estos tres videos, generá dos clips", 2],
  ["De los 4 clips haceme 2 variantes", 2],
  ["Prepará 2 clips con mis 3 videos", 2],
  ["Sacame tres videos de este material", 3],
  ["Dame 5 reels de 30 segundos", 5],
  ["Tengo 4 videos para editar", undefined],
  ["Con estos 3 videos, armá varias piezas", undefined],
  ["Uní los dos videos en una versión", undefined],
  ["De los dos videos generá dos clips y tres reels", undefined],
  ["Sacame dos o tres videos", undefined],
  ["Creá dos clips por cada uno de los tres videos", undefined],
])("only enforces a clear delivery count for %s", (request, expected) => {
  expect(
    requestedPieces(request),
    "ERROR: Cantidad exigida incorrecta. POR QUÉ: Confundir originales con resultados bloquea la entrega. CÓMO: revisá requestedPieces en quantities.ts.",
  ).toBe(expected);
});
