// @vitest-environment node
/**
 * `server-build.json`'s id (vite-plugins/server-build.ts): it has to change exactly when the compiled server changes,
 * because `reloop.py build` waits until the running Reloop answers that id before removing the files that are gone. If it
 * did not change with a chunk, the build would remove a page the old server still serves.
 */
import { describe, expect, it } from "vitest";
import { serverBuildId } from "../vite-plugins/server-build.ts";

const server = [
  { fileName: "index.js", code: "export default { fetch() {} };" },
  { fileName: "chunk-routes.js", code: "export const routes = [];" },
];

describe("serverBuildId", () => {
  it("changes when any chunk of the compiled server changes", () => {
    const before = serverBuildId(server);
    const unchanged = server
      .map((_, index) =>
        server.map((chunk, other) => (other === index ? { ...chunk, code: `${chunk.code}\n// cambio` } : chunk)),
      )
      .filter((changed) => serverBuildId(changed) === before)
      .map((changed) => changed.map((chunk) => chunk.fileName).join(","));
    expect(
      unchanged,
      "ERROR: el id de server-build.json no cambió al cambiar un pedazo del servidor compilado. POR QUÉ: reloop.py build borraría páginas antes de que Reloop cargue el servidor nuevo. CÓMO: revisá serverBuildId en reloop/vite-plugins/server-build.ts.",
    ).toEqual([]);
  });

  it("is the same whatever the order of the chunks", () => {
    expect(serverBuildId([server[1]!, server[0]!])).toBe(serverBuildId(server));
  });
});
