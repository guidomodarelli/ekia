// @vitest-environment node
/**
 * Nothing of dev starts a second Felia on the real one: one more `wrangler` on Felia's folder, its ports or its storage
 * hangs the Felia that is running (see «Fuentes y compilación de Felia» in AGENTS.md). The scripts of
 * `felia/package.json` start no wrangler, and `bun run dev` keeps its local R2 in a store of its own, never `felia/data`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PROTECTED_PORTS } from "../vite-plugins/dev-port.ts";
import { DEV_DATA_FOLDER, FELIA_DATA_FOLDER, devStateDir } from "../vite-plugins/dev-state.ts";

const FELIA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const scripts = (
  JSON.parse(readFileSync(path.join(FELIA_DIR, "package.json"), "utf8")) as { scripts: Record<string, string> }
).scripts;

/** What starts a Felia server, takes the running Felia's ports or writes on its storage. */
const SECOND_FELIA_PATTERNS: RegExp[] = [
  /\bwrangler\b/,
  /--persist-to\b/,
  ...[...PROTECTED_PORTS].map((port) => new RegExp(`\\b${port}\\b`)),
];

describe("felia/package.json scripts", () => {
  it.each(Object.entries(scripts))("«%s» does not start a second Felia", (name, command) => {
    const offending = SECOND_FELIA_PATTERNS.filter((pattern) => pattern.test(command)).map(String);
    const problem =
      offending.length === 0
        ? ""
        : `ERROR: el script «${name}» de felia/package.json («${command}») prende otra Felia ` +
          `(${offending.join(", ")}). POR QUÉ: un segundo wrangler sobre los puertos 8795/8796 o la carpeta de datos ` +
          "cuelga la Felia que está andando. CÓMO: para desarrollar usá «vite» (bun run dev, con su propio almacén); para compilar, python tools/felia.py build; para probar el servidor, python tools/felia.py sandbox.";

    expect(problem).toBe("");
  });
});

describe("the dev server's store", () => {
  it("is felia/dev-data by default, apart from Felia's data", () => {
    expect(devStateDir(FELIA_DIR, {})).toBe(path.join(FELIA_DIR, DEV_DATA_FOLDER));
  });

  it.each([FELIA_DATA_FOLDER, path.join(FELIA_DATA_FOLDER, "v3"), `${FELIA_DATA_FOLDER}${path.sep}.`])(
    "refuses %s, inside Felia's data, even when FELIA_DEV_DATA_DIR asks for it",
    (inside) => {
      expect(
        () => devStateDir(FELIA_DIR, { FELIA_DEV_DATA_DIR: path.join(FELIA_DIR, inside) }),
        "ERROR: el servidor de desarrollo aceptó guardar en los datos de la Felia real. POR QUÉ: dos procesos sobre el mismo almacén cuelgan la Felia que está andando. CÓMO: revisá devStateDir en felia/vite-plugins/dev-state.ts.",
      ).toThrow("son los datos de la Felia real");
    },
  );

  it("takes another folder FELIA_DEV_DATA_DIR says (the tests' temporary ones)", () => {
    const other = path.join(FELIA_DIR, "data-de-prueba");
    expect(devStateDir(FELIA_DIR, { FELIA_DEV_DATA_DIR: other })).toBe(other);
  });
});
