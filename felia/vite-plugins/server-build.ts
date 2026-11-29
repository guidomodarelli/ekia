import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/** The file the build writes next to `_worker.js`; the server imports it and answers it on `GET /api/server-build`. */
export const SERVER_BUILD_FILE = "server-build.json";
const WORKER_FILE = "_worker.js";
/** `import X from "./file"` at the start of a line: the relative files wrangler bundles with the server. */
const RELATIVE_IMPORT = /^\s*import\s+(?:[^"';]*?\s+from\s+)?["'](\.\/[^"']+)["']/gm;

/**
 * The relative files `file` imports (and those they import), inside `folder`, never `server-build.json` itself.
 *
 * @param folder the folder of `_worker.js` (`web/public`).
 * @param file the file to read, relative to `folder`.
 * @param found the files already found (also the result).
 * @returns `found`, in the order they were found.
 */
function serverFiles(folder: string, file: string, found: string[] = []): string[] {
  found.push(file);
  if (!file.endsWith(".js")) return found;
  const source = readFileSync(path.join(folder, file), "utf8");
  for (const [, relative = ""] of source.matchAll(RELATIVE_IMPORT)) {
    const imported = path.posix.normalize(relative);
    if (imported !== SERVER_BUILD_FILE && !found.includes(imported)) serverFiles(folder, imported, found);
  }
  return found;
}

/**
 * Which server a build has: a hash of `_worker.js` and every file it imports (what wrangler bundles and watches).
 *
 * It changes exactly when wrangler has to rebuild the server, so `felia.py build` knows, by asking the running Felia,
 * when the new server is the one answering (`tools/felia_build.py`).
 *
 * @param publicDir the folder with `_worker.js` (`web/public`).
 * @returns the sha256, in hex.
 */
export function serverBuildId(publicDir: string): string {
  const hash = createHash("sha256");
  const files = serverFiles(publicDir, WORKER_FILE);
  files.sort(); // the same id whatever the order of the imports
  for (const file of files) {
    hash.update(`${file}\0`);
    hash.update(readFileSync(path.join(publicDir, file)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

/**
 * Writes `server-build.json` (`{ "id": serverBuildId }`) next to `_worker.js` in the output of `vite build`.
 *
 * @param publicDir the folder with `_worker.js` (`web/public`).
 * @returns the Vite plugin (only for `vite build`).
 */
export function serverBuild(publicDir: string): Plugin {
  return {
    name: "felia:server-build",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: SERVER_BUILD_FILE,
        source: `${JSON.stringify({ id: serverBuildId(publicDir) })}\n`,
      });
    },
  };
}
