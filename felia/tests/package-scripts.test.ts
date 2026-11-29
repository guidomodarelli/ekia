// @vitest-environment node
/**
 * The scripts of `felia/package.json` never start a second Felia: one more `wrangler` on Felia's folder, its ports or
 * its storage hangs the Felia that is running (see «Fuentes y compilación de Felia» in AGENTS.md).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PROTECTED_PORTS } from "../vite-plugins/dev-port.ts";

const PACKAGE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json");
const scripts = (JSON.parse(readFileSync(PACKAGE_FILE, "utf8")) as { scripts: Record<string, string> }).scripts;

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
          "cuelga la Felia que está andando. CÓMO: para desarrollar usá «vite» (bun run dev, con la Felia prendida " +
          "detrás); para compilar, python tools/felia.py build; para probar el servidor, python tools/felia.py sandbox.";

    expect(problem).toBe("");
  });
});
