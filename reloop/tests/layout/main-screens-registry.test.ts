// @vitest-environment node
/**
 * The registry of main screens (`main-screens.ts`) covers every route of the app: a screen added to
 * `web/public/app-routes.json` without an entry (or a reason to be exempt) fails here, so nobody skips «Lo principal
 * primero» by forgetting to register it.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import { EXEMPT_ROUTES, MAIN_SCREENS } from "./main-screens.ts";

const ROUTES_FILE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "web",
  "public",
  "app-routes.json",
);
const appRoutes = (JSON.parse(readFileSync(ROUTES_FILE, "utf8")) as { routes: { path: string }[] }).routes.map(
  (route) => route.path,
);
const registered = new Set([
  ...MAIN_SCREENS.map((screen) => screen.routePath),
  ...EXEMPT_ROUTES.map((route) => route.routePath),
]);

describe("registro de pantallas principales", () => {
  it("tiene una entrada (o una excepción con motivo) por cada ruta de la app", () => {
    const missing = appRoutes.filter((routePath) => !registered.has(routePath));
    assert.deepEqual(
      missing,
      [],
      `ERROR: ${missing.join(", ")} está en web/public/app-routes.json pero no en el registro de pantallas principales. ` +
        "POR QUÉ: sin entrada, nadie comprueba que su protagonista esté a la vista, que su tarea frecuente cueste pocos clics ni que sus botones de ícono tengan tooltip. " +
        "CÓMO: sumá la pantalla a MAIN_SCREENS en reloop/tests/layout/main-screens.ts (ruta, protagonista, tarea frecuente con su máximo de clics y datos de prueba en screen-fixtures.ts); si no es una pantalla de uso, sumala a EXEMPT_ROUTES con el motivo.",
    );
  });

  it("no guarda entradas de rutas que ya no existen", () => {
    const stale = [...registered].filter((routePath) => !appRoutes.includes(routePath));
    assert.deepEqual(
      stale,
      [],
      `ERROR: ${stale.join(", ")} está en el registro de pantallas principales pero no en web/public/app-routes.json. ` +
        "POR QUÉ: una entrada vieja hace medir una pantalla que ya no existe. " +
        "CÓMO: sacala de reloop/tests/layout/main-screens.ts.",
    );
  });

  it("explica por qué cada excepción lo es", () => {
    assert.deepEqual(
      EXEMPT_ROUTES.filter((route) => route.reason.trim().length < 10).map((route) => route.routePath),
      [],
      "ERROR: una ruta exenta no dice por qué. POR QUÉ: sin motivo nadie puede saber si la excepción sigue valiendo. CÓMO: escribí el motivo en EXEMPT_ROUTES, en reloop/tests/layout/main-screens.ts.",
    );
  });
});
