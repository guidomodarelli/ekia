/**
 * Download to Photos (one video or several). On the iPhone, the only way for a video to reach Photos from a web page is
 * the system share sheet: first the files download completely (the mascot walks) and then a tap opens the sheet, where
 * «Guardar video» is. Only the files go, without title or text: with text, iOS sometimes hides «Guardar video». Felia
 * keeps the file exactly as it was uploaded, so what downloads has the same quality as on the computer.
 *
 * It reads `/raw/<vid>` (a file, not the API) with `fetch` to show the progress as it arrives.
 */
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { Sheet } from "../../../ui/dialog.tsx";
import { ProgressBar } from "../../../ui/feedback.tsx";
import { PHONE_SHEET, SHEET_OPTION } from "./action-sheet.tsx";
import { MAX_DOWNLOAD_BYTES } from "./lite-constants.ts";
import { fileSizeText } from "../../lib/file-size.ts";
import { downloadFileName } from "./lite-format.ts";
import { Mascot } from "./mascot.tsx";

/** A video to download: its id, title (for the file name) and size when the list knows it. */
export interface DownloadItem {
  vid: string;
  title?: string | null;
  size?: number;
}

const SAFARI_HINT = "Abrilo en Safari: se baja a Archivos y desde ahí lo pasás a Fotos.";
/** How long the «it opens in Safari» notice stays. */
const SAFARI_TOAST_MS = 4500;

/** The original file's address; `asDownload` asks Felia to send it as an attachment (for Safari). */
export const rawVideoUrl = (vid: string, asDownload = false): string =>
  `${location.origin}/raw/${vid}${asDownload ? "?download=1" : ""}`;

/** What the sheet says while it downloads, when it is ready and when it failed. */
interface DownloadView {
  title: string;
  detail: string;
  percent: number;
  walking: boolean;
  errorText: string;
  offerSafari: boolean;
  files: File[] | null;
}

/** «Bajando el video» or «Bajando 3 videos». */
const whatLabelOf = (count: number): string => (count === 1 ? "el video" : `${count} videos`);

/** The error's name and message, for the line under the sheet's text (it helps when asking for help). */
const errorLine = (error: unknown): string =>
  `${error instanceof Error ? error.name : "Error"}: ${error instanceof Error ? error.message : String(error)}`;

/**
 * Downloads the videos' files and says each change of what the sheet shows. It lives outside the component: the React
 * Compiler does not take a `throw` inside a `try`.
 *
 * @param items the videos.
 * @param onChange what changed in the sheet (never called after the download was stopped).
 * @returns the controller that stops it.
 */
function startDownload(items: DownloadItem[], onChange: (change: Partial<DownloadView>) => void): AbortController {
  const running = new AbortController();
  const count = items.length;
  const update = (change: Partial<DownloadView>) => {
    if (!running.signal.aborted) onChange(change);
  };
  const fail = (title: string, detail: string, error: unknown, safari: boolean): void => {
    if (error) console.error(`lite:download falló (${items.map((item) => item.vid).join(", ")})`, error);
    update({
      walking: false,
      title,
      detail,
      errorText: error ? errorLine(error) : "",
      offerSafari: safari && count === 1,
    });
  };
  const tooBig = (bytes: number): void =>
    fail(
      `Es mucho para bajar junto (${fileSizeText(bytes)})`,
      count > 1 ? `Elegí menos videos: hasta ${fileSizeText(MAX_DOWNLOAD_BYTES)} por vez.` : SAFARI_HINT,
      null,
      true,
    );

  async function downloadAll(): Promise<void> {
    let totalBytes = items.reduce((sum, item) => sum + (item.size || 0), 0);
    if (totalBytes) update({ detail: `0 % · ${fileSizeText(totalBytes)}` });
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
      for (const [index, item] of items.entries()) {
        const response = await fetch(rawVideoUrl(item.vid), { signal: running.signal });
        if (!response.ok || !response.body) throw new Error(`«${item.title || item.vid}» respondió ${response.status}`);
        const contentLength = Number(response.headers.get("content-length")) || 0;
        if (!item.size && contentLength) {
          totalBytes += contentLength;
          if (totalBytes > MAX_DOWNLOAD_BYTES) {
            tooBig(totalBytes);
            running.abort();
            return;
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
            update({
              percent: nowPercent,
              title: `Bajando ${whatLabelOf(count)}`,
              detail:
                `${nowPercent} % · ${fileSizeText(receivedBytes)} de ${fileSizeText(totalBytes)}` +
                (count > 1 ? ` · va ${index + 1} de ${count}` : ""),
            });
          }
        }
        const mimeType = response.headers.get("content-type") || "video/mp4";
        const extension = mimeType.includes("webm") ? "webm" : "mp4";
        downloaded.push(
          new File(chunks as BlobPart[], `${downloadFileName(item.title, usedNames)}.${extension}`, { type: mimeType }),
        );
      }
    } catch (downloadError) {
      if (running.signal.aborted) return;
      return fail("No se pudo bajar", "Revisá la conexión y probá de nuevo.", downloadError, false);
    }
    if (running.signal.aborted) return;
    if (!navigator.canShare({ files: downloaded })) {
      fail("Este celu no deja guardar este video desde acá", SAFARI_HINT, null, true);
      return;
    }
    update({
      files: downloaded,
      walking: false,
      title: count === 1 ? "Listo para guardar" : `Listos los ${count} videos`,
      detail: `Tocá «Guardar en Fotos» y en la hoja que se abre elegí «${count === 1 ? "Guardar video" : `Guardar ${count} videos`}».`,
    });
  }

  void downloadAll();
  return running;
}

