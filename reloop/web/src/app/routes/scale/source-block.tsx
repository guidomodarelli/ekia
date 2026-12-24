/**
 * One raw video of the board: its sheet of pieces on the left (with how its videos are made and «Otro estilo»), the
 * arrows to the videos that come out of it, the variant builder and the list of videos on the right, and «Generar
 * todos / los completos» at the bottom. The sheet and the builder can stay pinned while the list scrolls. Narrow (the
 * block under 560 px) it is one column, without arrows.
 */
import { pieceLabel } from "../../../comun/scale-labels.ts";
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { Switch } from "../../../ui/fields.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import type { Board, SheetSource } from "../../api/queries/scale.ts";
import { Builder } from "./builder.tsx";
import { listenForDrags, type DragSource } from "./builder-drag.ts";
import { groupColor, pieceStyle } from "./piece-colors.ts";
import { PieceTip } from "./piece-tooltip.tsx";
import { SparkIcon } from "./scale-icons.tsx";
import { useScale } from "./scale-controller.tsx";
import {
  itemsOfVideo,
  mmss,
  piecesOf,
  renderAllPlan,
  stackEditing,
  subgroupOf,
  videoByCode,
  visibleJobs,
  visibleVideos,
  type ListedVideo,
} from "./scale-model.ts";
import { EditingLabel, VideoRow } from "./video-row.tsx";

/** Under this width the block is one column and draws no arrows (the same as its `@max-[560px]` classes). */
const ONE_COLUMN_MAX_PX = 560;

/** A «Fijar …» switch. */
function PinSwitch({ which, text, title }: { which: "sheet" | "builder"; text: string; title: string }) {
  const scale = useScale();
  return (
    <Tooltip label={title}>
      <span className="mb-2 ml-0.5 flex h-6 w-max max-w-full @max-[560px]:hidden">
        <Switch
          checked={scale.pinned[which]}
          onCheckedChange={() => scale.togglePin(which)}
          aria-label={text}
          label={text}
          className="items-center gap-[9px] text-[11px] font-medium text-muted-foreground select-none hover:text-foreground [&>span:first-child]:mt-0"
        />
      </span>
    </Tooltip>
  );
}

/** The list, in order, with a heading where each subgroup starts (the variants sent go first in theirs). */
function listWithHeadings(board: Board, videos: ListedVideo[], jobs: ListedVideo[]) {
  const out: ({ heading: string } | { video: ListedVideo })[] = [];
  let last = "";
  let jobsPlaced = !jobs.length;
  const firstJobGroup = jobs[0] ? subgroupOf(board, jobs[0]) : "";
  for (const video of videos) {
    const heading = subgroupOf(board, video);
    if (heading !== last) {
      out.push({ heading });
      last = heading;
      if (!jobsPlaced && heading === firstJobGroup) {
        out.push(...jobs.map((job) => ({ video: job })));
        jobsPlaced = true;
      }
    }
    out.push({ video });
  }
  if (!jobsPlaced) out.unshift({ heading: firstJobGroup }, ...jobs.map((job) => ({ video: job }))); // that group had no video yet
  return out;
}

/** An arrow from the raw video to one of its rows. */
interface Wire {
  code: string;
  path: string;
  color: string;
}

/** Where the pinned sheet and builder stop under what is stuck at the top (the page's bar and the tabs). */
const PINNED =
  "sticky top-[var(--scale-stuck,112px)] z-(--layer-page-raised) flex max-h-[calc(100svh-var(--scale-stuck,112px)-12px)] flex-col bg-background @max-[560px]:static @max-[560px]:max-h-none @max-[560px]:shadow-none";

/**
 * The block.
 *
 * @param props the raw video's sheet.
 * @returns the block.
 */
