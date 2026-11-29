/**
 * The page of one video, like Frame.io: tools | video | panel, without page scroll on the computer. Under the video,
 * the people's legend (two or more), the timecode, the loop and the shortcuts; on the right «Para Claude» (owner) and
 * the tabs Comentarios · Transcripción · Ajustes. It handles the keyboard, the first-time tips and the toasts.
 */
import { For, Match, Show, Switch, createMemo, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { canAskAttentive } from "../../../comun/attentive-status.ts";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import { ClaudePanel } from "./claude/claude-panel.tsx";
import { CommentList } from "./comments/comment-list.tsx";
import { Composer } from "./comments/composer.tsx";
import { cycleVerdict, markIn, markOut } from "./comments/draft-actions.ts";
import { TOOLS_TIP_KEY, ToolRail, takeTool, undoDraft } from "./drawing/tool-rail.tsx";
import { VideoHeader } from "./header/video-header.tsx";
import { EditableTitle } from "./header/editable-title.tsx";
import { CoachProvider, useCoach } from "./help/coach.tsx";
import { ShortcutsDialog } from "./help/shortcuts-dialog.tsx";
import { Toasts } from "./help/toasts.tsx";
import { shortcutFor } from "./model/shortcuts.ts";
import { timecode } from "./model/time.ts";
import { INK_COLOR, colorForName, shareSettings } from "./model/video-meta.ts";
import { VideoPlayer } from "./player/video-player.tsx";
import { SettingsPane } from "./settings/settings-pane.tsx";
import { createFolderNavigation, type FolderNavigation } from "./state/folder-navigation.ts";
import { useReview, type PanelTab } from "./state/review-context.ts";
import { TranscriptPane } from "./transcript/transcript-pane.tsx";
import styles from "./video-page.module.css";
import { ariaFlag } from "./model/aria.ts";

/** The first-time tip of «Para Claude». */
const CLAUDE_TIP_KEY = "felia_tip_claude";
/** The tips start a little after the page shows, one after the other. */
const FIRST_TIP_DELAY_MS = 900;
const NEXT_TIP_DELAY_MS = 500;
/** The library adds `?nuevo=1` after an upload: the link is already copied. */
const NEW_VIDEO_PARAM = "nuevo";

/**
 * The legend of people under the video: tapping one hides or shows their comments. Only with two or more (with one,
 * it filters nothing useful and reads like a mysterious dot).
 *
 * @returns the legend, or nothing.
 */
function PeopleLegend(): JSX.Element {
  const review = useReview();
  const people = createMemo(() => {
    const names = [...new Set((review.meta().comments ?? []).map((comment) => comment.name))];
    const me = review.name().trim();
    if (review.draft.tin != null && me && !names.includes(me)) names.push(me);
    return names;
  });
  const colorOf = (name: string): string =>
    review.meta().colors?.[name.trim().toLowerCase()] ??
    (name === review.name().trim() ? colorForName(review.meta(), name, review.ownerName) : INK_COLOR);
  return (
    <Show when={people().length >= 2}>
      <div class={styles.legend} role="group" aria-label="Personas">
        <For each={people()}>
          {(person) => (
            <button
              type="button"
              class={{ [styles.legendOff ?? ""]: review.hiddenPeople().has(person) }}
              aria-pressed={ariaFlag(!review.hiddenPeople().has(person))}
              title={`Mostrar u ocultar los comentarios de ${person}`}
              onClick={() => review.togglePerson(person)}
            >
              <i style={{ background: colorOf(person) }} aria-hidden="true" />
              <span>{person}</span>
            </button>
          )}
        </For>
      </div>
    </Show>
  );
}

/**
 * The panel's tabs and their panes.
 *
 * @returns the tabs.
 */
function PanelTabs(): JSX.Element {
  const review = useReview();
  const counts = createMemo(() => (review.meta().comments ?? []).length);
  const transcriptVisible = createMemo(() => {
    const done = review.meta().tx?.status === "done";
    return review.isOwner || (shareSettings(review.meta()).tx && done);
  });
  const current = createMemo<PanelTab>(() => {
    const tab = review.tab();
    if (tab === "transcript" && !transcriptVisible()) return "comments";
    if (tab === "settings" && !review.isOwner) return "comments";
    return tab;
  });
  const tabs = createMemo(() => [
    { id: "comments" as const, shown: true },
    { id: "transcript" as const, shown: transcriptVisible() },
    { id: "settings" as const, shown: review.isOwner },
  ]);

  return (
    <>
      <div class={styles.tabs} role="tablist" aria-label="Panel del video">
        <For each={tabs().filter((tab) => tab.shown)}>
          {(tab) => (
            <button
              type="button"
              role="tab"
              id={`video-tab-${tab.id}`}
              aria-controls={`video-pane-${tab.id}`}
              aria-selected={ariaFlag(current() === tab.id)}
              aria-label={tab.id === "settings" ? "Ajustes" : undefined}
              title={tab.id === "settings" ? "Ajustes" : undefined}
              class={[
                styles.tab,
                { [styles.tabOn ?? ""]: current() === tab.id, [styles.tabIcon ?? ""]: tab.id === "settings" },
              ]}
              onClick={() => review.setTab(tab.id)}
            >
              <Switch>
                <Match when={tab.id === "comments"}>
                  Comentarios
                  <Show when={counts()}>
                    <span class={styles.tabCount}>{counts()}</span>
                  </Show>
                </Match>
                <Match when={tab.id === "transcript"}>
                  Transcripción
                  <Show when={review.isOwner && !review.settings().tx}>
                    <span class={styles.tabOff} title="Oculta para los demás">
                      oculta
                    </span>
                  </Show>
                </Match>
                <Match when={tab.id === "settings"}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
                  </svg>
                </Match>
              </Switch>
            </button>
          )}
        </For>
      </div>
      <div
        class={styles.pane}
        id="video-pane-comments"
        role="tabpanel"
        aria-labelledby="video-tab-comments"
        hidden={current() !== "comments"}
      >
        <div class={styles.commentsScroll}>
          <CommentList />
        </div>
        <Show when={review.canComment()} fallback={<p class={styles.closed}>Los comentarios están cerrados</p>}>
          <Composer />
        </Show>
      </div>
      <Show when={transcriptVisible()}>
        <div
          class={styles.pane}
          id="video-pane-transcript"
          role="tabpanel"
          aria-labelledby="video-tab-transcript"
          hidden={current() !== "transcript"}
        >
          <TranscriptPane active={current() === "transcript"} />
        </div>
      </Show>
      <Show when={review.isOwner && current() === "settings"}>
        <div class={styles.pane} id="video-pane-settings" role="tabpanel" aria-labelledby="video-tab-settings">
          <SettingsPane />
        </div>
      </Show>
    </>
  );
}

/**
 * The page's keyboard: the shortcuts of the help, outside the text fields and with no window open.
 *
 * @param navigation the navigation between the folder's videos.
 * @returns how to stop listening.
 */
function listenToKeyboard(
  review: ReturnType<typeof useReview>,
  coach: ReturnType<typeof useCoach>,
  navigation: FolderNavigation,
): () => void {
  const onKey = (event: KeyboardEvent): void => {
    if (review.shortcutsOpen()) {
      if (event.key === "Escape") {
        event.preventDefault();
        review.setShortcutsOpen(false);
      } else if (event.key === "Tab") event.preventDefault();
      return;
    }
    if (document.querySelector("[data-modal-open]") || coach.isOpen()) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable)) return;
    const shortcut = shortcutFor(event, review.canComment());
    if (!shortcut) return;
    switch (shortcut.action) {
      case "escape":
        if (review.tool()) review.chooseTool(null);
        else if (!event.defaultPrevented && review.fullscreen()?.exitWindowOnEscape()) event.preventDefault();
        return;
      case "navigate":
        event.preventDefault();
        navigation.go(shortcut.direction);
        return;
      case "undo":
        event.preventDefault();
        undoDraft(review);
        return;
      case "help":
        event.preventDefault();
        review.setShortcutsOpen(true);
        return;
      case "in":
        markIn(review);
        return;
      case "out":
        markOut(review);
        return;
      case "cycleVerdict":
        cycleVerdict(review);
        return;
      case "tool":
        event.preventDefault();
        takeTool(review, coach, shortcut.tool);
        return;
      case "playPause":
        event.preventDefault();
        review.uncover();
        review.playback.playPauseKey();
        return;
      case "mute":
        event.preventDefault();
        review.playback.toggleMute();
        return;
      case "fillWindow":
        event.preventDefault();
        void review.fullscreen()?.toggleWindow();
        return;
      case "shuttle":
        event.preventDefault();
        review.uncover();
        review.playback.shuttleStep(shortcut.direction);
        return;
      case "frame":
        event.preventDefault();
        review.uncover();
        review.playback.stepFrame(shortcut.direction, review.fps());
        return;
      case "togglePlay":
        event.preventDefault();
        review.playback.togglePlay();
        return;
    }
  };
  document.addEventListener("keydown", onKey);
  return () => document.removeEventListener("keydown", onKey);
}

