/**
 * The page of one video, like Frame.io: tools | video | panel, without page scroll on the computer. Under the video,
 * the people's legend (two or more), the loop and the shortcuts; on the right «Para Claude» (owner) and the tabs
 * Comentarios · Transcripción · Pausas (owner, when the video was uploaded with its pauses) · Ajustes. It handles the keyboard and the first-time tips. No cards: the panel is a
 * column separated from the video by space and a thin line; the comments are rows.
 */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";
import { Settings } from "lucide-react";
import { cn } from "cn";
import { SIDE_PANEL_ATTRIBUTE } from "../../../attentive-dock/install.ts";
import { canAskAttentive } from "../../../comun/attentive-status.ts";
import { useAttentiveStore } from "../../components/claude-attentive-dock.tsx";
import { SidebarPanelLayout } from "../../components/sidebar-layout.tsx";
import { PauseReview, useWaitingPauses } from "../../components/pause-review.tsx";
import { Badge } from "../../../ui/badge.tsx";
import { Button } from "../../../ui/button.tsx";
import { Notice } from "../../../ui/notice.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../ui/tabs.tsx";
import { CompareButton } from "../compare/compare-button.tsx";
import { ClaudePanel } from "./claude/claude-panel.tsx";
import { CommentList } from "./comments/comment-list.tsx";
import { Composer } from "./comments/composer.tsx";
import { cycleVerdict, markIn, markOut } from "./comments/draft-actions.ts";
import { TOOLS_TIP_KEY, ToolRail, takeTool, undoDraft } from "./drawing/tool-rail.tsx";
import { EditableTitle } from "./header/editable-title.tsx";
import { VideoHeader } from "./header/video-header.tsx";
import { CoachProvider, useCoach, type Coach } from "./help/coach.tsx";
import { ShortcutsDialog } from "./help/shortcuts-dialog.tsx";
import { shortcutFor } from "./model/shortcuts.ts";
import { timecode } from "./model/time.ts";
import { NO_PERSON_COLOR, colorForName } from "./model/video-meta.ts";
import { VideoPlayer } from "./player/video-player.tsx";
import { SettingsPane } from "./settings/settings-pane.tsx";
import type { PanelTab, Review } from "./state/review.ts";
import { useReview, useReviewValue, useVideoMeta } from "./state/review-context.tsx";
import { useFolderNavigation, type FolderNavigation } from "./state/use-folder-navigation.ts";
import { TranscriptPane } from "./transcript/transcript-pane.tsx";

/** The first-time tip of «Para Claude». */
const CLAUDE_TIP_KEY = "tip_claude_seen";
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
function PeopleLegend() {
  const review = useReview();
  const { meta } = useVideoMeta();
  const name = useReviewValue((state) => state.name);
  const tin = useReviewValue((state) => state.draft.tin);
  const hiddenPeople = useReviewValue((state) => state.hiddenPeople);
  const people = [...new Set((meta.comments ?? []).map((comment) => comment.name))];
  const me = name.trim();
  if (tin != null && me && !people.includes(me)) people.push(me);
  if (people.length < 2) return null;
  const colorOf = (person: string): string =>
    meta.colors?.[person.trim().toLowerCase()] ??
    (person === me ? colorForName(meta, person, review.ownerName) : NO_PERSON_COLOR);
  return (
    <div role="group" aria-label="Personas" className="mb-1 flex flex-wrap justify-center gap-x-1 gap-y-0.5">
      {people.map((person) => (
        <Button
          key={person}
          variant="ghost"
          size="xs"
          aria-pressed={!hiddenPeople.has(person)}
          title={`Mostrar u ocultar los comentarios de ${person}`}
          className={cn("text-muted-foreground", hiddenPeople.has(person) && "opacity-50")}
          onClick={() => review.togglePerson(person)}
        >
          {/* the person's color is data (the one the video gave them) */}
          <i className="inline-block size-2 rounded-full" style={{ background: colorOf(person) }} aria-hidden="true" />
          <span>{person}</span>
        </Button>
      ))}
    </div>
  );
}

/**
 * The loop under the video: what repeats, and how to stop it.
 *
 * @returns the line, or nothing without a loop.
 */
