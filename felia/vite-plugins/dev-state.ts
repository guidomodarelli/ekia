import path from "node:path";

/** Felia's own data (`felia/data`, what `felia.py start` gives `wrangler dev --persist-to`): dev never opens it. */
export const FELIA_DATA_FOLDER = "data";
/** The dev server's own store, next to the real one: `bun run dev` saves here what you try. */
export const DEV_DATA_FOLDER = "dev-data";

/**
 * Where `bun run dev` keeps its local R2 (`@cloudflare/vite-plugin`'s `persistState`): `FELIA_DEV_DATA_DIR`, else
 * `felia/dev-data`. Never Felia's own data: two processes on the same store hang the Felia that is running.
 *
 * @param feliaDir the `felia/` folder.
 * @param environment the process environment.
 * @returns the absolute folder.
 * @throws when the folder is Felia's data (or inside it).
 */
export function devStateDir(feliaDir: string, environment: NodeJS.ProcessEnv): string {
  const chosen = path.resolve(environment.FELIA_DEV_DATA_DIR || path.join(feliaDir, DEV_DATA_FOLDER));
  const realData = path.resolve(feliaDir, FELIA_DATA_FOLDER);
  const inside = path.relative(realData, chosen);
  if (inside === "" || (!inside.startsWith("..") && !path.isAbsolute(inside))) {
    throw new Error(
      `felia:dev-state: el servidor de desarrollo no puede usar ${chosen}: son los datos de la Felia real (${realData}). ` +
        "Dos procesos sobre el mismo almacén la cuelgan. Sacá FELIA_DEV_DATA_DIR o elegí otra carpeta.",
    );
  }
  return chosen;
}
