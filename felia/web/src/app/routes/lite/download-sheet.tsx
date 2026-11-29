/**
 * Download to Photos (one video or several). On the iPhone, the only way for a video to reach Photos from a web page is
 * the system share sheet: first the files download completely (the mascot walks) and then a tap opens the sheet, where
 * «Guardar video» is. Only the files go, without title or text: with text, iOS sometimes hides «Guardar video». Felia
 * keeps the file exactly as it was uploaded, so what downloads has the same quality as on the computer.
 *
 * It reads `/raw/<vid>` (a file, not the API) with `fetch` to show the progress as it arrives.
 */
import { Show, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { MAX_DOWNLOAD_BYTES } from "./lite-constants.ts";
import { downloadFileName, megabytes } from "./lite-format.ts";
import { Mascot } from "./mascot.tsx";
import styles from "./lite.module.css";

/** A video to download: its id, title (for the file name) and size when the list knows it. */
export interface DownloadItem {
  vid: string;
  title?: string | null;
  size?: number;
}

const SAFARI_HINT = "Abrilo en Safari: se baja a Archivos y desde ahí lo pasás a Fotos.";

/** The original file's address; `asDownload` asks Felia to send it as an attachment (for Safari). */
export const rawVideoUrl = (vid: string, asDownload = false): string =>
  `${location.origin}/raw/${vid}${asDownload ? "?download=1" : ""}`;

/**
 * The download sheet. It starts downloading as soon as it opens.
 *
 * @param props the videos, how to show a toast and what to do when it closes (`saved` when they reached Photos).
 * @returns the sheet.
 */
export function DownloadSheet(props: {
  items: DownloadItem[];
  onToast: (text: string, durationMs?: number) => void;
  onClose: (saved: boolean) => void;
}): JSX.Element {
  const count = () => props.items.length;
  const whatLabel = () => (count() === 1 ? "el video" : `${count()} videos`);
  const [title, setTitle] = createSignal(`Bajando ${whatLabel()}`);
  const [detail, setDetail] = createSignal("Un momento…");
  const [percent, setPercent] = createSignal(0);
  const [walking, setWalking] = createSignal(true);
  const [errorText, setErrorText] = createSignal("");
  const [offerSafari, setOfferSafari] = createSignal(false);
  const [files, setFiles] = createSignal<File[] | null>(null);
  const controller = new AbortController();
  let closed = false;

  const close = (saved: boolean): void => {
    closed = true;
    controller.abort();
    props.onClose(saved);
  };
  const setTexts = (newTitle: string, newDetail = ""): void => {
    setTitle(newTitle);
    setDetail(newDetail);
  };
  const fail = (newTitle: string, newDetail: string, error: unknown, safari: boolean): void => {
    setWalking(false);
    setTexts(newTitle, newDetail);
    if (error) {
      const name = error instanceof Error ? error.name : "Error";
      setErrorText(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      console.error(`lite:download falló (${props.items.map((item) => item.vid).join(", ")})`, error);
    }
    setOfferSafari(safari && count() === 1);
  };
  const tooBig = (bytes: number): void =>
    fail(
      `Es mucho para bajar junto (${megabytes(bytes)})`,
      count() > 1 ? `Elegí menos videos: hasta ${megabytes(MAX_DOWNLOAD_BYTES)} por vez.` : SAFARI_HINT,
      null,
      true,
    );

  async function downloadAll(): Promise<void> {
    let totalBytes = props.items.reduce((sum, item) => sum + (item.size || 0), 0);
    if (totalBytes) setDetail(`0 % · ${megabytes(totalBytes)}`);
    if (!("canShare" in navigator && "File" in window)) {
      fail("Este celu no deja guardar desde acá", SAFARI_HINT, null, true);
      return;
    }
    if (totalBytes > MAX_DOWNLOAD_BYTES) return tooBig(totalBytes);
    const downloaded: File[] = [];
    const usedNames = new Set<string>();
    let receivedBytes = 0;
    let lastPercent = -1;
    try {
      for (const [index, item] of props.items.entries()) {
        const response = await fetch(rawVideoUrl(item.vid), { signal: controller.signal });
        if (!response.ok || !response.body) throw new Error(`«${item.title || item.vid}» respondió ${response.status}`);
        const contentLength = Number(response.headers.get("content-length")) || 0;
        if (!item.size && contentLength) {
          totalBytes += contentLength;
          if (totalBytes > MAX_DOWNLOAD_BYTES) {
            controller.abort();
            return tooBig(totalBytes);
          }
        }
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          receivedBytes += value.length;
          const nowPercent = totalBytes ? Math.min(99, Math.floor((receivedBytes / totalBytes) * 100)) : 0;
          if (nowPercent !== lastPercent) {
            lastPercent = nowPercent;
            setPercent(nowPercent);
            setTexts(
              `Bajando ${whatLabel()}`,
              `${nowPercent} % · ${megabytes(receivedBytes)} de ${megabytes(totalBytes)}` +
                (count() > 1 ? ` · va ${index + 1} de ${count()}` : ""),
            );
          }
        }
        const mimeType = response.headers.get("content-type") || "video/mp4";
        const extension = mimeType.includes("webm") ? "webm" : "mp4";
        downloaded.push(
          new File(chunks as BlobPart[], `${downloadFileName(item.title, usedNames)}.${extension}`, { type: mimeType }),
        );
      }
    } catch (downloadError) {
      if (controller.signal.aborted) return;
      return fail("No se pudo bajar", "Revisá la conexión y probá de nuevo.", downloadError, false);
    }
    if (closed) return;
    if (!navigator.canShare({ files: downloaded })) {
      fail("Este celu no deja guardar este video desde acá", SAFARI_HINT, null, true);
      return;
    }
    setFiles(downloaded);
    setWalking(false);
    setTexts(
      count() === 1 ? "Listo para guardar" : `Listos los ${count()} videos`,
      `Tocá «Guardar en Fotos» y en la hoja que se abre elegí «${count() === 1 ? "Guardar video" : `Guardar ${count()} videos`}».`,
    );
  }

  onSettled(() => {
    void downloadAll();
    return () => controller.abort();
  });

  // the second tap: the iPhone share sheet (it has to open within the same tap)
  const saveToPhotos = (): void => {
    const ready = files();
    if (!ready) return;
    navigator
      .share({ files: ready })
      .then(() => {
        close(true);
        props.onToast(count() === 1 ? "Listo ✓" : `Listo ✓ (${count()} videos)`);
      })
      .catch((shareError: unknown) => {
        if (shareError instanceof Error && shareError.name === "AbortError") return; // closed without choosing
        fail(
          "No se abrió la hoja para guardar",
          "Probá de nuevo. Si sigue sin abrir, abrilo en Safari.",
          shareError,
          true,
        );
      });
  };
  const openInSafari = (): void => {
    window.open(rawVideoUrl(props.items[0]!.vid, true), "_blank");
    close(false);
    props.onToast("Se abre en Safari: queda en Archivos › Descargas", 4500);
  };

  return (
    <div class={styles.sheet} role="dialog" aria-modal="true" aria-label={title()}>
      <div class={styles.backdrop} onClick={() => close(false)} />
      <div class={styles.sheetBody}>
        <div class={styles.sheetBlock}>
          <div class={styles.downloadBox}>
            <Mascot walking={walking()} class={styles.downloadMascot} />
            <b>{title()}</b>
            <p>{detail()}</p>
            <Show when={walking()}>
              <div class={styles.progress}>
                <i style={{ width: `${percent()}%` }} />
              </div>
            </Show>
            <Show when={errorText()}>
              <p class={styles.downloadError}>{errorText()}</p>
            </Show>
          </div>
          <Show when={files()}>
            <button type="button" class={[styles.sheetOption, styles.sheetStrong]} onClick={saveToPhotos}>
              Guardar en Fotos
            </button>
          </Show>
          <Show when={offerSafari()}>
            <button type="button" class={styles.sheetOption} onClick={openInSafari}>
              Abrir en Safari
            </button>
          </Show>
        </div>
        <button type="button" class={styles.sheetCancel} onClick={() => close(false)}>
          {walking() ? "Cancelar" : "Cerrar"}
        </button>
      </div>
    </div>
  );
}