function LoopLine() {
  const review = useReview();
  const { fps } = useVideoMeta();
  const loop = useReviewValue((state) => state.loop);
  if (!loop) return null;
  return (
    <Notice
      title={
        <>
          <span aria-hidden="true">↻ </span>
          Repitiendo{" "}
          <b className="tabular-nums">
            {timecode(loop.from, fps)} → {timecode(loop.to, fps)}
          </b>{" "}
          en loop
        </>
      }
      action={
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            review.stopLoop();
            review.playback.pause();
          }}
        >
          Detener
        </Button>
      }
      className="mt-2 mb-0 w-full"
    />
  );
}

/**
 * One of the panel's panes: the whole height left, and hidden (still mounted) while another tab shows.
 *
 * @param props the tab it belongs to, whether it is showing and its content.
 * @returns the pane.
 */
function PanelPane({ value, shown, children }: { value: PanelTab; shown: boolean; children: ReactNode }) {
  return (
    <TabsContent value={value} forceMount hidden={!shown} className="flex min-h-0 flex-1 flex-col outline-none">
      {children}
    </TabsContent>
  );
}

/**
 * The panel's tabs and their panes.
 *
 * @returns the tabs.
 */
function PanelTabs() {
  const review = useReview();
  const { meta, settings, canComment } = useVideoMeta();
  const tab = useReviewValue((state) => state.tab);
  const count = (meta.comments ?? []).length;
  const transcriptVisible = review.isOwner || (settings.tx && meta.tx?.status === "done");
  const waitingPauses = useWaitingPauses(review.vid, review.isOwner && !!meta.hasPauses);
  const pausesVisible = review.isOwner && waitingPauses != null;
  let current = tab;
  if (tab === "transcript" && !transcriptVisible) current = "comments";
  if (tab === "pauses" && !pausesVisible) current = "comments";
  if (tab === "settings" && !review.isOwner) current = "comments";
  const tabClass = "whitespace-nowrap";

  return (
    <Tabs
      value={current}
      onValueChange={(value) => review.setTab(value as PanelTab)}
      className="flex min-h-0 flex-1 flex-col"
    >
      <TabsList aria-label="Panel del video" className="mt-4 flex-none gap-1">
        <TabsTrigger value="comments" className={tabClass}>
          Comentarios
          {count ? (
            <Badge variant="secondary" radius="full">
              {count}
            </Badge>
          ) : null}
        </TabsTrigger>
        {transcriptVisible ? (
          <TabsTrigger value="transcript" className={tabClass}>
            Transcripción
            {review.isOwner && !settings.tx ? (
              <Badge variant="secondary" title="Oculta para los demás">
                oculta
              </Badge>
            ) : null}
          </TabsTrigger>
        ) : null}
        {pausesVisible ? (
          <TabsTrigger value="pauses" className={tabClass}>
            Pausas
            {waitingPauses ? (
              <Badge variant="warning-light" radius="full" title="Esperan tu decisión">
                {waitingPauses}
              </Badge>
            ) : null}
          </TabsTrigger>
        ) : null}
        {review.isOwner ? (
          <TabsTrigger value="settings" aria-label="Ajustes" title="Ajustes" className={cn(tabClass, "ml-auto")}>
            <Settings aria-hidden="true" />
          </TabsTrigger>
        ) : null}
      </TabsList>
      <PanelPane value="comments" shown={current === "comments"}>
        <div className="min-h-[120px] overflow-y-auto overscroll-contain max-lg:max-h-[60svh] lg:flex-1">
          <CommentList />
        </div>
        {canComment ? (
          <Composer />
        ) : (
          <p className="m-0 flex-none border-t py-5 text-center text-sm text-muted-foreground">
            Los comentarios están cerrados
          </p>
        )}
      </PanelPane>
      {transcriptVisible ? (
        <PanelPane value="transcript" shown={current === "transcript"}>
          <TranscriptPane active={current === "transcript"} />
        </PanelPane>
      ) : null}
      {pausesVisible ? (
        <PanelPane value="pauses" shown={current === "pauses"}>
          <div className="min-h-[120px] overflow-y-auto overscroll-contain max-lg:max-h-[60svh] lg:flex-1">
            <PauseReview
              vid={review.vid}
              onListen={(from, to) => {
                review.startLoop(from, to);
                review.playback.play();
              }}
            />
          </div>
        </PanelPane>
      ) : null}
      {review.isOwner && current === "settings" ? (
        <TabsContent value="settings" className="flex min-h-0 flex-1 flex-col outline-none">
          <SettingsPane />
        </TabsContent>
      ) : null}
    </Tabs>
  );
}

