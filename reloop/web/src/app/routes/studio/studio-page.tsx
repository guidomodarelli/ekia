/**
 * The Studio (`/studio`): stories and carousels that your Claude builds (`tools/studio.py`) and you ask for, mark,
 * comment and approve here. The address keeps the old page's hash: `#/` is the home of the chosen tab and
 * `#/pieza/<id>` one piece (`studio.py` and `reloop.py` print those links). The tab (Historias | Carruseles) is
 * remembered; opening a piece marks its tab.
 */
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "../../../ui/tabs.tsx";
import { useRaisedNotices } from "../../../ui/toaster.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { PieceView } from "./piece-view.tsx";
import { StudioHome } from "./studio-home.tsx";
import { HOME_HASH, parseStudioHash, pieceHash, type StudioMode, type StudioPieceRow } from "./studio-model.ts";
import { readMode, writeMode } from "./studio-storage.ts";
import { KindDot } from "./studio-ui.tsx";

const TABS: readonly { mode: StudioMode; label: string }[] = [
  { mode: "historias", label: "Historias" },
  { mode: "carrusel", label: "Carruseles" },
];

const isStudioMode = (value: string): value is StudioMode => TABS.some((tab) => tab.mode === value);

/**
 * The top bar's name, as in Guiones: the body's letter, small and muted (Shrikhand is for the page's titles). It goes
 * back to the home of the chosen tab.
 *
 * @returns the name.
 */
function StudioHeader() {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <Link
        to="/studio"
        hash={HOME_HASH}
        title="Inicio del Estudio"
        className="text-xs font-medium text-muted-foreground no-underline hover:text-foreground"
      >
        Estudio
      </Link>
    </div>
  );
}

/**
 * The two tabs (Historias | Carruseles), the first thing on the Studio's home: in the top bar they went unnoticed
 * (Guido, 29/11/2026). A piece leaves them out: it already says its kind, and «‹ Estudio» goes back to its tab.
 *
 * @param props the chosen tab and what choosing one does.
 * @returns the tabs.
 */
function StudioTabs({ mode, onChoose }: { mode: StudioMode; onChoose: (mode: StudioMode) => void }) {
  return (
    <Tabs
      value={mode}
      onValueChange={(next) => {
        if (isStudioMode(next)) onChoose(next);
      }}
      className="mb-7 sm:mb-9"
    >
      <TabsList aria-label="Qué armás" className="gap-6 border-b border-border p-0 group-data-horizontal/tabs:h-11">
        {TABS.map((tab) => (
          <TabsTrigger
            key={tab.mode}
            value={tab.mode}
            className="h-full gap-2 px-0.5 text-base group-data-horizontal/tabs:after:-bottom-px max-[560px]:flex-1"
          >
            <KindDot kind={tab.mode} />
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/**
 * The Studio's page.
 *
 * @returns the page.
 */
export function StudioPage() {
  const hash = useLocation({ select: (location) => location.hash });
  const navigate = useNavigate();
  // Both views keep a bar at the bottom (the idea box, the piece's buttons): the notices go above it.
  useRaisedNotices(true);
  const view = parseStudioHash(hash);
  const pieceId = view.view === "piece" ? view.id : null;
  const [mode, setModeState] = useState<StudioMode>(readMode);

  const setMode = (next: StudioMode): void => {
    setModeState(next);
    writeMode(next);
  };
  const goTo = (nextHash: string): void => void navigate({ to: "/studio", hash: nextHash });
  // Each view (the home or a piece) opens from the top, like the old page: the router would keep the scroll of the
  // other view, since both are the same path.
  useEffect(() => {
    scrollTo(0, 0);
  }, [pieceId]);
  const openPiece = (piece: StudioPieceRow): void => {
    if (piece.tipo) setMode(piece.tipo);
    goTo(pieceHash(piece.id));
  };

  return (
    <SidebarLayout sidebar={{ active: "studio" }} header={<StudioHeader />}>
      {pieceId ? (
        <main className="mx-auto max-w-[980px] px-4 pt-6 pb-4 md:px-10 md:pt-8 md:pb-6" aria-live="polite">
          <PieceView key={pieceId} id={pieceId} onPieceMode={setMode} />
        </main>
      ) : (
        <main
          className="mx-auto flex min-h-[calc(100svh-61px)] max-w-[760px] flex-col px-4 pt-5 sm:px-6 sm:pt-8"
          aria-live="polite"
        >
          <StudioTabs mode={mode} onChoose={setMode} />
          <StudioHome key={mode} mode={mode} onOpenPiece={openPiece} />
        </main>
      )}
    </SidebarLayout>
  );
}
