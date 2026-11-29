/**
 * Loads one of `web/public`'s classic scripts on demand, once: the library uses two that other pages share or that
 * are plain libraries (`/proyecto.js`, the new project dialog; `/mp4fix.js`, which finishes Chrome's MP4 recordings).
 */

const loading = new Map<string, Promise<void>>();

/**
 * Adds `<script src>` the first time and resolves when it ran. A failure is forgotten, so the next call tries again.
 *
 * @param src the script's address (`/proyecto.js`).
 * @returns when it is ready.
 */
export function loadClassicScript(src: string): Promise<void> {
  const pending = loading.get(src);
  if (pending) return pending;
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error(`loadClassicScript: no se pudo cargar ${src}`)));
    document.head.appendChild(script);
  }).catch((loadError: unknown) => {
    loading.delete(src);
    throw loadError;
  });
  loading.set(src, promise);
  return promise;
}
