/**
 * What the camera viewer says of each shot, in Spanish: the instruction to record it («Entrá caminando hacia la cámara
 * desde unos 3 pasos y frená en plano medio»), its details and the short summary of the camera mark of a line.
 */
import { describe, expect, it } from "vitest";
import type { Shot } from "../../web/src/server/storage/shots.ts";
import { resolveShot } from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";
import { shotDetails, shotInstruction, shotSummary } from "../../web/src/app/routes/preproduction/camera/shot-words.ts";

const instruction = (shot: Shot) => shotInstruction(resolveShot(shot, "Una línea"));

describe("the instruction of a shot", () => {
  it("walking in: from about 3 steps, stopping in the framing, with the phone still", () => {
    expect(instruction({ plano: "medio", movimiento: "camina_hacia_camara" })).toBe(
      "Entrá caminando hacia la cámara desde unos 3 pasos y frená en plano medio. El celu queda quieto en el trípode.",
    );
  });

  it("a zoom is done in the edit, without moving the phone", () => {
    expect(instruction({ plano: "medio", movimiento: "acercamiento" })).toBe(
      "Celu fijo en el trípode, en plano medio, de frente: el acercamiento lo hacés en la edición, sin mover el celu.",
    );
  });

  it("says the gesture and how to pass to the next shot", () => {
    expect(
      instruction({
        plano: "primer_plano",
        angulo: "tres_cuartos",
        movimiento: "en_mano",
        gesto: "levanta_mano",
        transicion: "mano_al_lente",
      }),
    ).toBe(
      "Celu en la mano, en primer plano, de tres cuartos: un poco de movimiento está bien. Levantá la mano. Para pasar a la próxima, tapá el lente con la mano.",
    );
    expect(instruction({ gesto: "mano_al_lente", transicion: "mano_al_lente" }).match(/tapá el lente/g)).toHaveLength(
      1,
    );
  });

  it("a screen is recorded as a screen, and over the shoulder as what the person looks at", () => {
    expect(instruction({ plano: "pantalla" })).toContain("pantalla completa");
    expect(instruction({ angulo: "sobre_hombro", plano: "medio" })).toContain("por encima de tu hombro");
  });

  it("a whip is the pass to the next shot", () => {
    expect(instruction({ movimiento: "barrido" })).toContain("giralo rápido hacia un costado");
    expect(instruction({ transicion: "barrido" })).toContain("girá el celu rápido hacia un costado");
  });
});

describe("details and summary", () => {
  it("lists the posture, the place and the action", () => {
    expect(
      shotDetails(resolveShot({ postura: "sentado", lugar: "sillón", accion: "tira el expediente sobre la mesa" }, "")),
    ).toEqual(["Sentado", "Lugar: sillón", "Tira el expediente sobre la mesa"]);
    expect(shotDetails(resolveShot({}, ""))).toEqual(["De pie"]);
  });

  it("the summary of a shot reads as framing, angle, movement and place", () => {
    expect(shotSummary({ plano: "medio", angulo: "frontal", movimiento: "fija", lugar: "sillón" })).toBe(
      "plano medio · de frente · fija · sillón",
    );
    expect(shotSummary({ plano: "primer_plano" })).toBe("primer plano");
    expect(shotSummary({})).toBe("sin indicaciones");
  });
});
