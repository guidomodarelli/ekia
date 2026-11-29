/**
 * Tests of `web/src/comun.ts`: the `doom_*` → `felia_*` preference migration and the `escapeHtml` the pages share.
 *
 * They run in jsdom, with its window's `localStorage` and `sessionStorage`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { escapeHtml } from "../web/src/comun/escape-html.ts";
import { installCommon, type CommonHost } from "../web/src/comun/install.ts";
import { migrateLegacyPreferences } from "../web/src/comun/legacy-preferences.ts";

/** Everything left saved in a storage, as an object. */
function entriesOf(storage: Storage): Record<string, string> {
  const entries: Record<string, string> = {};
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key !== null) entries[key] = storage.getItem(key) ?? "";
  }
  return entries;
}

/** Fills a storage with these keys and values. */
function fill(storage: Storage, entries: Record<string, string>): void {
  for (const [key, value] of Object.entries(entries)) storage.setItem(key, value);
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("migrateLegacyPreferences", () => {
  it("pasa las preferencias doom_* a felia_* y deja las demás como estaban", () => {
    fill(window.localStorage, { doom_vista: "grilla", doom_draw_color: "#e5484d", est_motor: "x" });

    const migrated = migrateLegacyPreferences(window.localStorage);

    expect(entriesOf(window.localStorage)).toEqual({
      felia_vista: "grilla",
      felia_draw_color: "#e5484d",
      est_motor: "x",
    });
    expect(migrated.sort()).toEqual(["doom_draw_color", "doom_vista"]);
  });

  it("si ya hay un valor con el nombre nuevo, gana ese y se borra el viejo", () => {
    fill(window.localStorage, { doom_name: "viejo", felia_name: "Guido" });

    migrateLegacyPreferences(window.localStorage);

    expect(entriesOf(window.localStorage)).toEqual({ felia_name: "Guido" });
  });

  it("sin claves viejas no cambia nada", () => {
    fill(window.sessionStorage, { felia_recorrido: "1" });

    expect(migrateLegacyPreferences(window.sessionStorage)).toEqual([]);
    expect(entriesOf(window.sessionStorage)).toEqual({ felia_recorrido: "1" });
  });
});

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
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("migra los dos almacenamientos de la ventana y define window.escapeHtml", () => {
    fill(window.localStorage, { doom_vista: "lista" });
    fill(window.sessionStorage, { doom_recorrido: "1" });

    installCommon(window);

    expect(entriesOf(window.localStorage)).toEqual({ felia_vista: "lista" });
    expect(entriesOf(window.sessionStorage)).toEqual({ felia_recorrido: "1" });
    expect(window.escapeHtml("<b>")).toBe("&lt;b&gt;");
  });

  it("deja en la ventana lo de Claude atento por video que usan la revisión y la biblioteca", () => {
    installCommon(window);

    const response = { prendido: true, escuchando: true, videos: { a1b2c3d4e5: { estado: "pedido" as const } } };
    expect(window.canAskAttentive(response)).toBe(true);
    expect(window.describeVideoAttentive(response, "a1b2c3d4e5")?.estado).toBe("pedido");
    expect(window.VIDEO_ATTENTIVE_TEXTS.boton).toBe("Hacer de nuevo con Claude atento");
    expect(window.busyVideoIds(response, ["a1b2c3d4e5", "ffffffffff"])).toEqual(["a1b2c3d4e5"]);
    expect(window.statusLockedText(1, 1)).toContain("Claude está corrigiendo este video");
  });

  it("si un almacenamiento está bloqueado, avisa, migra el otro y define escapeHtml igual", () => {
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    fill(window.sessionStorage, { doom_recorrido: "1" });
    const host = {
      get localStorage(): Storage {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
      sessionStorage: window.sessionStorage,
    } as CommonHost;

    installCommon(host);

    expect(entriesOf(window.sessionStorage)).toEqual({ felia_recorrido: "1" });
    expect(host.escapeHtml?.("'")).toBe("&#39;");
    expect(warnings).toHaveBeenCalledOnce();
    expect(String(warnings.mock.calls[0]?.[0])).toContain("localStorage");
  });
});

describe("comun.ts (lo que carga cada página)", () => {
  it("al cargarse migra las preferencias de la página y deja window.escapeHtml", async () => {
    fill(window.localStorage, { doom_name: "Guido" });
    vi.resetModules();

    await import("../web/src/comun.ts");

    expect(entriesOf(window.localStorage)).toEqual({ felia_name: "Guido" });
    expect(window.escapeHtml('"')).toBe("&quot;");
  });
});
