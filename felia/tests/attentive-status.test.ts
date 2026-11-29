/**
 * Tests of `web/src/comun/attentive-status.ts`: what the «Claude atento» card and its toast say for each
 * `GET /api/atento` response (the same on `/scale` and `/v/<id>`).
 */
import { describe, expect, it } from "vitest";
import { ATTENTIVE_TEXTS, attentiveTurnedOnMessage, describeAttentive } from "../web/src/comun/attentive-status.ts";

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
