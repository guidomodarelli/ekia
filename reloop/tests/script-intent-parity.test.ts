// @vitest-environment node
/**
 * The lists of a script's intention, format and request exist twice: here (`script-intent.ts`, which the server checks and
 * the page shows) and in `tools/preproduction.py` (which stops a wrong value before saving). If they differ, Claude
 * is told a value is fine that the server then refuses (or the other way round).
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SCRIPT_INTENTS, SCRIPT_REQUEST_TYPES, SCRIPT_SHAPES } from "../web/src/server/storage/script-intent.ts";

const KIT_DIR = resolve(import.meta.dirname, "../..");
const KIT_PYTHON =
  [`${KIT_DIR}/python/Scripts/python.exe`, `${KIT_DIR}/python/bin/python`].find(existsSync) ?? "python3";

/** The three lists of `tools/preproduction.py` as that file defines them (value → label, in order). */
function pythonLists(): Record<"intents" | "shapes" | "requests", [string, string][]> {
  const program =
    "import json, sys; sys.path.insert(0, 'tools'); import preproduction as p; " +
    "print(json.dumps({'intents': list(p.INTENTS.items()), 'shapes': list(p.SHAPES.items()), 'requests': list(p.REQUEST_TYPES.items())}))";
  return JSON.parse(execFileSync(KIT_PYTHON, ["-I", "-c", program], { cwd: KIT_DIR, encoding: "utf8" }));
}

/** "" when the two lists are the same; otherwise what to fix, written for whoever has to (AGENTS.md, «Promoción de hallazgos»). */
const differences = (name: string, python: [string, string][], server: [string, string][]): string =>
  JSON.stringify(python) === JSON.stringify(server)
    ? ""
    : `ERROR: la lista «${name}» de tools/preproduction.py y la de reloop/web/src/server/storage/script-intent.ts no coinciden. POR QUÉ: Claude validaría un valor que el servidor rechaza (o al revés). CÓMO: igualá INTENTS, SHAPES y REQUEST_TYPES con SCRIPT_INTENTS, SCRIPT_SHAPES y SCRIPT_REQUEST_TYPES.`;

describe("the lists of tools/preproduction.py and the server", () => {
  it("are the same, with the same labels and in the same order", () => {
    const python = pythonLists();
    expect([
      differences("intents", python.intents, Object.entries(SCRIPT_INTENTS)),
      differences("shapes", python.shapes, Object.entries(SCRIPT_SHAPES)),
      differences("requests", python.requests, Object.entries(SCRIPT_REQUEST_TYPES)),
    ]).toEqual(["", "", ""]);
  });
});
