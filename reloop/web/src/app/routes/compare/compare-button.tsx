/** Opens comparison without unmounting unsent comments or moving the original playhead. */
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { Columns2 } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Dialog } from "../../../ui/dialog.tsx";
import { useApi } from "../../api/api-context.tsx";
import { videosQuery } from "../../api/queries/library.ts";
import { versionToCompare } from "../../lib/video-versions.ts";
import type { Drafts } from "./use-decision.ts";

const CompareContent = lazy(() => import("./compare-content.tsx"));
const label = "Comparar ediciones";
const choose = "choose";
export type PlaybackStart = Pick<HTMLVideoElement, "currentTime" | "volume" | "muted" | "playbackRate">;

/**
 * Reflects the open comparison in the existing video URL. Lite shares the same review and history.
 * @param props - Current library video and the player that should pause while comparing.
 * @returns The video action and, when requested, its full-screen workspace.
 */
export function CompareButton({
  baseId,
  player,
  lite = false,
}: {
  baseId: string;
  player: () => HTMLVideoElement | null;
  lite?: boolean;
}) {
  const navigate = useNavigate();
  const selection = useLocation({ select: ({ search }) => (search as { compare?: unknown }).compare });
  const [initial, setInitial] = useState<PlaybackStart | null>(null);
  const [drafts, setDrafts] = useState<Drafts>({});
  const body = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const videos = useQuery(videosQuery(useApi()));
  const alternativeId = typeof selection === "string" ? selection : choose;
  useEffect(() => {
    if (selection == null && wasOpen.current) trigger.current?.focus({ preventScroll: true });
    wasOpen.current = selection != null;
  }, [selection]);

  function select(alternative?: string) {
    void navigate({
      to: lite ? "/lite/v/$id" : "/v/$id",
      params: { id: baseId },
      search: (previous: Record<string, unknown>) => ({ ...previous, compare: alternative }),
      resetScroll: false,
      replace: selection != null,
    });
  }
  /** Opens the previous version right away; without one (or while the library loads), the person chooses. */
  const compare = () => select(versionToCompare(videos.data ?? [], baseId) ?? choose);
  function pauseReview() {
    const current = player();
    if (current) {
      if (!current.paused) current.pause();
      const { currentTime, volume, muted, playbackRate } = current;
      setInitial({ currentTime, volume, muted, playbackRate });
    }
  }

  return (
    <>
      {lite ? (
        <IconButton
          ref={trigger}
          label={label}
          icon={<Columns2 />}
          size="icon-lg"
          className="flex-none"
          onClick={compare}
        />
      ) : (
        <Button ref={trigger} variant="outline" aria-label={label} className="flex-none" onClick={compare}>
          <Columns2 aria-hidden="true" />
          Comparar
        </Button>
      )}
      {selection != null ? (
        <Dialog
          open
          size="full"
          title={label}
          onOpenChange={(visible) => {
            if (!visible) select();
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            // This also runs when the browser's Forward button reopens the workspace.
            pauseReview();
            body.current?.focus();
          }}
          className="min-w-0 grid-cols-[minmax(0,1fr)] px-3 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <div ref={body} tabIndex={-1} className="min-h-0 overflow-y-auto overscroll-contain outline-none">
            <Suspense fallback={<p role="status">Abriendo el comparador…</p>}>
              <CompareContent
                baseId={baseId}
                alternativeId={alternativeId}
                lite={lite}
                drafts={drafts}
                setDrafts={setDrafts}
                initial={initial}
                select={select}
                choose={() => select(choose)}
              />
            </Suspense>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
