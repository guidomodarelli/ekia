/**
 * Which room each shot happens in (`room/room-places.ts`): what the engine already knows (a desk is the study, an
 * armchair the living) and, when it knows no furniture, what the shot's `lugar` says.
 */
import { describe, expect, it } from "vitest";
import { planShot } from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";
import { placeOf } from "../../web/src/app/routes/preproduction/camera/room/room-places.ts";
import type { Shot } from "../../web/src/server/storage/shots.ts";

const context = { text: "Esto que te voy a contar cambia cómo grabás", wordsPerSecond: 2.5 };
const placeFor = (shot: Shot) => placeOf(planShot(shot, context));

describe("the room of a shot", () => {
  it("is the study with a desk and the living with an armchair, as the engine furnishes them", () => {
    expect(placeFor({ postura: "sentado", gesto: "escribe", lugar: "en la mesa" })).toBe("estudio");
    expect(placeFor({ postura: "sentado", lugar: "en el sofá" })).toBe("living");
  });

  it("follows the shot's `lugar` when the engine knows no furniture of it", () => {
    expect(placeFor({ postura: "de_pie", lugar: "parado al lado del sillón del living" })).toBe("living");
    expect(placeFor({ movimiento: "camina_hacia_camara", lugar: "en la oficina" })).toBe("estudio");
    expect(placeFor({ plano: "medio", lugar: "frente a la compu" })).toBe("estudio");
  });

  it("is the open room for anything else: standing, walking, a screen", () => {
    expect(placeFor({ plano: "primer_plano", movimiento: "en_mano" })).toBe("abierto");
    expect(placeFor({ movimiento: "camina_hacia_camara", postura: "caminando", lugar: "en la vereda" })).toBe(
      "abierto",
    );
    expect(placeFor({ plano: "pantalla" })).toBe("abierto");
  });
});
