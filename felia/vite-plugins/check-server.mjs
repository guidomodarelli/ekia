/**
 * Checks that a compiled Felia (`<out>/felia/wrangler.json`, from `vite build`) loads and answers, before `felia.py
 * build` hands it to the running Felia: `wrangler dev` stops serving when the new server breaks while it loads, so a
 * server that compiles but throws must never reach `felia/dist`.
 *
 * It runs the compiled server in workerd (wrangler's `createTestHarness`, with an R2 in memory: never Felia's data nor
 * its ports) and asks `GET /api/server-build`. Usage: `node check-server.mjs <out folder>`. Exit code 0 and
 * `{"id": …}` on stdout when it answers; 1 and the reason on stderr when it does not.
 */
import path from "node:path";
import { createTestHarness } from "wrangler";

const outDir = process.argv[2];
if (!outDir) {
  console.error("check-server: falta la carpeta compilada (node check-server.mjs <dist>)");
  process.exit(2);
}
const harness = createTestHarness({ workers: [{ configPath: path.join(outDir, "felia", "wrangler.json") }] });
try {
  await harness.listen();
  const answer = await harness.fetch("http://127.0.0.1/api/server-build");
  const text = await answer.text();
  if (answer.status !== 200) throw new Error(`GET /api/server-build respondió ${answer.status}: ${text.slice(0, 300)}`);
  process.stdout.write(`${text.trim()}\n`);
  await harness.close();
  process.exit(0);
} catch (loadError) {
  const logs = harness
    .getLogs()
    .map((entry) => entry.message ?? JSON.stringify(entry))
    .join("\n");
  console.error(
    `check-server: el servidor compilado no arranca: ${loadError?.stack || loadError}\n${logs}`.slice(0, 3000),
  );
  await harness.close().catch(() => {});
  process.exit(1);
}
