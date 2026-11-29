// @vitest-environment node
/**
 * Tests of `liveDistGuard` (vite-plugins/live-dist-guard.ts): `bun run build` empties `felia/dist` before writing,
 * and the Felia that is running serves from there. With that Felia on, the build into `felia/dist` refuses; into another
 * folder (`felia.py build`, the sandbox and the tests use `FELIA_OUT_DIR`), in another checkout (a worktree, whose
 * `felia/` has no `server.pid` from `felia.py start`) or with Felia off, it goes on.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { liveDistGuard } from "../vite-plugins/live-dist-guard.ts";

let feliaDir: string;
let felia: Server | undefined;

/** A Felia that answers `/api/me`, on a free port. */
async function runningFelia(): Promise<number> {
  felia = createServer((_request, response) => response.end("{}"));
  await new Promise<void>((resolve) => felia!.listen(0, "127.0.0.1", resolve));
  return (felia.address() as AddressInfo).port;
}

/** What `felia.py start` leaves in the `felia/` it serves. */
function startedHere(): void {
  writeFileSync(path.join(feliaDir, "server.pid"), "1234");
}

async function build(outDir: string, environment: NodeJS.ProcessEnv): Promise<void> {
  const plugin = liveDistGuard(feliaDir, outDir, environment);
  const hook = plugin.config as (config: object, env: { command: string; mode: string }) => Promise<void>;
  await hook({}, { command: "build", mode: "production" });
}

beforeEach(() => {
  feliaDir = mkdtempSync(path.join(tmpdir(), "felia-guard-"));
});

afterEach(async () => {
  await new Promise<void>((resolve) => (felia ? felia.close(() => resolve()) : resolve()));
  felia = undefined;
  rmSync(feliaDir, { recursive: true, force: true });
});

describe("liveDistGuard", () => {
  it("con Felia prendida desde este felia/ no deja compilar en felia/dist", async () => {
    const port = await runningFelia();
    startedHere();
    await expect(
      build(path.join(feliaDir, "dist"), { FELIA_PORT: String(port) }),
      "ERROR: bun run build vació felia/dist con Felia prendida. POR QUÉ: Felia sirve desde ahí y queda sin páginas ni servidor (29/11/2026). CÓMO: liveDistGuard corta el build y pide python tools/felia.py build.",
    ).rejects.toThrow(/felia\.py build/);
  });

  it("en otro checkout (un worktree, sin server.pid) compila en su felia/dist aunque Felia esté prendida", async () => {
    const port = await runningFelia();
    await expect(
      build(path.join(feliaDir, "dist"), { FELIA_PORT: String(port) }),
      "ERROR: liveDistGuard frenó bun run build en un worktree. POR QUÉ: la Felia prendida sirve desde otro felia/dist, y AGENTS.md permite bun run build en un worktree. CÓMO: frená solo si este felia/ tiene el server.pid que deja felia.py start.",
    ).resolves.toBeUndefined();
  });

  it("con Felia prendida compila en otra carpeta (felia.py build, la sandbox, los tests)", async () => {
    const port = await runningFelia();
    startedHere();
    await expect(build(path.join(feliaDir, "otra-salida"), { FELIA_PORT: String(port) })).resolves.toBeUndefined();
  });

  it("con Felia apagada compila en felia/dist aunque quede un server.pid viejo", async () => {
    const port = await runningFelia();
    startedHere();
    await new Promise<void>((resolve) => felia!.close(() => resolve()));
    felia = undefined;
    await expect(build(path.join(feliaDir, "dist"), { FELIA_PORT: String(port) })).resolves.toBeUndefined();
  });
});
