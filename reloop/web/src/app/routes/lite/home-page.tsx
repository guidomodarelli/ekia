/**
 * Lite's home: the shared menu and the bottom shortcuts, the big title, and the list of each tab. In Revisar,
 * «Seleccionar» chooses several videos (like in Photos) to download them together; the tabs give way to the selection
 * bar meanwhile.
 */
import { ThemeToggle } from "../../components/theme-toggle.tsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FileText, SquarePlay, Plus, ListChecks, X } from "lucide-react";
import { useState } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import { useApi } from "../../api/api-context.tsx";
import { SidebarPanelLayout, SidebarToggle } from "../../components/sidebar-layout.tsx";
import { UploadVideoButton } from "../../components/upload-video-button.tsx";
import { storiesKeys } from "../../api/queries/stories.ts";
import { BOTTOM_SAFE_AREA } from "./lite-classes.ts";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { fileSizeText } from "../../lib/file-size.ts";
import { liteKeys, videosQuery } from "./lite-queries.ts";
import { isLayerOpen, useLiteUi } from "./lite-ui.tsx";
import { PullToRefresh } from "./pull-to-refresh.tsx";
import { ScriptPanel } from "./script-panel.tsx";
import { StoriesPanel } from "./stories-panel.tsx";
import { VideoPanel } from "./video-panel.tsx";

/** Which tab is open. */
export type HomeTab = "review" | "scripts" | "stories";

/** The big title of each tab. */
const TAB_TITLES: Record<HomeTab, string> = { review: "Revisar", scripts: "Guiones", stories: "Historias" };

/** The bars fixed at the bottom (the tabs, or the selection), translucent like the iPhone's. */
const BOTTOM_BAR =
  "fixed inset-x-0 bottom-0 z-(--layer-bar) flex border-t border-border bg-background/90 [-webkit-backdrop-filter:saturate(1.6)_blur(16px)] backdrop-blur-[16px] backdrop-saturate-[1.6]";
/** A tab of the bottom bar; the open one is violet (the router marks it with `aria-current="page"`). */
const TAB =
  "flex h-[50px] flex-1 flex-col items-center justify-center gap-[3px] text-[11.5px] font-semibold text-muted-foreground no-underline aria-[current=page]:text-primary [&_svg]:size-[25px]";

/**
 * The home screen of one tab.
 *
 * @param props the tab.
 * @returns the screen.
 */
export function HomePage({ tab }: { tab: HomeTab }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const ui = useLiteUi();
  const videos = useQuery(videosQuery(api));
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<readonly string[]>([]);

  const startSelecting = (firstVid?: string): void => {
    setSelected(firstVid ? [firstVid] : []);
    setSelecting(true);
  };
  const stopSelecting = (): void => {
    setSelecting(false);
    setSelected([]);
  };
  const toggleSelected = (vid: string): void => {
    setSelected((current) => (current.includes(vid) ? current.filter((one) => one !== vid) : [...current, vid]));
  };

  const selectedVideos = videos.isSuccess ? videos.data.filter((video) => selected.includes(video.vid)) : [];
  const selectedBytes = selectedVideos.reduce((sum, video) => sum + (video.size || 0), 0);

  const refreshedKey = { review: liteKeys.videos, scripts: liteKeys.scripts, stories: storiesKeys.list }[tab];
  const refresh = (): Promise<unknown> => queryClient.refetchQueries({ queryKey: refreshedKey });

  const local = hasLocalWorkspace();
  const content = (
    <section
      className="min-h-svh pt-[calc(8px+env(safe-area-inset-top,0px))]"
      style={{ paddingBottom: `calc(78px + ${BOTTOM_SAFE_AREA})` }}
    >
      <PullToRefresh onRefresh={refresh} enabled={() => !isLayerOpen()}>
        <header className="flex items-center gap-1.5 px-4 pt-2.5 pb-3 min-[370px]:gap-2.5">
          {local ? <SidebarToggle /> : <img src="/icon.svg" alt="" className="size-8 rounded-[9px]" />}
          <h1 className="min-w-0 flex-1 display-title text-[clamp(1.625rem,calc(20vw-2.375rem),2.5rem)] leading-none [overflow-wrap:anywhere]">
            {TAB_TITLES[tab]}
          </h1>
          {tab === "review" && local ? (
            // hidden, not gone, while choosing several: a video may be going up
            <UploadVideoButton lite className={cn("flex-none", selecting && "hidden")} />
          ) : null}
          {tab === "review" ? (
            <Tooltip label={selecting ? "Cancelar" : "Seleccionar"} side="bottom">
              <Button
                variant="secondary"
                className="flex-none max-[425px]:size-8 max-[425px]:p-0"
                onClick={() => (selecting ? stopSelecting() : startSelecting())}
              >
                {selecting ? (
                  <X className="min-[425px]:hidden" aria-hidden="true" />
                ) : (
                  <ListChecks className="min-[425px]:hidden" aria-hidden="true" />
                )}
                <span className="max-[425px]:sr-only">{selecting ? "Cancelar" : "Seleccionar"}</span>
              </Button>
            </Tooltip>
          ) : null}
          <ThemeToggle />
        </header>
        {tab === "review" ? (
          <VideoPanel
            selecting={selecting}
            selected={selected}
            onToggle={toggleSelected}
            onStartSelecting={startSelecting}
          />
        ) : tab === "scripts" ? (
          <ScriptPanel />
        ) : (
          <StoriesPanel />
        )}
      </PullToRefresh>
      {selecting ? (
        <div className={cn(BOTTOM_BAR, "items-center gap-3 px-4 pt-2.5")} style={{ paddingBottom: BOTTOM_SAFE_AREA }}>
          <p className="min-w-0 flex-1 text-[13px] leading-[1.3] text-muted-foreground">
            {selectedVideos.length ? (
              <>
                <b className="block text-base font-semibold text-foreground">
                  {selectedVideos.length === 1 ? "1 video" : `${selectedVideos.length} videos`}
                </b>
                {selectedBytes ? fileSizeText(selectedBytes) : ""}
              </>
            ) : (
              <b className="text-base font-semibold text-foreground">Elegí videos</b>
            )}
          </p>
          <Button
            variant="default"
            size="lg"
            className="flex-none"
            disabled={!selectedVideos.length}
            onClick={() => ui.download(selectedVideos, stopSelecting)}
          >
            Descargar
          </Button>
        </div>
      ) : (
        <LiteNavigation />
      )}
    </section>
  );
  if (!local) return content;
  return (
    <SidebarPanelLayout sidebar={{ active: tab === "scripts" ? "preproduction" : tab, lite: true }}>
      {content}
    </SidebarPanelLayout>
  );
}

/** Local creation is only available on the connected workspace. */
export function LiteNavigation() {
  return (
    <nav className={cn(BOTTOM_BAR, "pt-1.5")} style={{ paddingBottom: BOTTOM_SAFE_AREA }} aria-label="Secciones">
      <Link to="/lite" className={TAB} activeOptions={{ exact: true }}>
        <SquarePlay strokeWidth={1.8} aria-hidden="true" />
        Revisar
      </Link>
      <Link to="/lite/guiones" className={TAB}>
        <FileText strokeWidth={1.8} aria-hidden="true" />
        Guiones
      </Link>
      {hasLocalWorkspace() ? (
        <Link to="/lite/crear" className={TAB}>
          <Plus aria-hidden="true" />
          Crear
        </Link>
      ) : null}
    </nav>
  );
}
