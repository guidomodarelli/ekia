/**
 * Which server this is: a hash of the compiled server, written by `vite build` (`vite-plugins/server-build.ts`, through
 * `define`). `felia.py build` waits until Felia answers it in `GET /api/server-build`.
 */
declare const FELIA_SERVER_BUILD: string;
