// @vitest-environment node
/**
 * Tests of `liveDistGuard` (vite-plugins/live-dist-guard.ts): `bun run build` empties `felia/dist` before writing,
 * and the Felia that is running serves from there. With that Felia on, the build into `felia/dist` refuses; into another
 * folder (`felia.py build`, the sandbox and the tests use `FELIA_OUT_DIR`) or with Felia off, it goes on.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { liveDistGuard } from "../vite-plugins/live-dist-guard.ts";

const FELIA_DIR = path.resolve("felia-test-dir");
let felia: Server | undefined;

/** A Felia that answers `/api/me`, on a free port. */
async function runningFelia(): Promise<number> {
  felia = createServer((_request, response) => response.end("{}"));
  await new Promise<void>((resolve) => felia!.listen(0, "127.0.0.1", resolve));
  return (felia.address() as AddressInfo).port;
}

async function build(outDir: string, environment: NodeJS.ProcessEnv): Promise<void> {
  const plugin = liveDistGuard(FELIA_DIR, outDir, environment);
  const hook = plugin.config as (config: object, env: { command: string; mode: string }) => Promise<void>;
  await hook({}, { command: "build", mode: "production" });
}

afterEach(async () => {
  await new Promise<void>((resolve) => (felia ? felia.close(() => resolve()) : resolve()));
  felia = undefined;
});

describe("liveDistGuard", () => {
  it("con Felia prendida no deja compilar en felia/dist", async () => {
    const port = await runningFelia();
    await expect(
      build(path.join(FELIA_DIR, "dist"), { FELIA_PORT: String(port) }),
      "ERROR: bun run build vació felia/dist con Felia prendida. POR QUÉ: Felia sirve desde ahí y queda sin páginas ni servidor (29/11/2026). CÓMO: liveDistGuard corta el build y pide python tools/felia.py build.",
    ).rejects.toThrow(/felia\.py build/);
  });

  it("con Felia prendida compila en otra carpeta (felia.py build, la sandbox, los tests)", async () => {
    const port = await runningFelia();
    await expect(build(path.resolve("otra-salida"), { FELIA_PORT: String(port) })).resolves.toBeUndefined();
  });

  it("con Felia apagada compila en felia/dist", async () => {
    const port = await runningFelia();
    await new Promise<void>((resolve) => felia!.close(() => resolve()));
    felia = undefined;
    await expect(build(path.join(FELIA_DIR, "dist"), { FELIA_PORT: String(port) })).resolves.toBeUndefined();
  });
});