export function SourceBlock({ source }: { source: SheetSource }) {
  const scale = useScale();
  const data = scale.data;
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [wires, setWires] = useState<Wire[]>([]);
  const blockRef = useRef<HTMLElement | null>(null);
  const flowRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const sourceHeaderRef = useRef<HTMLDivElement | null>(null);
  const laneRef = useRef<HTMLUListElement | null>(null);
  const frameRef = useRef(0);
  const hasBuilder = !!source.versiones;
  /** One arrow head per group color, with ids of this block. */
  const arrowPrefix = `flecha-${useId().replace(/[^\w-]/g, "")}`;
  const arrowColors = [...new Set(wires.map((wire) => wire.color))];

  const videos = data ? visibleVideos(data, source, scale.activeFilter) : [];
  const jobs = data ? visibleJobs(data, source, scale.activeFilter) : [];
  const list = data ? listWithHeadings(data.board, videos, jobs) : [];
  const total = videos.length + jobs.length;
  const editing = data ? stackEditing(data, source, scale.styleList) : [];
  const highlightedVideo = scale.highlighted && data ? videoByCode(data, scale.highlighted) : undefined;
  const usedIds = new Set(
    highlightedVideo && data ? piecesOf(data.board, highlightedVideo).map((piece) => piece.id) : [],
  );
  const plan =
    data && hasBuilder && scale.activeFilter !== "renderizando"
      ? renderAllPlan(data, source, scale.activeFilter)
      : null;
  const leftOut = plan
    ? [
        plan.done.length ? `${plan.done.length} ya ${plan.done.length > 1 ? "están hechos" : "está hecho"}` : "",
        plan.incomplete.length ? `${plan.incomplete.length} con piezas que faltan` : "",
        plan.repeated.length
          ? `${plan.repeated.length} ya existe${plan.repeated.length > 1 ? "n" : ""} como otra variante`
          : "",
      ].filter(Boolean)
    : [];

  /** The arrows from the recording's header to each row. */
  const drawWires = useEffectEvent(() => {
    const block = blockRef.current;
    const flow = flowRef.current;
    const sheet = sheetRef.current;
    const sourceHeader = sourceHeaderRef.current;
    if (!block || !flow || !sheet || !sourceHeader || !data || block.clientWidth <= ONE_COLUMN_MAX_PX) {
      setWires((current) => (current.length ? [] : current));
      return;
    }
    const box = flow.getBoundingClientRect();
    const headerBox = sourceHeader.getBoundingClientRect();
    const sheetBox = sheet.getBoundingClientRect();
    const startX = sheetBox.right - box.left;
    const startY = headerBox.top + headerBox.height / 2 - box.top;
    setWires(
      [...flow.querySelectorAll<HTMLElement>("[data-code]")].map((row) => {
        const rect = row.getBoundingClientRect();
        const endX = rect.left - box.left - 2;
        const endY = rect.top - box.top + 20;
        const middle = (startX + endX) / 2;
        const video = videoByCode(data, row.dataset["code"] ?? "");
        return {
          code: row.dataset["code"] ?? "",
          path: `M${startX} ${startY} C${middle} ${startY} ${middle} ${endY} ${endX} ${endY}`,
          color: groupColor(data.board.grupos, video?.grupo ?? ""),
        };
      }),
    );
  });
  const redraw = () => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      drawWires();
    });
  };
  const listKey = list.map((entry) => ("heading" in entry ? `h:${entry.heading}` : entry.video.code)).join("|");
  const draftLength = scale.draftOf(source.id).length;
  const focusOnOne = draftLength > 0 || list.some((entry) => "video" in entry && entry.video.code === scale.expanded);
  useEffect(() => {
    redraw();
  }, [listKey, scale.expanded, scale.pinned, dropIndex, draftLength]);

  const pinnedSheet = scale.pinned.sheet;
  const onScroll = useEffectEvent(() => {
    if (pinnedSheet) redraw(); // with the sheet pinned the arrows start from where it is now
  });
  const drop = useEffectEvent((dragged: DragSource, index: number | null) => {
    if (!data) return;
    const items = [...scale.currentDraftOf(source.id)];
    if (dragged.kind === "chip") {
      const [moved] = items.splice(dragged.index, 1);
      if (index !== null && moved) items.splice(index, 0, moved);
    } else if (index === null) return;
    else if (dragged.kind === "part") items.splice(index, 0, { id: dragged.id });
    else {
      const video = videoByCode(data, dragged.code);
      if (!video) return;
      items.splice(index, 0, ...itemsOfVideo(data, video));
    }
    scale.setDraft(source.id, items);
  });
  useEffect(() => {
    const flow = flowRef.current;
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(() => redraw()) : null;
    if (flow) resize?.observe(flow);
    const scrolled = () => onScroll();
    addEventListener("scroll", scrolled, { passive: true });
    const stopDrags = flow
      ? listenForDrags(flow, {
          lane: () => (hasBuilder ? (laneRef.current ?? undefined) : undefined),
          setDropIndex,
          drop: (dragged, index) => drop(dragged, index),
        })
      : () => undefined;
    return () => {
      resize?.disconnect();
      removeEventListener("scroll", scrolled);
      stopDrags();
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    };
  }, [hasBuilder]);

  /** Tapping a line of the sheet adds it to the end of the builder (with a small jump). */
  const addPart = (id: string, element: HTMLElement) => {
    scale.setDraft(source.id, [...scale.currentDraftOf(source.id), { id }]);
    delete element.dataset["added"];
    void element.offsetWidth;
    element.dataset["added"] = "";
  };

  const creator = data?.board.creadora;
  const name = source.nombre || source.perfume || source.archivo;
  /** With a single recording named like its project, the page's title already says it. */
  const repeatsTitle = data?.board.fuentes.length === 1 && data.board.nombre === name;
  const anyStyled = editing.some((entry) => entry.count);

  return (
    <section ref={blockRef} className="@container mt-4 md:mt-[30px]" aria-labelledby={`fuente-${source.id}`}>
      <h2
        id={`fuente-${source.id}`}
        className={cn(
          "m-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 display-title text-[32px] leading-[1.1] [overflow-wrap:anywhere]",
          repeatsTitle && "@max-[560px]:sr-only",
        )}
      >
        <span className={cn(repeatsTitle && "sr-only")}>{name}</span>{" "}
        <small className="font-sans text-[11px] font-medium text-muted-foreground">
          {total} video{total === 1 ? "" : "s"}
        </small>
      </h2>
      <div
        ref={flowRef}
        className="relative mt-3 grid grid-cols-[196px_56px_minmax(0,1fr)] items-start @max-[560px]:grid-cols-1"
      >
        <svg
          className="pointer-events-none absolute inset-0 size-full overflow-visible @max-[560px]:hidden"
          aria-hidden="true"
        >
          <defs>
            {arrowColors.map((color, index) => (
              <marker
                key={color}
                id={`${arrowPrefix}-${index}`}
                viewBox="0 0 8 8"
                refX="7"
                refY="4"
                markerWidth="7"
                markerHeight="7"
                orient="auto"
              >
                <path d="M0 0 8 4 0 8z" style={{ fill: color }} />
              </marker>
            ))}
          </defs>
          {wires.map((wire) => (
            <path
              key={wire.code}
              className={cn(
                "fill-none transition-[opacity,stroke-width] duration-150",
                scale.highlighted === wire.code ? "stroke-[2.6] opacity-100" : "stroke-[1.6] opacity-45",
              )}
              d={wire.path}
              style={{ stroke: wire.color }}
              markerEnd={`url(#${arrowPrefix}-${arrowColors.indexOf(wire.color)})`}
            />
          ))}
        </svg>
        <div
          className={cn("col-start-1 min-w-0", pinnedSheet && cn(PINNED, "pb-1.5 shadow-[0_-8px_0_var(--background)]"))}
        >
          <PinSwitch
            which="sheet"
            text="Fijar ficha"
            title="Prendido: la ficha de la grabación te sigue mientras bajás y podés tocar sus líneas desde cualquier video"
          />
          <div
            ref={sheetRef}
            className={cn(
              "min-w-0 border-r border-border pr-3 @max-[560px]:border-r-0 @max-[560px]:border-b @max-[560px]:px-0 @max-[560px]:pb-3.5",
              pinnedSheet && "min-h-0 overflow-y-auto overscroll-contain",
            )}
          >
            <div ref={sourceHeaderRef} className="flex items-start gap-2.5">
              {source.mini ? (
                <img
                  key={source.mini}
                  src={source.mini}
                  alt=""
                  className="aspect-9/16 w-[58px] flex-none rounded-lg bg-muted object-cover @max-[560px]:w-8"
                  onLoad={redraw}
                  onError={(event) => {
                    event.currentTarget.hidden = true;
                    redraw();
                  }}
                />
              ) : null}
              <div>
                <div className="text-xs leading-[1.35] font-medium [overflow-wrap:anywhere]">{source.archivo}</div>
                <div className="mt-1 text-xs leading-[1.4] text-muted-foreground">
                  {source.que || "Grabación"}
                  {creator ? ` de ${creator}` : ""} · {mmss(source.dur)}
                  <br />
                  {source.partes.filter((part) => !part.falta).length} piezas
                </div>
              </div>
            </div>
            <ul className="m-0 mt-2.5 flex list-none flex-col gap-[3px] p-0" aria-label={`Piezas de ${source.archivo}`}>
              {source.partes.map((part) => {
                const content: ReactNode = (
                  <>
                    <b className="min-w-[30px] flex-none text-[11px] font-medium">{pieceLabel(part.id)}</b>{" "}
                    <span className="min-w-0 truncate">
                      {part.falta ? (part.grabada ? "Sin editar · " : "Falta · ") : ""}
                      {part.texto}
                    </span>
                  </>
                );
                return (
                  <PieceTip key={part.id} pieces={[part]}>
                    <li
                      className={cn(
                        "flex min-w-0 items-center gap-[7px] rounded-md border-l-3 border-transparent px-[7px] py-[3px] text-xs leading-[1.3] transition-[box-shadow,transform] duration-100",
                        part.falta &&
                          "border border-dashed border-l-3 border-destructive bg-background text-destructive-foreground",
                        usedIds.has(part.id) && "translate-x-[3px] ring-2 ring-foreground",
                      )}
                      style={part.falta ? undefined : pieceStyle(part.tipo)}
                    >
                      {hasBuilder ? (
                        <button
                          type="button"
                          className="-mx-[7px] -my-[3px] flex w-full min-w-0 cursor-grab touch-manipulation items-center gap-[7px] rounded-md border-0 bg-transparent px-[7px] py-[3px] text-left text-inherit select-none hover:ring-1 hover:ring-foreground data-added:animate-nudge motion-reduce:data-added:animate-none"
                          data-part-id={part.id}
                          title="Sumar al armador"
                          onClick={(event) => {
                            if (document.body.dataset["justDragged"] !== undefined) return;
                            addPart(part.id, event.currentTarget);
                          }}
                        >
                          {content}
                        </button>
                      ) : (
                        content
                      )}
                    </li>
                  </PieceTip>
                );
              })}
            </ul>
          </div>
          {editing.length || hasBuilder || source.cortado ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {editing.map((entry) => (
                <EditingLabel
                  key={entry.editing.modo === "estilo" ? `estilo-${entry.editing.estilo ?? ""}` : "cortes"}
                  editing={entry.editing}
                  count={editing.length > 1 ? entry.count : 0}
                />
              ))}
              {source.cortado ? (
                <Tooltip label="La mejor toma de cada parte, en el orden del guion">
                  <Button variant="link" size="sm" asChild>
                    <a href={`/v/${source.cortado}`} target="_blank" rel="noreferrer">
                      Ver cortes →
                    </a>
                  </Button>
                </Tooltip>
              ) : null}
              {hasBuilder ? (
                <Tooltip label="Claude genera nuevos videos con el estilo que elijas y conserva los anteriores">
                  <Button variant="outline" size="xs" onClick={() => void scale.otherStyleForSource(source.id)}>
                    {anyStyled ? "Otro estilo" : "Elegir estilo"}
                  </Button>
                </Tooltip>
              ) : null}
            </div>
          ) : null}
        </div>
        <div
          className={cn(
            "col-start-3 flex min-w-0 flex-col @max-[560px]:col-start-1 @max-[560px]:mt-3",
            !hasBuilder && "pt-8 @max-[560px]:pt-0",
          )}
        >
          {hasBuilder ? (
            <div
              className={cn(
                "min-w-0 border-b border-border pb-5 @max-[560px]:pb-3",
                scale.pinned.builder &&
                  cn(PINNED, "overflow-y-auto overscroll-contain shadow-[0_-8px_0_var(--background)]"),
              )}
            >
              <PinSwitch
                which="builder"
                text="Fijar armador"
                title="Prendido: «Armá una variante» te sigue mientras bajás por los videos"
              />
              <Builder source={source} dropIndex={dropIndex} laneRef={laneRef} />
            </div>
          ) : null}
          {/* The batch action sticks to its list only, never over the builder's own submit button. */}
          <div>
            <ul className="m-0 list-none p-0" aria-label={`Videos de ${source.nombre || source.archivo}`}>
              {list.map((entry) =>
                "video" in entry ? (
                  <VideoRow key={entry.video.code} video={entry.video} />
                ) : (
                  <li
                    key={`heading:${entry.heading}`}
                    role="none"
                    className="mt-5 mb-1 ml-0.5 @max-[560px]:mt-3 text-[11px] font-medium text-muted-foreground"
                  >
                    {entry.heading}
                  </li>
                ),
              )}
            </ul>
            {plan?.ready.length ? (
              <div className="pointer-events-none sticky bottom-0 z-(--layer-page-raised) mt-1.5 flex flex-col items-center gap-[5px] bg-linear-to-b from-background/0 to-background to-62% px-3 pt-[30px] pb-3.5 [&>*]:pointer-events-auto">
                <Tooltip label="Claude hace de a uno los videos de esta lista que están completos y todavía no se hicieron">
                  <Button
                    variant={focusOnOne ? "outline" : "default"}
                    size="lg"
                    onClick={() => void scale.renderVideos(source.id)}
                  >
                    <SparkIcon size={15} />
                    {plan.label} <span className="text-xs font-semibold opacity-75">{plan.ready.length}</span>
                  </Button>
                </Tooltip>
                {leftOut.length ? (
                  <p className="m-0 max-w-[620px] bg-background/85 px-2 text-center text-[12.5px] leading-[1.4] text-muted-foreground">
                    Quedan afuera: {leftOut.join(" · ")}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
