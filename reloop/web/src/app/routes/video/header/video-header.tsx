/**
 * The video page's header: the ☰ that opens Reloop's sidebar as a panel (owner, with the video's folder marked), the logo,
 * «Descargar», «Copiar link», «Resultados» (owner) and the ⋯ menu (owner: show the file in its folder on the computer, delete the video).
 */
import { ThemeToggle } from "../../../components/theme-toggle.tsx";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  ChartNoAxesCombined,
  Download,
  EyeOff,
  Ellipsis,
  FolderOpen,
  Layers3,
  Link as LinkIcon,
  Trash2,
} from "lucide-react";
import { LIBRARY_KEYS, type LibraryVideo } from "../../../api/queries/library.ts";
import type { RevealStatus } from "../../../api/queries/video.ts";
import { VIDEO_ATTENTIVE_TEXTS } from "../../../../comun/attentive-status.ts";
import { useAttentiveResponse } from "../../../components/claude-attentive-dock.tsx";
import { SidebarToggle } from "../../../components/sidebar-layout.tsx";
import { reasonForPerson } from "../../../components/api-error-notice.tsx";
import { copyText, videoLink } from "../../../lib/share.ts";
import { Button, IconButton } from "../../../../ui/button.tsx";
import { useConfirm } from "../../../../ui/confirm-dialog.tsx";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../../../ui/popover.tsx";
import { Tooltip } from "../../../../ui/tooltip.tsx";
import { BlindForecast } from "../../../components/outcomes/forecast-section.tsx";
import { OutcomeDialog } from "../../../components/outcomes/outcome-dialog.tsx";
import { hasLocalWorkspace } from "../../../lib/device.ts";
import { RelatedPieces } from "../../production/related-pieces.tsx";
import { useReview, useVideoMeta } from "../state/review-context.tsx";
import { useSaveVideos } from "../../../components/save-videos.tsx";
import { videoDownloadUrl } from "../../../lib/video-download.ts";

/** How long «Mostrar en Finder» waits for Claude atento to open the folder, asking once a second. */
const REVEAL_POLL_SECONDS = 25;
/** «Mostrar en Finder» tells the background program to ask more often at most once a minute. */
const REVEAL_FAST_EVERY_MS = 60_000;
/** How long the folder's notice stays, by default and for a failure or the end. */
const REVEAL_NOTICE_MS = 60_000;
const REVEAL_RESULT_MS = 6000;
const REVEAL_OPENED_MS = 4000;

const isWindows = (): boolean => /Win/.test(navigator.platform || navigator.userAgent);

/**
 * The header.
 *
 * @returns the header.
 */
