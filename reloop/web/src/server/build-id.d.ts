/**
 * Which server this is: a hash of the compiled server, written by `vite build` (`vite-plugins/server-build.ts`, through
 * `define`). `reloop.py build` waits until Reloop answers it in `GET /api/server-build`.
 */
declare const RELOOP_SERVER_BUILD: string;