/**
 * Whether an element takes typing (the shortcuts would steal its letters).
 *
 * @param element the focused element, or the one the key went to.
 * @returns whether it is a text field, a select or editable text.
 */
function isTextField(element: EventTarget | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName) || element.isContentEditable;
}

/**
 * The page's keyboard: the shortcuts of the help, outside the text fields and with no window open.
 *
 * @param review the page's state.
 * @param coach the page's tips.
 * @param navigation the navigation between the folder's videos.
 * @returns how to stop listening.
 */
function listenToKeyboard(review: Review, coach: Coach, navigation: FolderNavigation): () => void {
  const onKey = (event: KeyboardEvent): void => {
    if (document.querySelector("[data-modal-open]") || coach.isOpen()) return;
    if (isTextField(document.activeElement) || isTextField(event.target)) return;
    const shortcut = shortcutFor(event, review.canComment());
    if (!shortcut) return;
    const { playback } = review;
    switch (shortcut.action) {
      case "escape":
        if (review.state().tool) review.chooseTool(null);
        else if (!event.defaultPrevented && review.state().fullscreen?.exitWindowOnEscape()) event.preventDefault();
        return;
      case "navigate":
        event.preventDefault();
        void navigation.go(shortcut.direction);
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
        playback.playPauseKey();
        return;
      case "mute":
        event.preventDefault();
        playback.toggleMute();
        return;
      case "fillWindow":
        event.preventDefault();
        void review.state().fullscreen?.toggleWindow();
        return;
      case "shuttle":
        event.preventDefault();
        review.uncover();
        playback.shuttleStep(shortcut.direction);
        return;
      case "frame":
        event.preventDefault();
        review.uncover();
        playback.stepFrame(shortcut.direction, review.fps());
        return;
      case "togglePlay":
        event.preventDefault();
        playback.togglePlay();
        return;
    }
  };
  document.addEventListener("keydown", onKey);
  return () => document.removeEventListener("keydown", onKey);
}

