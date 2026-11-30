/**
 * `bun run build` empties its output folder before writing, and the Reloop that is running serves from `reloop/dist`:
 * compiling there with Reloop on leaves it without pages or server mid-build. This plugin refuses that build and says
 * to use `python tools/reloop.py build`, which compiles into a temporary folder and updates `dist/` without breaking
 * the running Reloop. It only guards the `reloop/` that Reloop was started from (`reloop.py start` leaves `server.pid` there):
 * a build into another folder (`RELOOP_OUT_DIR`: `reloop.py build`, the sandbox, the tests), in another checkout (a
 * worktree, whose `reloop/dist` nobody serves) or with Reloop off goes on.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { DEV_HOST, RELOOP_PORT } from "./dev-port.ts";

/** The folder the running Reloop serves, relative to `reloop/`. */
const LIVE_OUTPUT_FOLDER = "dist";
/** What `reloop.py start` writes in the `reloop/` it serves (tools/reloop.py, `PID_FILE`). */
const STARTED_HERE_FILE = "server.pid";
const RELOOP_PROBE_ROUTE = "/api/me";
const RELOOP_PROBE_TIMEOUT_MS = 1500;

/** Whether a Reloop answers at `url` (any HTTP answer counts: it is on). */
async function reloopAnswers(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(RELOOP_PROBE_TIMEOUT_MS) });
    return true;
  } catch {
    return false; // nothing listening, or it did not answer in time: Reloop is off
  }
}

/**
 * The guard.
 *
 * @param reloopDir the `reloop/` folder.
 * @param outDir where this build writes.
 * @param environment the process environment (`RELOOP_PORT` says which port the running Reloop uses).
 * @returns the plugin.
 */
export function liveDistGuard(reloopDir: string, outDir: string, environment: NodeJS.ProcessEnv): Plugin {
  return {
    name: "reloop:live-dist-guard",
    async config(_config, { command }) {
      if (command !== "build") return;
      if (path.resolve(outDir) !== path.resolve(reloopDir, LIVE_OUTPUT_FOLDER)) return;
      if (!existsSync(path.join(reloopDir, STARTED_HERE_FILE))) return;
      const reloopUrl = `http://${DEV_HOST}:${environment.RELOOP_PORT || RELOOP_PORT}`;
      if (!(await reloopAnswers(reloopUrl + RELOOP_PROBE_ROUTE))) return;
      throw new Error(
        `reloop:live-dist-guard: Reloop está prendido (${reloopUrl}) y sirve desde ${path.resolve(outDir)}: ` +
          `bun run build la vaciaría a mitad de camino. Compilá con python tools/reloop.py build, ` +
          `o apagá Reloop (python tools/reloop.py stop) antes de bun run build.`,
      );
    },
  };
}
