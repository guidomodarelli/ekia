import { createServer } from "node:net";

/** The running Reloop's port when `RELOOP_PORT` does not say another (as in `tools/reloop.py`). */
export const RELOOP_PORT = 8795;
/** The phone door's port (`tools/phone.py`). */
export const PHONE_DOOR_PORT = 8796;
/**
 * The ports the dev server never takes: the running Reloop's and the phone door's. The same list as `PROTECTED_PORTS`
 * in `tools/reloop_sandbox.py`.
 */
export const PROTECTED_PORTS: ReadonlySet<number> = new Set([RELOOP_PORT, PHONE_DOOR_PORT]);

/** The port the dev server tries first (Vite's usual one); when it is busy, it takes another free one. */
export const DEFAULT_DEV_PORT = 5173;
/** The only interface the dev server listens on: Reloop only answers on this computer. */
export const DEV_HOST = "127.0.0.1";
const FREE_PORT_ATTEMPTS = 20;

/**
 * Listens on `port` (0: any free one) for a moment and gives back the port it got, or null when it is busy.
 *
 * @param port the port to try.
 * @returns the port that was free, or null.
 */
function tryListen(port: number): Promise<number | null> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(null));
    probe.listen(port, DEV_HOST, () => {
      const address = probe.address();
      const freePort = typeof address === "object" && address ? address.port : null;
      probe.close(() => resolve(freePort));
    });
  });
}

/**
 * The dev server's port: the one asked for (`vite --port`), else `DEFAULT_DEV_PORT`, else any free one. Never the
 * running Reloop's nor the phone door's.
 *
 * @param requested the port given on the command line or in the config, if any.
 * @returns the port to listen on.
 * @throws when `requested` is a protected port, or no free port turns up.
 */
export async function pickDevPort(requested: number | undefined): Promise<number> {
  if (requested !== undefined) {
    if (PROTECTED_PORTS.has(requested)) {
      throw new Error(
        `reloop:dev-server: el servidor de desarrollo no puede usar el puerto ${requested}: es del Reloop que está ` +
          `andando (${RELOOP_PORT}) o de la puerta del celu (${PHONE_DOOR_PORT}). Sacá --port o elegí otro.`,
      );
    }
    return requested;
  }
  if ((await tryListen(DEFAULT_DEV_PORT)) !== null) return DEFAULT_DEV_PORT;
  for (let attempt = 0; attempt < FREE_PORT_ATTEMPTS; attempt++) {
    const freePort = await tryListen(0);
    if (freePort !== null && !PROTECTED_PORTS.has(freePort)) return freePort;
  }
  throw new Error(`reloop:dev-server: no encontré un puerto libre después de ${FREE_PORT_ATTEMPTS} intentos`);
}
