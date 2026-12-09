/**
 * Closing a Vite dev server for a test that then deletes the folder of its dependency cache.
 *
 * `vite.close()` cancels the dependency optimizer without waiting for it (`createDepsOptimizer().close()` and
 * `runOptimizeDeps().cancel()` in Vite 8): a run that is already writing keeps writing its bundles into
 * `<cacheDir>/deps_temp_*` after `close()` returned, so a `rmSync` of the folder right after fails with ENOTEMPTY (seen in
 * the CI, and 1 of 15 runs of reloop-dev-server.test.ts on a loaded machine). The optimizer's own protocol says when it is
 * idle: it works in `deps_temp_*` and renames it to the final folder when it commits. Waiting for that before `close()`
 * leaves nothing running; a run that is only scheduled (not started) is cleared by `close()`.
 */
import { existsSync, readdirSync } from "node:fs";
import type { ViteDevServer } from "vite";

const OPTIMIZER_WORKING_FOLDER_PREFIX = "deps_temp";
const OPTIMIZER_IDLE_TIMEOUT_MS = 60_000;
const OPTIMIZER_POLL_MS = 25;

/** Whether the dependency optimizer of the cache at `cacheDir` is in the middle of a run. */
const optimizerIsRunning = (cacheDir: string): boolean =>
  existsSync(cacheDir) && readdirSync(cacheDir).some((name) => name.startsWith(OPTIMIZER_WORKING_FOLDER_PREFIX));

/**
 * Waits for the dependency optimizer to finish its run, then closes `vite`.
 *
 * @throws when the optimizer is still running after {@link OPTIMIZER_IDLE_TIMEOUT_MS}.
 */
export async function closeViteDevServer(vite: ViteDevServer): Promise<void> {
  const { cacheDir } = vite.config;
  const deadline = Date.now() + OPTIMIZER_IDLE_TIMEOUT_MS;
  while (optimizerIsRunning(cacheDir)) {
    if (Date.now() > deadline)
      throw new Error(
        `closeViteDevServer: el optimizador de dependencias de Vite sigue trabajando en ${cacheDir} después de ` +
          `${OPTIMIZER_IDLE_TIMEOUT_MS} ms; cerrar el servidor ahora deja escrituras sueltas en esa carpeta`,
      );
    await new Promise((resolve) => setTimeout(resolve, OPTIMIZER_POLL_MS));
  }
  await vite.close();
}
