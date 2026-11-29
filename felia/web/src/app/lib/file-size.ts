/**
 * A file's weight as the person reads it: «35 MB» (never «0 MB») and, from a gigabyte, «1,3 GB» with a decimal comma.
 * Lite's downloads and the raw videos of a Contenido a escala project say it this way. (The sidebar's storage keeps
 * its own `formatBytes`, in binary units, like the storage it compares against.)
 *
 * @param bytes the size.
 * @returns the text.
 */
export function fileSizeText(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1).replace(".", ",")} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}
