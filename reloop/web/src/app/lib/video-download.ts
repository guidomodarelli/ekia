import { fileSizeText } from "./file-size.ts";

/** Límite de la selección completa en memoria, incluso cuando el servidor no conoce el tamaño. */
export const MAX_DOWNLOAD_BYTES = 700e6;

/** El servidor entrega el original como adjunto aun cuando el dispositivo no puede compartir archivos. */
export const videoDownloadUrl = (vid: string) => `/raw/${encodeURIComponent(vid)}?download=1`;

export interface DownloadItem {
  vid: string;
  title?: string | null;
  size?: number;
}

/** La presencia de share por sí sola incluye navegadores que solo comparten enlaces. */
export function canShareVideos(): boolean {
  return (
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    typeof File === "function" &&
    navigator.canShare({ files: [new File([], "video.mp4", { type: "video/mp4" })] })
  );
}

/** The longest file name a downloaded video gets (cut at the last whole word). */
const MAX_FILE_NAME_LENGTH = 70;

/**
 * The name a downloaded video gets in Photos or Files: its title without symbols, cut at a whole word, and never the
 * same twice in one download.
 *
 * @param title the video's title.
 * @param usedNames the names this download already gave (it adds the new one).
 * @returns the name, without extension.
 */
export function downloadFileName(title: string | null | undefined, usedNames: Set<string>): string {
  let name = String(title || "video")
    .replace(/[^\p{L}\p{N} _-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (name.length > MAX_FILE_NAME_LENGTH) name = name.slice(0, MAX_FILE_NAME_LENGTH).replace(/\s+\S*$/, "");
  name = name || "video";
  let candidate = name;
  for (let copy = 2; usedNames.has(candidate); copy++) candidate = `${name} (${copy})`;
  usedNames.add(candidate);
  return candidate;
}

export interface DownloadProgress {
  percent: number;
  detail: string;
}

/**
 * Trae los originales de a uno. El límite también se aplica a los bytes que
 * realmente llegaron para poder cancelar una descarga sin Content-Length.
 * Los archivos se entregan juntos o no se entregan, sin selecciones parciales.
 */
export async function downloadVideos(
  baseUrl: string,
  items: readonly DownloadItem[],
  signal: AbortSignal,
  update: (progress: DownloadProgress) => void,
): Promise<File[] | "tooBig" | "unsupported"> {
  const files: File[] = [];
  const names = new Set<string>();
  let bytes = 0;
  let total = items.reduce((sum, item) => sum + (item.size || 0), 0);
  if (total > MAX_DOWNLOAD_BYTES) return "tooBig";
  let lastPercent = -1;
  for (const [index, item] of items.entries()) {
    const path = "/raw/" + encodeURIComponent(item.vid);
    const response = await fetch(baseUrl.replace(/\/+$/, "") + path, { signal });
    if (!response.ok || !response.body)
      throw new Error(`downloadVideos: GET ${path} respondió ${response.status} sin un video disponible`);
    const length = Number(response.headers.get("content-length")) || 0;
    if (length) total += length - (item.size || 0);
    if (total > MAX_DOWNLOAD_BYTES) {
      await response.body.cancel();
      return "tooBig";
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_DOWNLOAD_BYTES) {
        await reader.cancel();
        return "tooBig";
      }
      chunks.push(value);
      const percent = total ? Math.min(99, Math.floor((100 * bytes) / total)) : 0;
      if (percent !== lastPercent) {
        lastPercent = percent;
        const part = items.length > 1 ? ` · ${index + 1} de ${items.length}` : "";
        update({
          percent,
          detail:
            (total ? `${percent} % · ${fileSizeText(bytes)} de ${fileSizeText(total)}` : fileSizeText(bytes)) + part,
        });
      }
    }
    if (!chunks.length)
      throw new Error(`downloadVideos: GET ${path} respondió ${response.status} con un archivo vacío`);
    const type = response.headers.get("content-type")?.split(";")[0] || "video/mp4";
    const extension = type === "video/webm" ? "webm" : type === "video/quicktime" ? "mov" : "mp4";
    files.push(new File(chunks as BlobPart[], downloadFileName(item.title, names) + "." + extension, { type }));
  }
  return navigator.canShare({ files }) ? files : "unsupported";
}
