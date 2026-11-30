// @vitest-environment node
/**
 * Nothing of dev starts a second Reloop on the real one: one more `wrangler` on Reloop's folder, its ports or its storage
 * hangs the Reloop that is running (see «Fuentes y compilación de Reloop» in AGENTS.md). The scripts of
 * `reloop/package.json` start no wrangler, and `bun run dev` keeps its local R2 in a store of its own, never `reloop/data`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PROTECTED_PORTS } from "../vite-plugins/dev-port.ts";
import { DEV_DATA_FOLDER, RELOOP_DATA_FOLDER, devStateDir } from "../vite-plugins/dev-state.ts";

const RELOOP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const scripts = (
  JSON.parse(readFileSync(path.join(RELOOP_DIR, "package.json"), "utf8")) as { scripts: Record<string, string> }
).scripts;

/** What starts a Reloop server, takes the running Reloop's ports or writes on its storage. */
const SECOND_RELOOP_PATTERNS: RegExp[] = [
  /\bwrangler\b/,
  /--persist-to\b/,
  ...[...PROTECTED_PORTS].map((port) => new RegExp(`\\b${port}\\b`)),
];

describe("reloop/package.json scripts", () => {
  it.each(Object.entries(scripts))("«%s» does not start a second Reloop", (name, command) => {
    const offending = SECOND_RELOOP_PATTERNS.filter((pattern) => pattern.test(command)).map(String);
    const problem =
      offending.length === 0
        ? ""
        : `ERROR: el script «${name}» de reloop/package.json («${command}») prende otro Reloop ` +
          `(${offending.join(", ")}). POR QUÉ: un segundo wrangler sobre los puertos 8795/8796 o la carpeta de datos ` +
          "cuelga el Reloop que está andando. CÓMO: para desarrollar usá «vite» (bun run dev, con su propio almacén); para compilar, python tools/reloop.py build; para probar el servidor, python tools/reloop.py sandbox.";

    expect(problem).toBe("");
  });
});

describe("the dev server's store", () => {
  it("is reloop/dev-data by default, apart from Reloop's data", () => {
    expect(devStateDir(RELOOP_DIR, {})).toBe(path.join(RELOOP_DIR, DEV_DATA_FOLDER));
  });

  it.each([RELOOP_DATA_FOLDER, path.join(RELOOP_DATA_FOLDER, "v3"), `${RELOOP_DATA_FOLDER}${path.sep}.`])(
    "refuses %s, inside Reloop's data, even when RELOOP_DEV_DATA_DIR asks for it",
    (inside) => {
      expect(
        () => devStateDir(RELOOP_DIR, { RELOOP_DEV_DATA_DIR: path.join(RELOOP_DIR, inside) }),
        "ERROR: el servidor de desarrollo aceptó guardar en los datos del Reloop real. POR QUÉ: dos procesos sobre el mismo almacén cuelgan el Reloop que está andando. CÓMO: revisá devStateDir en reloop/vite-plugins/dev-state.ts.",
      ).toThrow("son los datos del Reloop real");
    },
  );

  it("takes another folder RELOOP_DEV_DATA_DIR says (the tests' temporary ones)", () => {
    const other = path.join(RELOOP_DIR, "data-de-prueba");
    expect(devStateDir(RELOOP_DIR, { RELOOP_DEV_DATA_DIR: other })).toBe(other);
  });
});