function PageBody(): JSX.Element {
  const review = useReview();
  const coach = useCoach();
  const attentive = useAttentiveResponse();
  const navigation = createFolderNavigation(review);
  let rail: HTMLElement | undefined;
  let claudePanel: HTMLElement | undefined;

  const nextTip = (): void => void setTimeout(showTips, NEXT_TIP_DELAY_MS);
  const showTips = (): void => {
    if (
      review.canComment() &&
      rail &&
      coach.show({
        key: TOOLS_TIP_KEY,
        target: rail,
        title: "Pausá y dibujá encima",
        text: "Marcá en el video lo que querés cambiar.",
        onDone: nextTip,
      })
    )
      return;
    if (review.isOwner && claudePanel)
      coach.show({
        key: CLAUDE_TIP_KEY,
        target: claudePanel,
        title: "Esto es para Claude",
        text: canAskAttentive(attentive())
          ? "Elegí la skill y, cuando termines de comentar, tocá «Hacer de nuevo con Claude atento»: Claude lo corrige solo."
          : "Elegí la skill. Con Claude atento prendido, «Hacer de nuevo con Claude atento» se lo pasa solo; si no, copiá el feedback.",
      });
  };

  onSettled(() => {
    const stopKeyboard = listenToKeyboard(review, coach, navigation);
    const tipTimer = setTimeout(showTips, FIRST_TIP_DELAY_MS);
    const params = new URLSearchParams(location.search);
    if (params.get(NEW_VIDEO_PARAM)) {
      review.toast("¡Listo! El link ya está copiado");
      history.replaceState(history.state, "", location.pathname);
    }
    return () => {
      stopKeyboard();
      clearTimeout(tipTimer);
    };
  });

  return (
    <div class={styles.page}>
      <VideoHeader />
      <div class={styles.work}>
        <div class={styles.titleRow}>
          <EditableTitle />
        </div>
        <Show when={review.canComment()}>
          <div class={styles.railPlace}>
            <ToolRail onHelp={() => review.setShortcutsOpen(true)} ref={(element) => (rail = element)} />
          </div>
        </Show>
        <div class={styles.center}>
          <VideoPlayer />
          <div class={styles.underVideo}>
            <PeopleLegend />
            <p class={styles.timecode}>
              <span class={styles.timecodeNow}>{timecode(review.playback.currentTime(), review.fps())}</span>
              <Show when={review.playback.duration()}>
                <span class={styles.timecodeTotal}> / {timecode(review.playback.duration(), review.fps())}</span>
              </Show>
            </p>
          </div>
          <Show when={review.loop()}>
            {(loop) => (
              <div class={styles.loop} role="status">
                <span aria-hidden="true">↻</span>
                <span>
                  Repitiendo{" "}
                  <b>
                    {timecode(loop().from, review.fps())} → {timecode(loop().to, review.fps())}
                  </b>{" "}
                  en loop
                </span>
                <button
                  type="button"
                  class={styles.loopStop}
                  onClick={() => {
                    review.stopLoop();
                    review.playback.pause();
                  }}
                >
                  Detener
                </button>
              </div>
            )}
          </Show>
          <Show when={review.canComment()}>
            <p class={styles.shortcutsHint}>
              <span>Q entrada</span> · <span>E salida</span> · <span>W bien/mal</span> · <span>A S D</span> ·{" "}
              <span>? atajos</span>
            </p>
          </Show>
        </div>
        <aside class={[styles.side, { [styles.sideClosed ?? ""]: !review.canComment() }]}>
          <Show when={review.isOwner}>
            <ClaudePanel navigation={navigation} ref={(element) => (claudePanel = element)} />
          </Show>
          <PanelTabs />
        </aside>
      </div>
      <Show when={review.shortcutsOpen()}>
        <ShortcutsDialog hasNavigation={!!navigation.position()} onClose={() => review.setShortcutsOpen(false)} />
      </Show>
      <Toasts toasts={review.toasts()} />
    </div>
  );
}

/**
 * The page.
 *
 * @returns the video page.
 */
export function VideoPage(): JSX.Element {
  return (
    <CoachProvider>
      <PageBody />
    </CoachProvider>
  );
}
