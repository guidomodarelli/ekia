/**
 * Tests of `web/src/comun/attentive-status.ts`: what the «Claude atento» card and its toast say for each
 * `GET /api/atento` response (the same on `/scale` and `/v/<id>`).
 */
import { describe, expect, it } from "vitest";
import {
  ATTENTIVE_TEXTS,
  type AttentiveResponse,
  VIDEO_ATTENTIVE_TEXTS,
  attentiveTurnedOnMessage,
  canAskAttentive,
  describeAttentive,
  describeVideoAttentive,
} from "../web/src/comun/attentive-status.ts";

describe("describeAttentive", () => {
  it("apagado mientras Felia no contestó o con el switch apagado", () => {
    expect(describeAttentive(null).estado).toBe("off");
    expect(describeAttentive({ prendido: false, escuchando: true }).estado).toBe("off");
  });

  it("verde solo con alguien escuchando y Claude listo", () => {
    expect(describeAttentive({ prendido: true, escuchando: true, claude: "listo" })).toEqual({
      estado: "vivo",
      ...ATTENTIVE_TEXTS.vivo,
    });
    expect(describeAttentive({ prendido: true, escuchando: true, claude: null }).estado).toBe("vivo");
  });

  it("prendido sin nada escuchando dice la verdad: no está corriendo en esta compu", () => {
    const { estado, detalle } = describeAttentive({ prendido: true, escuchando: false, trabajando: false });
    expect(estado).toBe("sin");
    expect(detalle).toContain("no está corriendo en esta compu");
    expect(detalle).not.toMatch(/Copiar|chat de Claude Code|Mac/);
  });

  it("arrancando solo cuando felia.py acaba de lanzarlo", () => {
    expect(describeAttentive({ prendido: true, arrancando: true }).estado).toBe("arranca");
  });

  it("si falta autorizar a Claude o no está instalado, lo dice y cómo arreglarlo", () => {
    const missingAuthorization = describeAttentive({ prendido: true, escuchando: true, claude: "falta_autorizar" });
    expect(missingAuthorization.estado).toBe("falta");
    expect(missingAuthorization.detalle).toMatch(/^Falta autorizar a Claude: .*Autorizar/);
    expect(describeAttentive({ prendido: true, escuchando: true, claude: "no_instalado" }).detalle).toContain(
      "No encuentro Claude Code",
    );
  });

  it("trabajando gana sobre lo demás", () => {
    expect(describeAttentive({ prendido: true, trabajando: true, escuchando: false }).estado).toBe("trab");
  });
});

describe("attentiveTurnedOnMessage", () => {
  it("«en unos segundos se pone verde» solo si de verdad está arrancando", () => {
    expect(attentiveTurnedOnMessage({ prendido: true, arrancando: true })).toBe(
      "Prendido. En unos segundos se pone verde",
    );
    expect(attentiveTurnedOnMessage({ prendido: true, escuchando: true })).toBe("Claude atento: prendido");
    expect(attentiveTurnedOnMessage({ prendido: true })).toBe(ATTENTIVE_TEXTS.sin.detalle);
  });
});

const VID = "a1b2c3d4e5";
const listening = { prendido: true, escuchando: true, claude: "listo" as const };

describe("canAskAttentive", () => {
  it("ofrece «Hacer de nuevo con Claude atento» solo si alguien escucha (o ya trabaja) y Claude puede", () => {
    expect(canAskAttentive(listening)).toBe(true);
    expect(canAskAttentive({ prendido: true, trabajando: true })).toBe(true);
    expect(canAskAttentive(null)).toBe(false);
    expect(canAskAttentive({ prendido: false, escuchando: true })).toBe(false);
    expect(canAskAttentive({ prendido: true, escuchando: false })).toBe(false);
    expect(canAskAttentive({ prendido: true, escuchando: true, claude: "falta_autorizar" })).toBe(false);
  });
});

describe("describeVideoAttentive", () => {
  it("sin pedido para ese video no dice nada", () => {
    expect(describeVideoAttentive(listening, VID)).toBeNull();
    expect(describeVideoAttentive({ ...listening, videos: { ffffffffff: { estado: "pedido" } } }, VID)).toBeNull();
    expect(describeVideoAttentive(null, VID)).toBeNull();
  });

  it("pedido: confirma que lo recibió y que Claude lo toma solo", () => {
    const description = describeVideoAttentive({ ...listening, videos: { [VID]: { estado: "pedido" } } }, VID);
    expect(description).toMatchObject({ estado: "pedido", ocupado: true, ...VIDEO_ATTENTIVE_TEXTS.pedido });
    expect(description?.titulo).toMatch(/^Recibido/);
  });

  it("pedido con Claude atento sin correr: avisa que lo toma cuando vuelva", () => {
    const description = describeVideoAttentive(
      { prendido: true, escuchando: false, videos: { [VID]: { estado: "pedido" } } },
      VID,
    );
    expect(description?.detalle).toBe(VIDEO_ATTENTIVE_TEXTS.pedidoSinEscucha);
  });

  it("trabajando: muestra el último paso si el trabajo en curso es de ese video", () => {
    const response: AttentiveResponse = {
      prendido: true,
      trabajando: true,
      progreso: { pasos: ["Leyendo los comentarios", "Subiendo el video a Felia"], videos: [VID] },
      videos: { [VID]: { estado: "trabajando" } },
    };
    expect(describeVideoAttentive(response, VID)).toMatchObject({
      estado: "trabajando",
      ocupado: true,
      detalle: "Subiendo el video a Felia",
    });
    const otherJob = { ...response, progreso: { pasos: ["Otra cosa"], videos: ["ffffffffff"] } };
    expect(describeVideoAttentive(otherJob, VID)?.detalle).toBe(VIDEO_ATTENTIVE_TEXTS.trabajando.detalle);
  });

  it("listo: con link a la versión nueva si la hay", () => {
    const withVersion = describeVideoAttentive(
      { ...listening, videos: { [VID]: { estado: "listo", nueva: "0123456789" } } },
      VID,
    );
    expect(withVersion).toMatchObject({
      estado: "listo",
      ocupado: false,
      nueva: "/v/0123456789",
      titulo: VIDEO_ATTENTIVE_TEXTS.listo.titulo,
    });
    const withoutVersion = describeVideoAttentive({ ...listening, videos: { [VID]: { estado: "listo" } } }, VID);
    expect(withoutVersion).toMatchObject({ nueva: null, titulo: VIDEO_ATTENTIVE_TEXTS.listo.sinVersion });
  });

  it("no pudo: dice el motivo que reportó Claude atento", () => {
    const description = describeVideoAttentive(
      { ...listening, videos: { [VID]: { estado: "no_pudo", motivo: "Se terminó el plan" } } },
      VID,
    );
    expect(description).toMatchObject({ estado: "no_pudo", ocupado: false, chip: VIDEO_ATTENTIVE_TEXTS.no_pudo.chip });
    expect(description?.detalle).toBe("Se terminó el plan");
    expect(describeVideoAttentive({ ...listening, videos: { [VID]: { estado: "no_pudo" } } }, VID)?.detalle).toBe(
      VIDEO_ATTENTIVE_TEXTS.no_pudo.detalle,
    );
  });

  it("un estado desconocido no se inventa", () => {
    const broken = { ...listening, videos: { [VID]: { estado: "raro" } } } as unknown as AttentiveResponse;
    expect(describeVideoAttentive(broken, VID)).toBeNull();
  });
});
