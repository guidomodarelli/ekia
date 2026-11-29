/**
 * Lite's home: the two tabs at the bottom (Revisar and Guiones), the big title, and the list of each tab. In Revisar,
 * «Seleccionar» chooses several videos (like in Photos) to download them together; the tabs give way to the selection
 * bar meanwhile.
 */
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { Show, createMemo, createSignal, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { megabytes } from "./lite-format.ts";
import { ReviewIcon, ScriptIcon } from "./lite-icons.tsx";
import { liteKeys, videosQuery } from "./lite-queries.ts";
import { LiteUiContext } from "./lite-ui.tsx";
import { PullToRefresh } from "./pull-to-refresh.tsx";
import { ScriptPanel } from "./script-panel.tsx";
import { VideoPanel } from "./video-panel.tsx";
import styles from "./lite.module.css";

/** Which tab is open. */
export type HomeTab = "review" | "scripts";

/**
 * The home screen of one tab.
 *
 * @param props the tab.
 * @returns the screen.
 */
export function HomePage(props: { tab: HomeTab }): JSX.Element {
  const api = useApi();
  const queryClient = useQueryClient();
  const ui = useContext(LiteUiContext);
  const videos = useQuery(() => videosQuery(api));
  const [selecting, setSelecting] = createSignal(false);
  const [selected, setSelected] = createSignal<readonly string[]>([]);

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

  const selectedVideos = createMemo(() =>
    videos.isSuccess ? (videos.data ?? []).filter((video) => selected().includes(video.vid)) : [],
  );
  const selectedBytes = () => selectedVideos().reduce((sum, video) => sum + (video.size || 0), 0);

  // TanStack's <Link> takes `class` as a plain string (Solid's array form reaches it unjoined)
  const tabClass = (tab: HomeTab): string => `${styles.tab} ${props.tab === tab ? styles.tabOn : ""}`.trim();

  const refresh = (): Promise<unknown> =>
    queryClient.refetchQueries({ queryKey: props.tab === "review" ? liteKeys.videos : liteKeys.scripts });

  return (
    <section class={styles.home}>
      <PullToRefresh onRefresh={refresh} enabled={() => !document.querySelector(`.${styles.sheet}`)}>
        <header class={styles.homeHeader}>
          <img src="/icon.svg" alt="" />
          <h1 class="font-serif">{props.tab === "review" ? "Revisar" : "Guiones"}</h1>
          <Show when={props.tab === "review"}>
            <button
              type="button"
              class={[styles.selectToggle, selecting() && styles.selectToggleOn]}
              onClick={() => (selecting() ? stopSelecting() : startSelecting())}
            >
              {selecting() ? "Cancelar" : "Seleccionar"}
            </button>
          </Show>
        </header>
        <Show when={props.tab === "review"} fallback={<ScriptPanel />}>
          <VideoPanel
            selecting={selecting()}
            selected={selected()}
            onToggle={toggleSelected}
            onStartSelecting={startSelecting}
          />
        </Show>
      </PullToRefresh>
      <Show
        when={selecting()}
        fallback={
          <nav class={styles.tabs} aria-label="Secciones">
            <Link to="/lite" class={tabClass("review")}>
              <ReviewIcon />
              Revisar
            </Link>
            <Link to="/lite/guiones" class={tabClass("scripts")}>
              <ScriptIcon />
              Guiones
            </Link>
          </nav>
        }
      >
        <div class={styles.selectionBar}>
          <p class={styles.selectionCount}>
            <Show
              when={selectedVideos().length}
              fallback={
                <>
                  <b>Elegí videos</b>Tocá los que querés bajar
                </>
              }
            >
              <b>{selectedVideos().length === 1 ? "1 video" : `${selectedVideos().length} videos`}</b>
              {selectedBytes() ? megabytes(selectedBytes()) : ""}
            </Show>
          </p>
          <button
            type="button"
            class={[styles.button, styles.selectionDownload]}
            disabled={!selectedVideos().length}
            onClick={() => ui.download(selectedVideos(), stopSelecting)}
          >
            Descargar
          </button>
        </div>
      </Show>
    </section>
  );
}
