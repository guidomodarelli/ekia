/**
 * Tests of `web/src/comun.ts`: the `escapeHtml` and the «Claude atento» helpers every page shares.
 *
 * They run in jsdom, with its window.
 */
import { describe, expect, it, vi } from "vitest";
import { escapeHtml } from "../web/src/comun/escape-html.ts";
import { installCommon, type CommonHost } from "../web/src/comun/install.ts";

describe("escapeHtml", () => {
  it("neutraliza los cinco caracteres de HTML", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
    expect(escapeHtml('<img src=x onerror="a">')).toBe("&lt;img src=x onerror=&quot;a&quot;&gt;");
    expect(escapeHtml("it's & more")).toBe("it&#39;s &amp; more");
  });

  it("deja vacíos null y undefined, y pasa a texto lo demás", () => {
    expect(escapeHtml(null)).toBe("");
    expect(escapeHtml(undefined)).toBe("");
    expect(escapeHtml(0)).toBe("0");
    expect(escapeHtml(false)).toBe("false");
  });
});

describe("installCommon", () => {
  it("define window.escapeHtml", () => {
    installCommon(window);

    expect(window.escapeHtml("<b>")).toBe("&lt;b&gt;");
  });

  it("deja en la ventana lo de Claude atento por video que usan la revisión y la biblioteca", () => {
    installCommon(window);

    const response = { enabled: true, listening: true, videos: { a1b2c3d4e5: { state: "requested" as const } } };
    expect(window.canAskAttentive(response)).toBe(true);
    expect(window.describeVideoAttentive(response, "a1b2c3d4e5")?.state).toBe("requested");
    expect(window.VIDEO_ATTENTIVE_TEXTS.boton).toBe("Hacer de nuevo con Claude atento");
    expect(window.busyVideoIds(response, ["a1b2c3d4e5", "ffffffffff"])).toEqual(["a1b2c3d4e5"]);
    expect(window.statusLockedText(1, 1)).toContain("Claude está corrigiendo este video");
  });

  it("no lee los almacenamientos del navegador: con uno bloqueado define todo igual y sin avisos", () => {
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const host: CommonHost & { readonly localStorage: Storage } = {
      get localStorage(): Storage {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    };

    installCommon(host);

    expect(host.escapeHtml?.("'")).toBe("&#39;");
    expect(warnings).not.toHaveBeenCalled();
    warnings.mockRestore();
  });
});

describe("comun.ts (lo que carga cada página)", () => {
  it("al cargarse deja window.escapeHtml", async () => {
    vi.resetModules();

    await import("../web/src/comun.ts");

    expect(window.escapeHtml('"')).toBe("&quot;");
  });
});
