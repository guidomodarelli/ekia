/**
 * The plugins that compile Reloop's React app, shared by `vite.config.ts` (build and dev) and `vitest.config.ts`, so the
 * tests run the same compiled components the browser runs.
 *
 * - `@vitejs/plugin-react` with the native React Compiler of Oxc (`compiler`, which loads `oxc-transform-react`): it
 *   memoizes every component and hook at build time, so the pages need no `useMemo`/`useCallback` by hand. No Babel.
 * - `compiler.reportDiagnostics`: when the compiler skips a function (a rule of React broken), Vite warns with the reason
 *   instead of leaving it silently unmemoized. `tests/react-compiler.test.ts` fails on any of those warnings.
 * - Tailwind v4 (`@tailwindcss/vite`), which reads `web/src/ui/theme.css`.
 */
import tailwindcss from "@tailwindcss/vite";
import react, { type ReactCompilerOptions } from "@vitejs/plugin-react";
import type { PluginOption } from "vite";

/** React Compiler's options: the same ones `tests/react-compiler.test.ts` runs over each file. */
export const REACT_COMPILER_OPTIONS: ReactCompilerOptions = { reportDiagnostics: true };

/**
 * The app's compile plugins.
 *
 * @returns React (with React Compiler) and Tailwind.
 */
export function reactApp(): PluginOption[] {
  return [tailwindcss(), react({ compiler: REACT_COMPILER_OPTIONS })];
}
