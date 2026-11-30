// @vitest-environment node
/**
 * Tests of `liveDistGuard` (vite-plugins/live-dist-guard.ts): `bun run build` empties `reloop/dist` before writing,
 * and the Reloop that is running serves from there. With that Reloop on, the build into `reloop/dist` refuses; into another
 * folder (`reloop.py build`, the sandbox and the tests use `RELOOP_OUT_DIR`), in another checkout (a worktree, whose
 * `reloop/` has no `server.pid` from `reloop.py start`) or with Reloop off, it goes on.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { liveDistGuard } from "../vite-plugins/live-dist-guard.ts";

let reloopDir: string;
let reloop: Server | undefined;

/** A Reloop that answers `/api/me`, on a free port. */
async function runningReloop(): Promise<number> {
  reloop = createServer((_request, response) => response.end("{}"));
  await new Promise<void>((resolve) => reloop!.listen(0, "127.0.0.1", resolve));
  return (reloop.address() as AddressInfo).port;
}

/** What `reloop.py start` leaves in the `reloop/` it serves. */
function startedHere(): void {
  writeFileSync(path.join(reloopDir, "server.pid"), "1234");
}

async function build(outDir: string, environment: NodeJS.ProcessEnv): Promise<void> {
  const plugin = liveDistGuard(reloopDir, outDir, environment);
  const hook = plugin.config as (config: object, env: { command: string; mode: string }) => Promise<void>;
  await hook({}, { command: "build", mode: "production" });
}

beforeEach(() => {
  reloopDir = mkdtempSync(path.join(tmpdir(), "reloop-guard-"));
});

afterEach(async () => {
  await new Promise<void>((resolve) => (reloop ? reloop.close(() => resolve()) : resolve()));
  reloop = undefined;
  rmSync(reloopDir, { recursive: true, force: true });
});

describe("liveDistGuard", () => {
  it("con Reloop prendido desde este reloop/ no deja compilar en reloop/dist", async () => {
    const port = await runningReloop();
    startedHere();
    await expect(
      build(path.join(reloopDir, "dist"), { RELOOP_PORT: String(port) }),
      "ERROR: bun run build vació reloop/dist con Reloop prendido. POR QUÉ: Reloop sirve desde ahí y queda sin páginas ni servidor (29/11/2026). CÓMO: liveDistGuard corta el build y pide python tools/reloop.py build.",
    ).rejects.toThrow(/reloop\.py build/);
  });

  it("en otro checkout (un worktree, sin server.pid) compila en su reloop/dist aunque Reloop esté prendido", async () => {
    const port = await runningReloop();
    await expect(
      build(path.join(reloopDir, "dist"), { RELOOP_PORT: String(port) }),
      "ERROR: liveDistGuard frenó bun run build en un worktree. POR QUÉ: el Reloop prendido sirve desde otro reloop/dist, y AGENTS.md permite bun run build en un worktree. CÓMO: frená solo si este reloop/ tiene el server.pid que deja reloop.py start.",
    ).resolves.toBeUndefined();
  });

  it("con Reloop prendido compila en otra carpeta (reloop.py build, la sandbox, los tests)", async () => {
    const port = await runningReloop();
    startedHere();
    await expect(build(path.join(reloopDir, "otra-salida"), { RELOOP_PORT: String(port) })).resolves.toBeUndefined();
  });

  it("con Reloop apagado compila en reloop/dist aunque quede un server.pid viejo", async () => {
    const port = await runningReloop();
    startedHere();
    await new Promise<void>((resolve) => reloop!.close(() => resolve()));
    reloop = undefined;
    await expect(build(path.join(reloopDir, "dist"), { RELOOP_PORT: String(port) })).resolves.toBeUndefined();
  });
});
