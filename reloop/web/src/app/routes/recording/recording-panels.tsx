/** Secondary tools stay one tap away and never precede the spoken line on entry. */
import { useState } from "react";
import { ArrowRight, Check, Images, ListOrdered, NotepadText, RotateCcw, ScanText, Video } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { Sheet } from "../../../ui/dialog.tsx";
import { plainTextOf } from "../preproduction/script-text.ts";
import { RecordingQueue } from "./recording-queue.tsx";
import { RecordingTakes } from "./recording-takes.tsx";
import { RecordingSupports, ViewerReview, reviewCount } from "./recording-preparation.tsx";
import type { RecordingSession } from "./recording-queries.ts";
import type { RecordingControls } from "./use-recording.ts";

const panels = {
  blocks: { title: "Bloques de este guion", label: "Bloques", Icon: ListOrdered },
  review: { title: "Antes de grabar", label: "Revisar guion", Icon: ScanText },
  supports: { title: "Apoyos y dirección", label: "Apoyos", Icon: Images },
  takes: { title: "Tomas del guion", label: "Tomas", Icon: Video },
  queue: { title: "Guiones pendientes", label: "Guiones", Icon: NotepadText },
};
type Panel = keyof typeof panels;
type PanelProps = RecordingControls & {
  session: RecordingSession;
  lite: boolean;
  back: () => void;
  failure: React.ReactNode;
};

/** Choosing a pending line does not report that any other lines have been recorded. */
function BlockList({
  session,
  send,
  disabled,
  onSelect,
}: RecordingControls & {
  session: RecordingSession;
  onSelect: () => void;
}) {
  return (
    <ol className="divide-y">
      {session.blocks.map((block) => {
        const done = session.completedBlocks.includes(block.id);
        const active = session.currentBlock === block.id;
        const Icon = done ? RotateCcw : ArrowRight;
        return (
          <li key={block.id} className="grid gap-1 py-3">
            <div className="flex items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1.5 text-sm font-semibold">
                {done ? <Check className="size-4" aria-hidden="true" /> : null}
                {block.label}
              </p>
              {active ? (
                <span aria-current="step" className="text-sm text-muted-foreground">
                  Estás acá
                </span>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={disabled}
                  aria-label={`${done ? "Repetir" : "Ir a"} ${block.label}`}
                  onClick={() => send({ action: done ? "repeat" : "select", blockId: block.id }, onSelect)}
                >
                  <Icon aria-hidden="true" />
                  {done ? "Repetir" : "Ir al bloque"}
                </Button>
              )}
            </div>
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{plainTextOf(block.text)}</p>
          </li>
        );
      })}
    </ol>
  );
}

/** The same actions open in a side panel on the computer and in a bottom sheet on the phone. */
export function RecordingPanels({ session, lite, back, failure, ...controls }: PanelProps) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const pending = session.supports.length - session.readySupports.length;
  const counts: Partial<Record<Panel, number>> = { supports: pending, review: reviewCount(session) };
  const close = () => setPanel(null);

  return (
    <>
      <div className="mt-2 flex flex-wrap gap-x-1" role="group" aria-label="Herramientas de grabación">
        {(Object.keys(panels) as Panel[]).map((key) => {
          const { Icon, label } = panels[key];
          return (
            <Button key={key} variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => setPanel(key)}>
              <Icon aria-hidden="true" />
              {label}
              {counts[key] ? <span className="text-warning-foreground tabular-nums">{counts[key]}</span> : null}
            </Button>
          );
        })}
      </div>
      <Sheet
        side={lite ? "bottom" : "right"}
        open={Boolean(panel)}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={panel ? panels[panel].title : ""}
        className="overflow-hidden outline-none data-[side=right]:w-full data-[side=right]:sm:max-w-[34rem]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        {failure}
        <div className="min-h-0 overflow-y-auto overscroll-contain px-1">
          {panel === "blocks" ? <BlockList session={session} onSelect={close} {...controls} /> : null}
          {panel === "review" ? <ViewerReview session={session} back={back} /> : null}
          {panel === "supports" ? <RecordingSupports session={session} {...controls} /> : null}
          {panel === "takes" ? <RecordingTakes session={session} lite={lite} {...controls} /> : null}
          {panel === "queue" ? <RecordingQueue id={session.id} lite={lite} /> : null}
        </div>
      </Sheet>
    </>
  );
}