function PageBody() {
  const review = useReview();
  const coach = useCoach();
  const attentiveStore = useAttentiveStore();
  const { canComment } = useVideoMeta();
  const shortcutsOpen = useReviewValue((state) => state.shortcutsOpen);
  const navigation = useFolderNavigation(review);
  const location = useLocation();
  const navigate = useNavigate();
  const railRef = useRef<HTMLElement>(null);
  const claudePanelRef = useRef<HTMLElement>(null);
  const isNewVideo = !!(location.search as Record<string, unknown>)[NEW_VIDEO_PARAM];

  useEffect(() => listenToKeyboard(review, coach, navigation), [review, coach, navigation]);

  // the first-time tips: drawing first, then «Para Claude»
  useEffect(() => {
    let tipTimer = 0;
    const showTips = (): void => {
      const rail = railRef.current;
      if (
        review.canComment() &&
        rail &&
        coach.show({
          key: TOOLS_TIP_KEY,
          target: rail,
          title: "Pausá y dibujá encima",
          text: "Marcá en el video lo que querés cambiar.",
          onDone: () => {
            tipTimer = window.setTimeout(showTips, NEXT_TIP_DELAY_MS);
          },
        })
      )
        return;
      const claudePanel = claudePanelRef.current;
      if (review.isOwner && claudePanel)
        coach.show({
          key: CLAUDE_TIP_KEY,
          target: claudePanel,
          title: "Esto es para Claude",
          text: canAskAttentive(attentiveStore.get())
            ? "Elegí la skill y, cuando termines de comentar, tocá «Hacer de nuevo con Claude atento»: Claude lo corrige solo."
            : "Elegí la skill. Con Claude atento prendido, «Hacer de nuevo con Claude atento» se lo pasa solo; si no, copiá el feedback.",
        });
    };
    tipTimer = window.setTimeout(showTips, FIRST_TIP_DELAY_MS);
    return () => clearTimeout(tipTimer);
  }, [review, coach, attentiveStore]);

  // after an upload the library opens the video with ?nuevo=1: the link is already copied
  useEffect(() => {
    if (!isNewVideo) return;
    review.toast("¡Listo! El link ya está copiado");
    void navigate({ to: "/v/$id", params: { id: review.vid }, replace: true });
  }, [isNewVideo, review, navigate]);

  return (
    <div className="flex min-h-svh flex-col lg:h-svh lg:min-h-0">
      <VideoHeader />
      <div className="flex flex-col px-4 pt-4 lg:mx-auto lg:box-border lg:grid lg:min-h-0 lg:w-full lg:max-w-[1900px] lg:flex-1 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_minmax(0,1fr)] lg:gap-x-[22px] lg:gap-y-3.5 lg:py-3.5 lg:pr-[22px] lg:pl-[18px]">
        <div className="mb-2.5 flex min-w-0 items-center justify-between gap-3 lg:col-1 lg:row-1 lg:mb-0">
          <EditableTitle />
          {review.isOwner ? <CompareButton baseId={review.vid} player={review.playback.element} /> : null}
        </div>
        {/* the stage: the video and the drawing rail, beside it while the stage is 28rem wide (both fit without
            shrinking a vertical video), in a row under it on a narrow phone. The rail reads the same container. */}
        <div className="@container/stage lg:col-1 lg:row-2 lg:min-h-0">
          <div className="flex flex-col @md/stage:grid @md/stage:grid-cols-[44px_minmax(0,1fr)] @md/stage:gap-x-4 lg:h-full lg:grid-rows-[minmax(0,1fr)] lg:gap-x-[22px]">
            <div className="flex min-w-0 flex-col items-center @md/stage:col-2 @md/stage:row-1 lg:min-h-0">
              <VideoPlayer />
              <div className="mt-2.5 w-full max-w-full">
                <PeopleLegend />
              </div>
              <LoopLine />
              {canComment ? (
                <p className="mx-0 mt-1.5 mb-0 hidden self-stretch px-2 text-center text-xs text-balance text-muted-foreground md:block">
                  <span className="whitespace-nowrap">Q entrada</span> ·{" "}
                  <span className="whitespace-nowrap">E salida</span> ·{" "}
                  <span className="whitespace-nowrap">W bien/mal</span> ·{" "}
                  <span className="whitespace-nowrap">A S D</span> · <span className="whitespace-nowrap">? atajos</span>
                </p>
              ) : null}
            </div>
            {canComment ? (
              <div className="mt-3 @md/stage:col-1 @md/stage:row-1 @md/stage:mt-0">
                <ToolRail onHelp={() => review.setShortcutsOpen(true)} ref={railRef} />
              </div>
            ) : null}
          </div>
        </div>
        {/* Claude atento goes beside this column on the computer, not over its «Comentar» */}
        <aside
          className="mt-6 flex min-w-0 flex-col border-t pt-5 lg:col-2 lg:row-[1/3] lg:mt-0 lg:min-h-0 lg:border-t-0 lg:border-l lg:pt-0.5 lg:pl-[22px]"
          {...{ [SIDE_PANEL_ATTRIBUTE]: "" }}
        >
          {review.isOwner ? <ClaudePanel navigation={navigation} ref={claudePanelRef} /> : null}
          <PanelTabs />
        </aside>
      </div>
      <ShortcutsDialog
        open={shortcutsOpen}
        hasNavigation={!!navigation.position}
        onClose={() => review.setShortcutsOpen(false)}
      />
    </div>
  );
}

/**
 * The page. The owner has Reloop's sidebar as a panel (its ☰ is in the header), with the video's folder marked.
 *
 * @returns the video page.
 */
export function VideoPage() {
  const review = useReview();
  const { meta } = useVideoMeta();
  const page = (
    <CoachProvider>
      <PageBody />
    </CoachProvider>
  );
  if (!review.isOwner) return page;
  return (
    <SidebarPanelLayout sidebar={{ active: "library", currentFolderId: meta.folder ?? null }}>
      {page}
    </SidebarPanelLayout>
  );
}