export function VideoHeader() {
  const review = useReview();
  const [blind, setBlind] = useState(false);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [relatedOpen, setRelatedOpen] = useState(false);
  const { settings, meta } = useVideoMeta();
  const downloads = useSaveVideos();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const attentive = useAttentiveResponse();
  const [revealNotice, setRevealNotice] = useState<string | null>(null);
  const revealTimerRef = useRef(0);
  const lastFastRevealRef = useRef(0);
  const finderLabel = isWindows() ? "Mostrar en el Explorador" : "Mostrar en Finder";

  const notice = (text: string, durationMs = REVEAL_NOTICE_MS): void => {
    setRevealNotice(text);
    clearTimeout(revealTimerRef.current);
    revealTimerRef.current = window.setTimeout(() => setRevealNotice(null), durationMs);
  };

  /** When the page opens and when the ⋯ menu opens: the background program polls every 2 s for 2 min. */
  const revealSoon = (): void => {
    if (!review.isOwner || Date.now() - lastFastRevealRef.current < REVEAL_FAST_EVERY_MS) return;
    lastFastRevealRef.current = Date.now();
    review.calls
      .revealFast()
      .catch((revealError: unknown) => console.warn("video-page:revealSoon POST /api/watch/reveal falló", revealError));
  };

  const showInFolder = async (): Promise<void> => {
    if (attentive && !attentive.enabled) return notice(VIDEO_ATTENTIVE_TEXTS.carpetaPrendelo, REVEAL_RESULT_MS);
    notice("Buscándolo en tu compu…");
    let request;
    try {
      request = await review.calls.reveal();
    } catch (revealError) {
      console.error(`video-page:showInFolder POST /api/watch/reveal falló para el video ${review.vid}`, revealError);
      return notice(`No se pudo pedir la carpeta. ${reasonForPerson(revealError)}`, REVEAL_RESULT_MS);
    }
    const requestId = request.id;
    if (!requestId) return notice(VIDEO_ATTENTIVE_TEXTS.carpetaPrendelo, REVEAL_RESULT_MS);
    if (!request.listening && !request.working)
      return notice(VIDEO_ATTENTIVE_TEXTS.carpetaNoResponde, REVEAL_RESULT_MS);
    for (let attempt = 0; attempt < REVEAL_POLL_SECONDS; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const status = await review.calls.revealStatus(requestId).catch((statusError: unknown) => {
        console.warn(`video-page:showInFolder GET /api/watch/reveal?id=${requestId} falló`, statusError);
        return {} as RevealStatus;
      });
      if (status.state === "opened")
        return notice(
          isWindows() ? "Listo: está abierto en el Explorador." : "Listo: está abierto en Finder.",
          REVEAL_OPENED_MS,
        );
      if (status.state === "not_found")
        return notice("Este video no está en esta compu (se subió desde otra o lo moviste).", REVEAL_RESULT_MS);
      if (status.state === "expired") break;
    }
    notice("Faro no respondió a tiempo. Probá de nuevo en unos segundos.", REVEAL_RESULT_MS);
  };

  const deleteVideo = async (): Promise<void> => {
    const confirmed = await confirm({
      title: "¿Borrar este video?",
      description:
        "Va a la papelera con sus comentarios: lo podés recuperar durante 30 días desde «Papelera», en la biblioteca.",
      confirmLabel: "Borrar video",
    });
    if (!confirmed) return;
    try {
      await review.calls.deleteVideo();
      // back to the library with the router; the deleted video leaves its list before it asks Reloop again
      queryClient.setQueryData<LibraryVideo[]>(LIBRARY_KEYS.videos, (rows) =>
        rows?.filter((row) => row.vid !== review.vid),
      );
      await navigate({ to: "/biblioteca" });
    } catch (deleteError) {
      console.error(`video-page:deleteVideo DELETE /api/videos/${review.vid} falló`, deleteError);
      review.toast(`No se pudo borrar el video. ${reasonForPerson(deleteError)}`, REVEAL_RESULT_MS);
    }
  };

  const copyLink = (): void => {
    void copyText(videoLink(review.vid)).then((copied) =>
      review.toast(copied ? "Link copiado" : "No se pudo copiar el link"),
    );
  };

  // once, when the page opens
  useEffect(() => {
    revealSoon();
    return () => clearTimeout(revealTimerRef.current);
  }, [review]);

  const downloadHidden = !review.isOwner && !settings.dl;

  return (
    <header className="sticky top-0 z-(--layer-bar) border-b bg-background/90 pt-[env(safe-area-inset-top,0px)] backdrop-blur-sm">
      <div className="flex items-center gap-1 py-3 pr-2 pl-3 min-[381px]:gap-2 min-[381px]:px-4 sm:px-8">
        {review.isOwner ? <SidebarToggle /> : null}
        <Tooltip label="Biblioteca">
          <Link to="/biblioteca" className="mr-auto flex items-center" aria-label="Biblioteca">
            <img src="/logo.svg" alt="reloop" className="h-5 w-auto min-[381px]:h-6" />
          </Link>
        </Tooltip>
        {downloadHidden ? null : (
          <Tooltip label={review.isOwner && !settings.dl ? "Descargar (oculto para los demás)" : "Descargar el video"}>
            <Button variant="outline" asChild>
              <a href={videoDownloadUrl(review.vid)} className="no-underline">
                <Download aria-hidden="true" />
                <span className="hidden sm:inline">Descargar</span>
                <span className="sr-only sm:hidden">Descargar el video</span>
              </a>
            </Button>
          </Tooltip>
        )}
        <Tooltip label="Copiar link">
          <Button variant="outline" onClick={copyLink}>
            <LinkIcon aria-hidden="true" />
            <span className="max-sm:sr-only">Copiar link</span>
          </Button>
        </Tooltip>
        {review.isOwner ? (
          <Tooltip label="Los números que te muestra la red">
            <Button
              variant="outline"
              onClick={() => {
                review.playback.pause();
                setResultsOpen(true);
              }}
            >
              <ChartNoAxesCombined aria-hidden="true" />
              <span className="max-sm:sr-only">Resultados</span>
            </Button>
          </Tooltip>
        ) : null}
        {review.isOwner ? (
          <Menu onOpenChange={(open) => (open ? revealSoon() : undefined)}>
            <MenuTrigger asChild>
              <IconButton variant="outline" label="Más opciones" icon={<Ellipsis />} />
            </MenuTrigger>
            <MenuContent align="end" className="min-w-60">
              <MenuItem
                onSelect={() => {
                  review.playback.pause();
                  setBlind(true);
                }}
              >
                <EyeOff aria-hidden />
                Evaluar a ciegas
              </MenuItem>
              {downloads.canShare ? (
                <MenuItem
                  onSelect={() => {
                    review.playback.pause();
                    downloads.open([{ vid: review.vid, title: meta.title }]);
                  }}
                >
                  <Download aria-hidden />
                  Guardar en Fotos
                </MenuItem>
              ) : null}
              {hasLocalWorkspace() ? (
                <MenuItem
                  onSelect={() => {
                    review.playback.pause();
                    setRelatedOpen(true);
                  }}
                >
                  <Layers3 aria-hidden="true" />
                  Lo relacionado
                </MenuItem>
              ) : null}
              <MenuItem onSelect={() => void showInFolder()}>
                <FolderOpen aria-hidden="true" />
                {finderLabel}
              </MenuItem>
              <MenuItem variant="destructive" onSelect={() => void deleteVideo()}>
                <Trash2 aria-hidden="true" />
                Borrar video
              </MenuItem>
            </MenuContent>
          </Menu>
        ) : null}
        <ThemeToggle />
      </div>
      {/* one notice that changes in place while the folder is looked for (a toast per step would pile up): it floats,
          so it has the surface of ReUI's toasts */}
      {revealNotice ? (
        <div
          role="status"
          className="fixed bottom-[calc(80px+env(safe-area-inset-bottom,0px))] left-1/2 z-(--layer-notice) max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-lg border bg-popover px-4 py-2.5 text-center text-sm leading-snug text-popover-foreground shadow-lg"
        >
          {revealNotice}
        </div>
      ) : null}
      {downloads.sheet}
      {relatedOpen && review.isOwner ? (
        <RelatedPieces resource={"video:" + review.vid} close={() => setRelatedOpen(false)} />
      ) : null}
      {blind && review.isOwner ? (
        <BlindForecast
          key={review.vid}
          vid={review.vid}
          close={() => setBlind(false)}
          reveal={() => {
            setBlind(false);
            setResultsOpen(true);
          }}
        />
      ) : null}
      {resultsOpen && review.isOwner ? (
        <OutcomeDialog key={review.vid} vid={review.vid} close={() => setResultsOpen(false)} />
      ) : null}
    </header>
  );
}
