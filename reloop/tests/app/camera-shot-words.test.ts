/**
 * What the camera viewer says of each shot, in Spanish: the instruction to record it («Entrá caminando hacia la cámara
 * desde unos 3 pasos y frená en plano medio»), and its details, one by one.
 */
import { describe, expect, it } from "vitest";
import type { Shot } from "../../web/src/server/storage/shots.ts";
import { planShot, resolveShot } from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";
import { shotDetails, shotInstruction } from "../../web/src/app/routes/preproduction/camera/shot-words.ts";

const instruction = (shot: Shot) => shotInstruction(planShot(shot, { text: "Una línea", wordsPerSecond: 2.5 }));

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
      "Celu en tu mano izquierda, con el brazo estirado como en una selfie, en primer plano, de tres cuartos: un poco de movimiento está bien. Levantá la mano. Para pasar a la próxima, tapá el lente con la mano.",
    );
    expect(instruction({ gesto: "mano_al_lente", transicion: "mano_al_lente" }).match(/tapá el lente/g)).toHaveLength(
      1,
    );
  });

  it("says what holds the phone: your arm, a selfie stick in your hand, a stand over the desk", () => {
    expect(instruction({ plano: "medio_corto", movimiento: "en_mano" })).toBe(
      "Celu en un palo de selfie, en tu mano izquierda, en plano medio corto, de frente: un poco de movimiento está bien.",
    );
    expect(instruction({ plano: "medio_corto", movimiento: "barrido" })).toMatch(
      /^Celu en un palo de selfie, en tu mano izquierda, en plano medio corto, de frente\. Al final, giralo rápido/,
    );
    expect(instruction({ plano: "detalle", angulo: "cenital", gesto: "escribe", postura: "sentado" })).toMatch(
      /^Celu fijo arriba de la mesa, en un soporte con brazo o una pinza en el borde, en plano detalle, desde arriba/,
    );
  });

  it("orbiting or following needs someone else or a gimbal, and says so", () => {
    for (const movimiento of ["orbita", "sigue"] as const) {
      const said = instruction({ plano: "primer_plano", movimiento });
      expect(said).toContain("hace falta alguien que lleve el celu, o un gimbal");
      expect(said).not.toContain("palo de selfie");
    }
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

describe("the details of a shot", () => {
  it("name everything the shot says: the viewer is the only place where it is", () => {
    expect(
      shotDetails(
        resolveShot(
          {
            plano: "medio",
            angulo: "tres_cuartos",
            movimiento: "paneo",
            postura: "sentado",
            gesto: "senala",
            transicion: "barrido",
            lugar: "sillón",
            accion: "tira el expediente sobre la mesa",
          },
          "",
        ),
      ),
    ).toEqual([
      { name: "Plano", value: "Plano medio: de la cintura para arriba" },
      { name: "Ángulo", value: "De tres cuartos" },
      { name: "Movimiento", value: "Paneo" },
      { name: "Postura", value: "Sentado" },
      { name: "Gesto", value: "Señalá a la cámara" },
      { name: "Lugar", value: "Sillón" },
      { name: "Acción", value: "Tira el expediente sobre la mesa" },
    ]);
  });

  it("leave out the gesture, the place and the action a shot does not have", () => {
    expect(shotDetails(resolveShot({}, "")).map((detail) => detail.name)).toEqual([
      "Plano",
      "Ángulo",
      "Movimiento",
      "Postura",
    ]);
  });
});