/**
 * The download sheet. It starts downloading as soon as it opens.
 *
 * @param props the videos, how to show a toast and what to do when it closes (`saved` when they reached Photos).
 * @returns the sheet.
 */
export function DownloadSheet({
  items,
  onToast,
  onClose,
}: {
  items: DownloadItem[];
  onToast: (text: string, durationMs?: number) => void;
  onClose: (saved: boolean) => void;
}) {
  const count = items.length;
  const [view, setView] = useState<DownloadView>(() => ({
    title: `Bajando ${whatLabelOf(count)}`,
    detail: "Un momento…",
    percent: 0,
    walking: true,
    errorText: "",
    offerSafari: false,
    files: null,
  }));
  // the download running now (closing the sheet stops it)
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    const running = startDownload(items, (change) => setView((current) => ({ ...current, ...change })));
    controller.current = running;
    return () => running.abort();
  }, [items]);

  const close = (saved: boolean): void => {
    controller.current?.abort();
    onClose(saved);
  };

  // the second tap: the iPhone share sheet (it has to open within the same tap)
  const saveToPhotos = (): void => {
    if (!view.files) return;
    navigator
      .share({ files: view.files })
      .then(() => {
        close(true);
        onToast(count === 1 ? "Listo ✓" : `Listo ✓ (${count} videos)`);
      })
      .catch((shareError: unknown) => {
        if (shareError instanceof Error && shareError.name === "AbortError") return; // closed without choosing
        console.error("lite:download la hoja para guardar no se abrió", shareError);
        setView((current) => ({
          ...current,
          walking: false,
          title: "No se abrió la hoja para guardar",
          detail: "Probá de nuevo. Si sigue sin abrir, abrilo en Safari.",
          errorText: errorLine(shareError),
          offerSafari: count === 1,
        }));
      });
  };
  const openInSafari = (): void => {
    window.open(rawVideoUrl(items[0]!.vid, true), "_blank");
    close(false);
    onToast("Se abre en Safari: queda en Archivos › Descargas", SAFARI_TOAST_MS);
  };

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) close(false);
      }}
      side="bottom"
      title={view.title}
      description={view.detail}
      hideCloseButton
      className={cn(
        PHONE_SHEET,
        "pt-5 [&_[data-slot=sheet-header]]:px-[18px] [&_[data-slot=sheet-header]]:text-center",
        "[&_[data-slot=sheet-title]]:text-[17px] [&_[data-slot=sheet-description]]:text-sm",
        "[&_[data-slot=sheet-description]]:text-ink-mute",
      )}
    >
      {/* the mascot goes above the title (the shared sheet puts its header first) */}
      <Mascot walking={view.walking} className="-order-1 mx-auto mb-3 block h-auto w-[58px] overflow-visible" />
      <div className="px-[18px] pb-4">
        {view.walking ? (
          <ProgressBar value={view.percent} label="Cuánto se bajó" className="mt-3.5 mb-0.5 h-1" />
        ) : null}
        {view.errorText ? (
          <p className="mt-2 text-center text-[11.5px] font-medium [overflow-wrap:anywhere] text-destructive-foreground">
            {view.errorText}
          </p>
        ) : null}
      </div>
      {view.files ? (
        <Button variant="ghost" className={cn(SHEET_OPTION, "font-semibold")} onClick={saveToPhotos}>
          Guardar en Fotos
        </Button>
      ) : null}
      {view.offerSafari ? (
        <Button variant="ghost" className={SHEET_OPTION} onClick={openInSafari}>
          Abrir en Safari
        </Button>
      ) : null}
      <Button
        variant="ghost"
        className={cn(SHEET_OPTION, "border-t-[6px] border-paper font-semibold")}
        onClick={() => close(false)}
      >
        {view.walking ? "Cancelar" : "Cerrar"}
      </Button>
    </Sheet>
  );
}
