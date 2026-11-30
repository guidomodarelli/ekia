import type { Plugin } from "vite";
import { DEV_HOST, pickDevPort } from "./dev-port.ts";

/**
 * The dev server of `bun run dev` (and `reloop.py dev`): Vite with HMR for the React app and, in the same process, Reloop's
 * server (`@cloudflare/vite-plugin` runs the Worker of `web/src/server` and reloads it on save) with its own local R2
 * (`dev-state.ts`). This plugin only picks where it listens: on 127.0.0.1 and on a port of its own (`pickDevPort`), never
 * the running Reloop's (8795) nor the phone door's (8796). It says where its data is once it listens.
 *
 * @param devDataDir the dev server's own store.
 * @returns the Vite plugin, active only in `vite` (serve).
 */
export function reloopDevServer(devDataDir: string): Plugin {
  return {
    name: "reloop:dev-server",
    apply: (_config, { command, isPreview }) => command === "serve" && !isPreview,
    async config(config) {
      return {
        server: {
          host: config.server?.host ?? DEV_HOST,
          port: await pickDevPort(config.server?.port),
          strictPort: true,
        },
      };
    },
    configureServer(server) {
      server.httpServer?.once("listening", () => {
        server.config.logger.info(
          `  Reloop de desarrollo: su servidor corre acá mismo, con sus propios datos en ${devDataDir} (nunca los del Reloop real). Ctrl+C lo apaga.`,
        );
      });
    },
  };
}
