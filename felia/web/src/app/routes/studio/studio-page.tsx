/**
 * The Studio (`/studio`): stories and carousels that your Claude builds (`tools/studio.py`) and you ask for, mark,
 * comment and approve here. The address keeps the old page's hash: `#/` is the home of the chosen tab and
 * `#/pieza/<id>` one piece (`studio.py` and `felia.py` print those links). The tab (Historias | Carruseles) is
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
 * The header's controls: the Studio's name (back to its home) and the two tabs. On a phone the tabs go under the name,
 * the full width.
 *
 * @param props the chosen tab and what choosing one does.
 * @returns the controls.
 */
function StudioHeader({ mode, onChoose }: { mode: StudioMode; onChoose: (mode: StudioMode) => void }) {
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3.5 gap-y-2.5">
      <Link
        to="/studio"
        hash={HOME_HASH}
        title="Inicio del Estudio"
        className="font-serif text-[26px] leading-none tracking-[-0.01em] whitespace-nowrap text-foreground no-underline sm:text-[31px]"
      >
        Estudio
      </Link>
      <Tabs
        value={mode}
        onValueChange={(next) => {
          if (isStudioMode(next)) onChoose(next);
        }}
        className="max-[560px]:order-5 max-[560px]:w-full"
      >
        <TabsList aria-label="Qué hacés" className="w-auto gap-5 border-b-0 max-[560px]:w-full">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.mode} value={tab.mode} className="h-10 gap-2 max-[560px]:flex-1">
              <KindDot kind={tab.mode} />
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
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
  const chooseTab = (next: StudioMode): void => {
    setMode(next);
    if (pieceId) goTo(HOME_HASH);
  };
  const openPiece = (piece: StudioPieceRow): void => {
    if (piece.tipo) setMode(piece.tipo);
    goTo(pieceHash(piece.id));
  };

  return (
    <SidebarLayout sidebar={{ active: "studio" }} header={<StudioHeader mode={mode} onChoose={chooseTab} />}>
      <main className="max-w-[980px] px-4 pt-6 pb-4 md:px-10 md:pt-8 md:pb-6" aria-live="polite">
        {pieceId ? (
          <PieceView key={pieceId} id={pieceId} onPieceMode={setMode} />
        ) : (
          <StudioHome key={mode} mode={mode} onOpenPiece={openPiece} />
        )}
      </main>
    </SidebarLayout>
  );
}
