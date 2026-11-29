// @vitest-environment node
/**
 * A copy of `web/` outside `felia/` (what `felia.py sandbox` and the integration tests build) reaches Felia's packages
 * from `felia/node_modules`: also the ones its CSS imports (`@import "tw-animate-css"` in `ui/theme.css`), which
 * Tailwind resolves with Vite's CSS resolver and not through the plugins' `resolveId`.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import { resolveFromFelia } from "../vite-plugins/resolve-from-felia.ts";
import { reactApp } from "../vite-plugins/react-app.ts";

const FELIA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const copy = mkdtempSync(path.join(tmpdir(), "felia-resolve-copy-"));

afterAll(() => rmSync(copy, { recursive: true, force: true }));

describe("resolveFromFelia", () => {
  it("resolves a package a copy's CSS imports from felia/node_modules", async () => {
    writeFileSync(path.join(copy, "theme.css"), '@import "tailwindcss";\n@import "tw-animate-css";\n');
    writeFileSync(path.join(copy, "entry.ts"), 'import "./theme.css";\n');
    const output = await build({
      configFile: false,
      root: copy,
      logLevel: "silent",
      plugins: [resolveFromFelia(FELIA_DIR), ...reactApp()],
      build: { write: false, lib: { entry: path.join(copy, "entry.ts"), formats: ["es"], fileName: "entry" } },
    });
    const files = (Array.isArray(output) ? output : [output]).flatMap((result) =>
      "output" in result ? result.output : [],
    );
    const css = files.map((file) => ("source" in file ? String(file.source) : "")).join("\n");
    expect(css).toContain("--tw-enter-opacity");
  }, 60_000);
});
