import { createHash } from "node:crypto";
import type { Plugin, Rolldown } from "vite";

/** The file the build writes next to the compiled server (`dist/reloop/`); `reloop.py build` reads the id it expects. */
export const SERVER_BUILD_FILE = "server-build.json";
/** The global the server answers in `GET /api/server-build` (`web/src/server/build-id.d.ts`). */
export const SERVER_BUILD_GLOBAL = "RELOOP_SERVER_BUILD";
/** What the global holds in `vite` (dev): the server reloads by itself, nobody waits for an id. */
export const DEV_SERVER_BUILD = "dev";
/** 64 characters, like the sha256 that replaces it: the source map stays aligned. */
const PLACEHOLDER = "reloop-server-build-placeholder-".padEnd(64, "0");

/**
 * Which server a build has: the sha256 of the compiled server's chunks (with the placeholder, in a fixed order).
 *
 * It changes exactly when the compiled server changes, so `reloop.py build` knows, by asking the running Reloop, when the
 * new server is the one answering (`tools/reloop_build.py`).
 *
 * @param chunks the server's chunks: name and code.
 * @returns the sha256, in hex.
 */
export function serverBuildId(chunks: { fileName: string; code: string }[]): string {
  const hash = createHash("sha256");
  for (const chunk of [...chunks].sort((first, second) => (first.fileName < second.fileName ? -1 : 1))) {
    hash.update(`${chunk.fileName}\0${chunk.code}\0`);
  }
  return hash.digest("hex");
}

/**
 * Gives the compiled server its id: `RELOOP_SERVER_BUILD` is replaced by {@link serverBuildId} of its own code, and
 * `server-build.json` (`{ "id": … }`) goes next to it.
 *
 * @param serverEnvironment the name of the server's Vite environment (`reloop`: the Worker's name).
 * @returns the Vite plugin.
 */
export function serverBuild(serverEnvironment: string): Plugin {
  return {
    name: "reloop:server-build",
    config: (_config, { command }) => ({
      define: { [SERVER_BUILD_GLOBAL]: JSON.stringify(command === "build" ? PLACEHOLDER : DEV_SERVER_BUILD) },
    }),
    applyToEnvironment: (environment) => environment.name === serverEnvironment,
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((file): file is Rolldown.OutputChunk => file.type === "chunk");
      const withId = chunks.filter((chunk) => chunk.code.includes(PLACEHOLDER));
      if (withId.length === 0)
        this.error(
          `reloop:server-build: el servidor compilado no usa ${SERVER_BUILD_GLOBAL} (revisá web/src/server/routes/session.ts)`,
        );
      const id = serverBuildId(chunks);
      for (const chunk of withId) chunk.code = chunk.code.replaceAll(PLACEHOLDER, id);
      this.emitFile({ type: "asset", fileName: SERVER_BUILD_FILE, source: `${JSON.stringify({ id })}\n` });
    },
  };
}
