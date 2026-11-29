// @vitest-environment node
/**
 * `server-build.json`'s id (vite-plugins/server-build.ts): it has to change exactly when wrangler rebuilds the server
 * (`_worker.js` or a file it imports), because `felia.py build` waits for that id before removing the files that are
 * gone. If it did not change with an import, the build would remove a page the old server still serves.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serverBuildId } from "../vite-plugins/server-build.ts";

let publicDir: string;

function writePublic(file: string, content: string): void {
  writeFileSync(path.join(publicDir, file), content);
}

beforeEach(() => {
  publicDir = mkdtempSync(path.join(tmpdir(), "felia-server-build-"));
  writePublic(
    "_worker.js",
    'import APP_ROUTES from "./app-routes.json";\nimport SERVER_BUILD from "./server-build.json";\nimport { helper } from "./helper.js";\nexport default {};\n',
  );
  writePublic("helper.js", 'import LIST from "./list.json";\nexport const helper = LIST;\n');
  writePublic("list.json", "[]");
  writePublic("app-routes.json", '{ "routes": [] }');
  writePublic("tw.css", "body {}");
});

afterEach(() => rmSync(publicDir, { recursive: true, force: true }));

describe("serverBuildId", () => {
  it("changes with the server and with every file it imports, directly or not", () => {
    const changes: Array<[file: string, content: string]> = [
      [
        "_worker.js",
        'import APP_ROUTES from "./app-routes.json";\nimport { helper } from "./helper.js";\nexport default { helper };\n',
      ],
      ["app-routes.json", '{ "routes": [{ "path": "/studio" }] }'],
      ["list.json", "[1]"],
    ];
    const unchanged: string[] = [];
    for (const [file, content] of changes) {
      const before = serverBuildId(publicDir);
      writePublic(file, content);
      if (serverBuildId(publicDir) === before)
        unchanged.push(
          `ERROR: el id de server-build.json no cambió al cambiar ${file}. POR QUÉ: wrangler rearma el servidor con ` +
            "cada archivo que importa _worker.js y felia.py build borraría páginas antes de tiempo. CÓMO: revisá " +
            "serverFiles en felia/vite-plugins/server-build.ts.",
        );
    }
    expect(unchanged).toEqual([]);
  });

  it("stays the same with files the server does not import, and with server-build.json itself", () => {
    const before = serverBuildId(publicDir);
    writePublic("tw.css", "body { color: red }");
    writePublic("server-build.json", '{ "id": "otro" }');
    expect(serverBuildId(publicDir)).toBe(before);
  });
});
