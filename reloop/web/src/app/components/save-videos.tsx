import { useState, useEffect } from "react";
import { Download, Images, RefreshCw, X } from "lucide-react";
import { Button } from "../../ui/button.tsx";
import { Sheet } from "../../ui/dialog.tsx";
import { ProgressBar } from "../../ui/feedback.tsx";
import { useApi } from "../api/api-context.tsx";
import { fileSizeText } from "../lib/file-size.ts";
import {
  canShareVideos,
  downloadVideos,
  MAX_DOWNLOAD_BYTES,
  videoDownloadUrl,
  type DownloadItem,
  type DownloadProgress,
} from "../lib/video-download.ts";

type Step =
  | ({ state: "loading" } & DownloadProgress)
  | { state: "error"; message: string }
  | { state: "ready"; files: File[]; problem?: string };
const initial: Step = { state: "loading", percent: 0, detail: "Preparando los originales…" };

/** La hoja nativa debe abrirse durante un gesto. Los originales llegan antes de habilitar ese segundo toque. */
function SaveVideos({ items, close }: { items: readonly DownloadItem[]; close: (completed: boolean) => void }) {
  const { baseUrl } = useApi();
  const [step, setStep] = useState<Step>(initial);
  const [attempt, setAttempt] = useState(0);
  const [sharing, setSharing] = useState(false);
  const single = items.length === 1;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void downloadVideos(baseUrl, items, signal, (progress) => {
      if (!signal.aborted) setStep({ state: "loading", ...progress });
    })
      .then((result) => {
        if (signal.aborted) return;
        if (Array.isArray(result)) setStep({ state: "ready", files: result });
        else
          setStep({
            state: "error",
            message:
              result === "tooBig"
                ? `El límite es de ${fileSizeText(MAX_DOWNLOAD_BYTES)} por vez. ${single ? "Descargá el archivo directamente." : "Elegí menos videos."}`
                : "El dispositivo no admite compartir esta selección. Probá con una descarga individual.",
          });
      })
      .catch((error: unknown) => {
        if (signal.aborted) return;
        console.error("SaveVideos:downloadVideos falló al preparar la selección", { count: items.length }, error);
        setStep({ state: "error", message: "Revisá la conexión y probá de nuevo." });
      });
    return () => controller.abort();
  }, [items, baseUrl, attempt]);

  async function share() {
    if (step.state !== "ready" || sharing) return;
    setSharing(true);
    try {
      await navigator.share({ files: step.files });
      close(true);
    } catch (error) {
      setSharing(false);
      if (error instanceof Error && error.name === "AbortError") return;
      console.error("SaveVideos:share el sistema no abrió la selección", { count: items.length }, error);
      setStep({ ...step, problem: "No se pudo abrir la hoja para compartir. Volvé a intentarlo." });
    }
  }
  const count = single ? "el video" : `${items.length} videos`;
  const title =
    step.state === "loading"
      ? `Descargando ${count}`
      : step.state === "error"
        ? `No se pudo preparar ${count}`
        : single
          ? "Listo para guardar"
          : `Listos los ${items.length} videos`;
  const detail =
    step.state === "error"
      ? step.message
      : step.state === "loading"
        ? step.detail
        : (step.problem ??
          `Elegí «Guardar ${single ? "video" : items.length + " videos"}» en las opciones del dispositivo.`);
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !sharing) close(false);
      }}
      side="bottom"
      title={title}
      description={detail}
      hideCloseButton
      className="[&_[data-slot=sheet-header]]:pr-0 [&_[data-slot=sheet-header]]:text-center"
    >
      {step.state === "loading" ? <ProgressBar value={step.percent} label="Cuánto se descargó" /> : null}
      <div className="mx-auto flex w-full max-w-md flex-col gap-2">
        {step.state === "ready" ? (
          <Button size="lg" disabled={sharing} onClick={() => void share()}>
            <Images aria-hidden="true" />
            Guardar en Fotos
          </Button>
        ) : null}
        {step.state === "error" ? (
          <Button
            size="lg"
            onClick={() => {
              setStep(initial);
              setAttempt((current) => current + 1);
            }}
          >
            <RefreshCw aria-hidden="true" />
            Probar de nuevo
          </Button>
        ) : null}
        {single && (step.state === "error" || (step.state === "ready" && step.problem)) ? (
          <Button size="lg" variant="outline" asChild>
            <a href={videoDownloadUrl(items[0]!.vid)} target="_blank" rel="noopener noreferrer">
              <Download aria-hidden="true" />
              Descargar el archivo
            </a>
          </Button>
        ) : null}
        <Button variant="outline" disabled={sharing} size="lg" onClick={() => close(false)}>
          <X aria-hidden="true" />
          {step.state === "loading" ? "Cancelar" : "Cerrar"}
        </Button>
      </div>
    </Sheet>
  );
}

/** Congela la selección al abrir, incluso si la biblioteca se refresca mientras se descarga. */
export function useSaveVideos(onSaved?: () => void) {
  const [items, setItems] = useState<readonly DownloadItem[]>([]);
  const [canShare] = useState(canShareVideos);
  return {
    canShare,
    open: setItems,
    sheet: items.length ? (
      <SaveVideos
        items={items}
        close={(saved) => {
          setItems([]);
          if (saved) onSaved?.();
        }}
      />
    ) : null,
  };
}
