/**
 * The requests the app copies for Claude's chat name commands of the kit's tools (`preproduction.py recording …`,
 * `series.py save …`): each one has to exist, or Claude gets «invalid choice» and cannot do what the person asked. The
 * texts come from the app's own builders and each command is asked of the real tool.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { planRequest, resourceRequest } from "../web/src/app/routes/preproduction/recording-model.ts";
import { anotherVersionRequest, extraHookRequest } from "../web/src/app/routes/preproduction/script-text.ts";
import { seriesRequest } from "../web/src/app/routes/series/series-model.ts";

const KIT_DIR = resolve(import.meta.dirname, "../..");
const KIT_PYTHON =
  [`${KIT_DIR}/python/Scripts/python.exe`, `${KIT_DIR}/python/bin/python`].find(existsSync) ?? "python3";

/** Every request the app copies that tells Claude to run a tool, as the page builds it. */
const REQUESTS: Record<string, string> = {
  "«Para grabar»": planRequest("20261208-100000", "Un guion"),
  "los recursos": resourceRequest("20261208-100000", "Un guion", { palabra: "GUIA", que: "la guía" }),
  "otra versión": anotherVersionRequest("Un guion", 30),
  "otro gancho": extraHookRequest("Un guion"),
  "una serie": seriesRequest({ topic: "Un tema", count: 3, startDate: "" }),
};

/** The `tool.py command` pairs a text tells Claude to run. */
const commandsIn = (text: string): [string, string][] =>
  [...text.matchAll(/\b([a-z_]+)\.py\s+([a-z][a-z-]*)/g)].map((match) => [match[1]!, match[2]!]);

describe("the commands the copied requests name", () => {
  it("there are some to check (the pattern still finds the commands in the texts)", () => {
    expect(commandsIn(REQUESTS["«Para grabar»"]!)).toContainEqual(["preproduction", "recording"]);
    expect(commandsIn(REQUESTS["una serie"]!)).toContainEqual(["series", "save"]);
  });

  it.each(Object.keys(REQUESTS))("every command in the request for %s exists in its tool", (name) => {
    for (const [tool, command] of commandsIn(REQUESTS[name]!)) {
      let failure = "";
      try {
        execFileSync(KIT_PYTHON, ["-I", `${KIT_DIR}/tools/${tool}.py`, command, "--help"], {
          cwd: KIT_DIR,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (caught) {
        failure = String((caught as { stderr?: string }).stderr ?? caught).slice(0, 200);
      }
      expect(
        failure,
        `ERROR: el pedido de «${name}» le dice a Claude que corra «${tool}.py ${command}» y esa herramienta no lo conoce (${failure.trim()}). POR QUÉ: Claude recibe «invalid choice» y no puede hacer lo que la persona pidió. CÓMO: sumá el subcomando en tools/${tool}.py o corregí el texto que arma el pedido en web/src/app.`,
      ).toBe("");
    }
  });
});
