// @vitest-environment node
/**
 * React Compiler (the native one of Oxc, `oxc-transform-react`, which `@vitejs/plugin-react` runs with `compiler`; see
 * `vite-plugins/react-app.ts`) memoizes every component and hook of the app and of the shared components.
 *
 * - It is on in the real build: `vite.config.ts` has the compiler plugin, and a component built with the app's plugins
 *   comes out memoized (with React's memo cache).
 * - When it cannot compile a function (a component that mutates its props, reads a ref while rendering, breaks the
 *   rules of hooks…) it does not fail the build: it leaves it without memoization and only warns. This test runs the
 *   same compiler, with the same options, over each file and fails on any diagnostic, with the reason.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "oxc-transform-react";
import { build, resolveConfig } from "vite";
import { afterAll, assert, describe, expect, it } from "vitest";
import { REACT_COMPILER_OPTIONS, reactApp } from "../vite-plugins/react-app.ts";

const RELOOP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB_SOURCES = path.join(RELOOP_DIR, "web", "src");
/** The React code: the app and the shared components (`ui/reui/` is ReUI's own code, compiled too). */
const REACT_FOLDERS = ["app", "ui"].map((folder) => path.join(WEB_SOURCES, folder));
/** What a memoized component imports: React's memo cache (`c`), kept external in the fixture build. */
const COMPILER_RUNTIME = "react/compiler-runtime";
/** The name `@vitejs/plugin-react` gives its React Compiler plugin. */
const COMPILER_PLUGIN_NAME = "vite:react-compiler";

const scratchDirs: string[] = [];
afterAll(() => {
  for (const dir of scratchDirs) rmSync(dir, { recursive: true, force: true });
});

function reactFiles(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    if (statSync(full).isDirectory()) return reactFiles(full);
    return name.endsWith(".tsx") || (name.endsWith(".ts") && name.startsWith("use-")) ? [full] : [];
  });
}

/**
 * Compiles one file the way the build does and answers what the compiler said.
 *
 * @param file the source file.
 * @returns whether it came out memoized and the diagnostics (each with where and why).
 */
async function compile(file: string): Promise<{ memoized: boolean; diagnostics: string[] }> {
  const result = await transform(file, readFileSync(file, "utf8"), {
    jsx: { runtime: "automatic" },
    reactCompiler: REACT_COMPILER_OPTIONS,
  });
  const relative = path.relative(RELOOP_DIR, file).replaceAll("\\", "/");
  return {
    memoized: result.code.includes(COMPILER_RUNTIME),
    diagnostics: result.errors.map(
      (error) => `${relative}: ${error.message}${error.codeframe ? `\n${error.codeframe}` : ""}`,
    ),
  };
}

describe("React Compiler", () => {
  it("is on in vite.config.ts", async () => {
    const outDir = mkdtempSync(path.join(tmpdir(), "reloop-compiler-config-"));
    scratchDirs.push(outDir);
    process.env.RELOOP_OUT_DIR = outDir;
    try {
      const config = await resolveConfig({ configFile: path.join(RELOOP_DIR, "vite.config.ts") }, "build");
      assert.include(
        config.plugins.map((plugin) => plugin.name),
        COMPILER_PLUGIN_NAME,
        "ERROR: vite.config.ts no tiene React Compiler. POR QUÉ: los componentes salen sin memoizar y se vuelven a " +
          "renderizar enteros en cada cambio. CÓMO: usá reactApp() de vite-plugins/react-app.ts en sus plugins.",
      );
    } finally {
      delete process.env.RELOOP_OUT_DIR;
    }
  }, 60_000);

  it("memoizes a component built with the app's plugins", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "reloop-compiler-build-"));
    scratchDirs.push(root);
    const entry = path.join(root, "counter.tsx");
    writeFileSync(
      entry,
      'import { useState } from "react";\n' +
        "export function Counter({ label }: { label: string }) {\n" +
        "  const [count, setCount] = useState(0);\n" +
        "  return <button onClick={() => setCount(count + 1)}>{label} {count}</button>;\n" +
        "}\n",
    );
    const output = await build({
      configFile: false,
      root,
      logLevel: "silent",
      plugins: reactApp(),
      build: {
        write: false,
        lib: { entry, formats: ["es"], fileName: "counter" },
        rolldownOptions: { external: [/^react/] },
      },
    });
    const chunks = (Array.isArray(output) ? output : [output]).flatMap((result) =>
      "output" in result ? result.output : [],
    );
    const code = chunks.map((chunk) => ("code" in chunk ? chunk.code : "")).join("\n");
    assert.include(
      code,
      COMPILER_RUNTIME,
      "ERROR: un componente compilado con reactApp() no salió memoizado. POR QUÉ: React Compiler no está corriendo en " +
        "el build. CÓMO: revisá vite-plugins/react-app.ts (react({ compiler })) y que oxc-transform-react esté instalado.",
    );
  }, 60_000);

  it("compiles every component and hook of the app and of web/src/ui without a diagnostic", async () => {
    const files = REACT_FOLDERS.flatMap(reactFiles);
    const results = await Promise.all(files.map(compile));
    const diagnostics = results.flatMap((result) => result.diagnostics);

    expect(
      diagnostics.map(
        (where) =>
          `ERROR: React Compiler no compiló ${where}\nPOR QUÉ: esa función queda sin memoizar (se vuelve a ` +
          "renderizar entera en cada cambio) y nadie se entera, porque el build solo avisa. CÓMO: arreglá lo que dice " +
          "el motivo (las reglas de React: no mutar props ni estado, no leer refs al renderizar, hooks siempre en el " +
          "mismo orden) en ese archivo.",
      ),
    ).toEqual([]);
    expect(
      results.filter((result) => result.memoized).length,
      "React Compiler no memoizó ningún archivo: ¿cambió cómo se configura?",
    ).toBeGreaterThan(0);
  }, 120_000);
});
