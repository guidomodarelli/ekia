import path from "node:path";

/** Reloop's own data (`reloop/data`, what `reloop.py start` gives `wrangler dev --persist-to`): dev never opens it. */
export const RELOOP_DATA_FOLDER = "data";
/** The dev server's own store, next to the real one: `bun run dev` saves here what you try. */
export const DEV_DATA_FOLDER = "dev-data";

/**
 * Where `bun run dev` keeps its local R2 (`@cloudflare/vite-plugin`'s `persistState`): `RELOOP_DEV_DATA_DIR`, else
 * `reloop/dev-data`. Never Reloop's own data: two processes on the same store hang the Reloop that is running.
 *
 * @param reloopDir the `reloop/` folder.
 * @param environment the process environment.
 * @returns the absolute folder.
 * @throws when the folder is Reloop's data (or inside it).
 */
export function devStateDir(reloopDir: string, environment: NodeJS.ProcessEnv): string {
  const chosen = path.resolve(environment.RELOOP_DEV_DATA_DIR || path.join(reloopDir, DEV_DATA_FOLDER));
  const realData = path.resolve(reloopDir, RELOOP_DATA_FOLDER);
  const inside = path.relative(realData, chosen);
  if (inside === "" || (!inside.startsWith("..") && !path.isAbsolute(inside))) {
    throw new Error(
      `reloop:dev-state: el servidor de desarrollo no puede usar ${chosen}: son los datos del Reloop real (${realData}). ` +
        "Dos procesos sobre el mismo almacén lo cuelgan. Sacá RELOOP_DEV_DATA_DIR o elegí otra carpeta.",
    );
  }
  return chosen;
}
