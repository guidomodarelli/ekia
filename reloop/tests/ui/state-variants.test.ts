// @vitest-environment node
/**
 * The state variants of the shared components (`data-open:`, `data-checked:`, `data-active:`…). ReUI writes them the
 * way shadcn's radix-nova style does, but Radix says the state in `data-state="checked"` (and the orientation in
 * `data-orientation`), and some components pass `data-active="false"`. Tailwind's own `data-*` variant only asks whether
 * the attribute exists, so each one needs its `@custom-variant` in `web/src/ui/theme.css`: without it a switch had no
 * color, a tab no line under it and every sidebar row looked like the current page (29/11/2026, the video page).
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const UI_FOLDER = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../web/src/ui");
const THEME_FILE = path.join(UI_FOLDER, "theme.css");

/**
 * Attributes Radix, ReUI and Reloop's own components set bare (present or absent, never «false»; `chosen` and
 * `drag-over` are ChoiceGroup's and FileDropZone's): Tailwind's own variant reads them right.
 */
const PRESENCE_ATTRIBUTES = new Set(["placeholder", "highlighted", "chosen", "drag-over"]);

function componentFiles(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".tsx"))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/**
 * The bare `data-<name>:` variants used in the shared components (not `data-[…]:`, which says its own selector).
 *
 * @returns each name with the first file that uses it.
 */
function usedStateVariants(): Map<string, string> {
  const used = new Map<string, string>();
  for (const file of componentFiles(UI_FOLDER)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/(?<![\w[-])data-([a-z][a-z-]*):/g)) {
      const name = match[1] ?? "";
      if (!used.has(name)) used.set(name, path.relative(path.join(UI_FOLDER, "../../.."), file).replaceAll("\\", "/"));
    }
  }
  return used;
}

describe("the state variants of web/src/ui", () => {
  it("each one has its @custom-variant in theme.css, so it reads Radix's data-state", () => {
    const theme = readFileSync(THEME_FILE, "utf8");
    const missing = [...usedStateVariants()]
      .filter(([name]) => !PRESENCE_ATTRIBUTES.has(name) && !theme.includes(`@custom-variant data-${name} `))
      .map(
        ([name, file]) =>
          `ERROR: reloop/${file} usa «data-${name}:» y reloop/web/src/ui/theme.css no tiene @custom-variant data-${name}. ` +
          `POR QUÉ: Radix dice el estado en data-state (o data-orientation) y a veces pasa data-${name}="false": la ` +
          "variante de Tailwind solo pregunta si el atributo existe, así que el estilo no aparece nunca o aparece siempre. " +
          `CÓMO: sumá en theme.css «@custom-variant data-${name} { &:where([data-state="${name}"]), ` +
          `&:where([data-${name}]:not([data-${name}="false"])) { @slot; } }» con el valor que usa Radix, o, si el ` +
          `atributo solo está o no está, agregalo a PRESENCE_ATTRIBUTES en reloop/tests/ui/state-variants.test.ts.`,
      );
    expect(missing).toEqual([]);
  });

  it("finds the variants ReUI uses (the check is reading the components)", () => {
    expect([...usedStateVariants().keys()]).toEqual(expect.arrayContaining(["open", "checked", "active"]));
  });
});
