/**
 * `bun run build` empties its output folder before writing, and the Felia that is running serves from `felia/dist`:
 * compiling there with Felia on leaves it without pages or server mid-build. This plugin refuses that build and says
 * to use `python tools/felia.py build`, which compiles into a temporary folder and updates `dist/` without breaking
 * the running Felia. It only guards the `felia/` that Felia was started from (`felia.py start` leaves `server.pid` there):
 * a build into another folder (`FELIA_OUT_DIR`: `felia.py build`, the sandbox, the tests), in another checkout (a
 * worktree, whose `felia/dist` nobody serves) or with Felia off goes on.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { DEV_HOST, FELIA_PORT } from "./dev-port.ts";

/** The folder the running Felia serves, relative to `felia/`. */
const LIVE_OUTPUT_FOLDER = "dist";
/** What `felia.py start` writes in the `felia/` it serves (tools/felia.py, `PID_FILE`). */
const STARTED_HERE_FILE = "server.pid";
const FELIA_PROBE_ROUTE = "/api/me";
const FELIA_PROBE_TIMEOUT_MS = 1500;

/** Whether a Felia answers at `url` (any HTTP answer counts: it is on). */
async function feliaAnswers(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(FELIA_PROBE_TIMEOUT_MS) });
    return true;
  } catch {
    return false; // nothing listening, or it did not answer in time: Felia is off
  }
}

/**
 * The guard.
 *
 * @param feliaDir the `felia/` folder.
 * @param outDir where this build writes.
 * @param environment the process environment (`FELIA_PORT` says which port the running Felia uses).
 * @returns the plugin.
 */
export function liveDistGuard(feliaDir: string, outDir: string, environment: NodeJS.ProcessEnv): Plugin {
  return {
    name: "felia:live-dist-guard",
    async config(_config, { command }) {
      if (command !== "build") return;
      if (path.resolve(outDir) !== path.resolve(feliaDir, LIVE_OUTPUT_FOLDER)) return;
      if (!existsSync(path.join(feliaDir, STARTED_HERE_FILE))) return;
      const feliaUrl = `http://${DEV_HOST}:${environment.FELIA_PORT || FELIA_PORT}`;
      if (!(await feliaAnswers(feliaUrl + FELIA_PROBE_ROUTE))) return;
      throw new Error(
        `felia:live-dist-guard: Felia está prendida (${feliaUrl}) y sirve desde ${path.resolve(outDir)}: ` +
          `bun run build la vaciaría a mitad de camino. Compilá con python tools/felia.py build, ` +
          `o apagá Felia (python tools/felia.py stop) antes de bun run build.`,
      );
    },
  };
}
