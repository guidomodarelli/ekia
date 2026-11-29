/**
 * Loads one of `web/public`'s classic scripts on demand, once: the recorder uses `/mp4fix.js` (it finishes Chrome's MP4
 * recordings) and the project dialogs (components/project-dialogs.tsx) use `/proyecto.js`.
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
