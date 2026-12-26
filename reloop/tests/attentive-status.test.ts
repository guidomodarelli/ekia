/**
 * Tests of `web/src/comun/attentive-status.ts`: what the «Claude atento» card and its toast say for each
 * `GET /api/watch` response (the same on `/scale` and `/v/<id>`).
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
  it("apagado mientras Reloop no contestó o con el switch apagado", () => {
    expect(describeAttentive(null).estado).toBe("off");
    expect(describeAttentive({ enabled: false, listening: true }).estado).toBe("off");
  });

  it("verde solo con alguien escuchando y Claude listo", () => {
    expect(describeAttentive({ enabled: true, listening: true, claude: "ready" })).toEqual({
      estado: "vivo",
      ...ATTENTIVE_TEXTS.vivo,
    });
    expect(describeAttentive({ enabled: true, listening: true, claude: null }).estado).toBe("vivo");
  });

  it("prendido sin nada escuchando dice la verdad: no está corriendo en esta compu", () => {
    const { estado, detalle } = describeAttentive({ enabled: true, listening: false, working: false });
    expect(estado).toBe("sin");
    expect(detalle).toContain("no está corriendo en esta compu");
    expect(detalle).not.toMatch(/Copiar|chat de Claude Code|Mac/);
  });

  it("arrancando solo cuando reloop.py acaba de lanzarlo", () => {
    expect(describeAttentive({ enabled: true, starting: true }).estado).toBe("arranca");
  });

  it("si falta autorizar a Claude o no está instalado, lo dice y cómo arreglarlo", () => {
    const missingAuthorization = describeAttentive({ enabled: true, listening: true, claude: "needs_authorization" });
    expect(missingAuthorization.estado).toBe("falta");
    expect(missingAuthorization.detalle).toMatch(/Claude Code.*iniciá sesión/);
    expect(describeAttentive({ enabled: true, listening: true, claude: "not_installed" }).detalle).toContain(
      "No encuentro Claude Code",
    );
  });

  it("trabajando gana sobre lo demás", () => {
    expect(describeAttentive({ enabled: true, working: true, listening: false }).estado).toBe("trab");
  });
});

describe("attentiveTurnedOnMessage", () => {
  it("solo avisa cuando hace falta intervenir", () => {
    expect(attentiveTurnedOnMessage({ enabled: true, starting: true })).toBe("");
    expect(attentiveTurnedOnMessage({ enabled: true, listening: true })).toBe("");
    expect(attentiveTurnedOnMessage({ enabled: true })).toBe(ATTENTIVE_TEXTS.sin.detalle);
  });
});

const VID = "a1b2c3d4e5";
const listening = { enabled: true, listening: true, claude: "ready" as const };

describe("canAskAttentive", () => {
  it("distingue el asistente disponible para los próximos pedidos del trabajo actual", () => {
    const issue =
      "ERROR: Se habilitaron pedidos sin sesión. POR QUÉ: Un asistente ocupado no acredita al siguiente. CÓMO: Comprobá el proveedor elegido en canAskAttentive.";
    const current = { enabled: true, working: true, provider: "codex" as const, workingProvider: "claude" as const };
    expect(canAskAttentive({ ...current, codex: "not_installed" }), `${issue}`).toBe(false);
    expect(canAskAttentive({ ...current, codex: "ready" }), `${issue}`).toBe(true);
  });
  it("ofrece «Hacer de nuevo con Faro» solo si alguien escucha (o ya trabaja) y Claude puede", () => {
    expect(canAskAttentive(listening)).toBe(true);
    expect(canAskAttentive({ enabled: true, working: true })).toBe(true);
    expect(canAskAttentive(null)).toBe(false);
    expect(canAskAttentive({ enabled: false, listening: true })).toBe(false);
    expect(canAskAttentive({ enabled: true, listening: false })).toBe(false);
    expect(canAskAttentive({ enabled: true, listening: true, claude: "needs_authorization" })).toBe(false);
  });
});

describe("describeVideoAttentive", () => {
  it("explica cómo destrabar un video recibido si falta la sesión elegida", () => {
    const issue =
      "ERROR: El video parece en marcha sin sesión. POR QUÉ: El pedido quedó en espera. CÓMO: Mostrá el paso pendiente del asistente seleccionado.";
    const description = describeVideoAttentive(
      {
        ...listening,
        provider: "codex",
        codex: "needs_authorization",
        videos: { [VID]: { state: "requested" } },
      },
      VID,
    );
    expect(description?.detalle, `${issue}`).toContain("codex login");
  });
  it("sin pedido para ese video no dice nada", () => {
    expect(describeVideoAttentive(listening, VID)).toBeNull();
    expect(describeVideoAttentive({ ...listening, videos: { ffffffffff: { state: "requested" } } }, VID)).toBeNull();
    expect(describeVideoAttentive(null, VID)).toBeNull();
  });

  it("pedido: confirma que lo recibió y que Claude lo toma solo", () => {
    const description = describeVideoAttentive({ ...listening, videos: { [VID]: { state: "requested" } } }, VID);
    expect(description).toMatchObject({ state: "requested", ocupado: true, ...VIDEO_ATTENTIVE_TEXTS.requested });
    expect(description?.titulo).toMatch(/^Recibido/);
  });

  it("pedido con Faro sin correr: avisa que lo toma cuando vuelva", () => {
    const description = describeVideoAttentive(
      { enabled: true, listening: false, videos: { [VID]: { state: "requested" } } },
      VID,
    );
    expect(description?.detalle).toBe(VIDEO_ATTENTIVE_TEXTS.pedidoSinEscucha);
  });

  it("trabajando: muestra el último paso si el trabajo en curso es de ese video", () => {
    const response: AttentiveResponse = {
      enabled: true,
      working: true,
      progress: { steps: ["Leyendo los comentarios", "Subiendo el video a Reloop"], videos: [VID] },
      videos: { [VID]: { state: "working" } },
    };
    expect(describeVideoAttentive(response, VID)).toMatchObject({
      state: "working",
      ocupado: true,
      detalle: "Subiendo el video a Reloop",
    });
    const otherJob = { ...response, progress: { steps: ["Otra cosa"], videos: ["ffffffffff"] } };
    expect(describeVideoAttentive(otherJob, VID)?.detalle).toBe(VIDEO_ATTENTIVE_TEXTS.working.detalle);
  });

  it("listo: con link a la versión nueva si la hay", () => {
    const withVersion = describeVideoAttentive(
      { ...listening, videos: { [VID]: { state: "done", newVersion: "0123456789" } } },
      VID,
    );
    expect(withVersion).toMatchObject({
      state: "done",
      ocupado: false,
      nueva: "/v/0123456789",
      titulo: VIDEO_ATTENTIVE_TEXTS.done.titulo,
    });
    const withoutVersion = describeVideoAttentive({ ...listening, videos: { [VID]: { state: "done" } } }, VID);
    expect(withoutVersion).toMatchObject({ nueva: null, titulo: VIDEO_ATTENTIVE_TEXTS.done.sinVersion });
  });

  it("no pudo: dice el motivo que reportó Faro", () => {
    const description = describeVideoAttentive(
      { ...listening, videos: { [VID]: { state: "failed", reason: "Se terminó el plan" } } },
      VID,
    );
    expect(description).toMatchObject({ state: "failed", ocupado: false, chip: VIDEO_ATTENTIVE_TEXTS.failed.chip });
    expect(description?.detalle).toBe("Se terminó el plan");
    expect(describeVideoAttentive({ ...listening, videos: { [VID]: { state: "failed" } } }, VID)?.detalle).toBe(
      VIDEO_ATTENTIVE_TEXTS.failed.detalle,
    );
  });

  it("un estado desconocido no se inventa", () => {
    const broken = { ...listening, videos: { [VID]: { state: "raro" } } } as unknown as AttentiveResponse;
    expect(describeVideoAttentive(broken, VID)).toBeNull();
  });
});
