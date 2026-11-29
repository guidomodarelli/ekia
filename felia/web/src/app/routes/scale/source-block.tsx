/**
 * One raw video of the board: its sheet of pieces on the left (with how its videos are made and «Otro estilo»), the
 * arrows to the videos that come out of it, the variant builder and the list of videos on the right, and «Renderizar
 * todos / los completos» at the bottom. The sheet and the builder can stay pinned while the list scrolls.
 */
import { For, Show, createEffect, createMemo, createSignal, createUniqueId, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { SheetSource } from "../../api/queries/scale.ts";
import { Builder } from "./builder.tsx";
import { listenForDrags, type DragSource } from "./builder-drag.ts";
import gold from "./gold-button.module.css";
import { groupColor, pieceStyle } from "./piece-colors.ts";
import { tipFor } from "./piece-tooltip.tsx";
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
import styles from "./source-block.module.css";
import toggle from "./switch.module.css";

/** A «Fijar …» switch. */
function PinSwitch(props: { which: "sheet" | "builder"; text: string; title: string }): JSX.Element {
  const scale = useScale();
  return (
    <label class={styles.pin} title={props.title}>
      <button
        type="button"
        class={toggle.switch}
        role="switch"
        aria-checked={scale.pinned()[props.which] ? "true" : "false"}
        aria-label={props.text}
        onClick={() => scale.togglePin(props.which)}
      >
        <i />
      </button>
      {props.text}
    </label>
  );
}

/** The list, in order, with a heading where each subgroup starts (the variants sent go first in theirs). */
function listWithHeadings(
  board: NonNullable<ReturnType<ReturnType<typeof useScale>["data"]>>["board"],
  videos: ListedVideo[],
  jobs: ListedVideo[],
) {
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

/**
 * The block.
 *
 * @param props the raw video's sheet.
 * @returns the block.
 */
export function SourceBlock(props: { source: SheetSource }): JSX.Element {
  const scale = useScale();
  const [dropIndex, setDropIndex] = createSignal<number | null>(null);
  const [wires, setWires] = createSignal<{ code: string; d: string; color: string }[]>([]);
  let flowElement: HTMLDivElement | undefined;
  let sheetElement: HTMLDivElement | undefined;
  let thumbElement: HTMLImageElement | undefined;
  let laneElement: HTMLElement | undefined;
  const hasBuilder = () => !!props.source.versiones;
  /** One arrow head per group color, with ids of this block. */
  const arrowPrefix = `flecha-${createUniqueId().replace(/[^\w-]/g, "")}`;
  const arrowColors = createMemo(() => [...new Set(wires().map((wire) => wire.color))]);

  const videos = createMemo(() => {
    const current = scale.data();
    return current ? visibleVideos(current, props.source, scale.activeFilter()) : [];
  });
  const jobs = createMemo(() => {
    const current = scale.data();
    return current ? visibleJobs(current, props.source, scale.activeFilter()) : [];
  });
  const list = createMemo(() => {
    const current = scale.data();
    return current ? listWithHeadings(current.board, videos(), jobs()) : [];
  });
  const total = () => videos().length + jobs().length;
  const editing = createMemo(() => {
    const current = scale.data();
    return current ? stackEditing(current, props.source, scale.styleList()) : [];
  });
  const usedIds = createMemo(() => {
    const code = scale.highlighted();
    const current = scale.data();
    const video = code && current ? videoByCode(current, code) : undefined;
    return new Set(video && current ? piecesOf(current.board, video).map((piece) => piece.id) : []);
  });
  const plan = createMemo(() => {
    const current = scale.data();
    return current && hasBuilder() && scale.activeFilter() !== "renderizando"
      ? renderAllPlan(current, props.source, scale.activeFilter())
      : null;
  });
  const leftOut = createMemo(() => {
    const current = plan();
    if (!current) return [];
    return [
      current.done.length ? `${current.done.length} ya ${current.done.length > 1 ? "están hechos" : "está hecho"}` : "",
      current.incomplete.length ? `${current.incomplete.length} con piezas que faltan` : "",
      current.repeated.length
        ? `${current.repeated.length} ya existe${current.repeated.length > 1 ? "n" : ""} como otra variante`
        : "",
    ].filter(Boolean);
  });

  /** The arrows from the raw video's thumbnail to each row. */
  const drawWires = () => {
    if (
      !flowElement ||
      !sheetElement ||
      !thumbElement ||
      getComputedStyle(flowElement).getPropertyValue("--wires").trim() === "off"
    )
      return setWires([]);
    const box = flowElement.getBoundingClientRect();
    const thumb = thumbElement.getBoundingClientRect();
    const sheet = sheetElement.getBoundingClientRect();
    const x0 = sheet.right - box.left,
      y0 = thumb.top + thumb.height / 2 - box.top;
    const current = scale.data();
    if (!current) return setWires([]);
    setWires(
      [...flowElement.querySelectorAll<HTMLElement>("[data-code]")].map((row) => {
        const rect = row.getBoundingClientRect();
        const x1 = rect.left - box.left - 2,
          y1 = rect.top - box.top + 20,
          middle = (x0 + x1) / 2;
        const video = videoByCode(current, row.dataset["code"] ?? "");
        return {
          code: row.dataset["code"] ?? "",
          d: `M${x0} ${y0} C${middle} ${y0} ${middle} ${y1} ${x1} ${y1}`,
          color: groupColor(current.board.grupos, video?.grupo ?? ""),
        };
      }),
    );
  };
  let frame = 0;
  const redraw = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      drawWires();
    });
  };
  createEffect(
    () => [list(), scale.expanded(), scale.pinned(), dropIndex(), scale.draftOf(props.source.id).length] as const,
    () => redraw(),
  );
  onSettled(() => {
    redraw();
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(redraw) : null;
    if (flowElement) resize?.observe(flowElement);
    const onScroll = () => {
      if (scale.pinned().sheet) redraw(); // with the sheet pinned the arrows start from where it is now
    };
    addEventListener("scroll", onScroll, { passive: true });
    const stopDrags = flowElement
      ? listenForDrags(flowElement, {
          lane: () => (hasBuilder() ? laneElement : undefined),
          setDropIndex,
          drop: (source: DragSource, index) => {
            const current = scale.data();
            if (!current) return;
            const items = [...scale.draftOf(props.source.id)];
            if (source.kind === "chip") {
              const [moved] = items.splice(source.index, 1);
              if (index !== null && moved) items.splice(index, 0, moved);
            } else if (index === null) return;
            else if (source.kind === "part") items.splice(index, 0, { id: source.id });
            else {
              const video = videoByCode(current, source.code);
              if (!video) return;
              items.splice(index, 0, ...itemsOfVideo(current, video));
            }
            scale.setDraft(props.source.id, items);
          },
        })
      : () => undefined;
    return () => {
      resize?.disconnect();
      removeEventListener("scroll", onScroll);
      stopDrags();
      if (frame) cancelAnimationFrame(frame);
    };
  });

  /** Tapping a line of the sheet adds it to the end of the builder (with a small jump). */
  const addPart = (id: string, element: HTMLElement) => {
    scale.setDraft(props.source.id, [...scale.draftOf(props.source.id), { id }]);
    delete element.dataset["added"];
    void element.offsetWidth;
    element.dataset["added"] = "";
  };

  const sheetName = () => props.source.archivo;

  return (
    <section class={styles.block} aria-labelledby={`fuente-${props.source.id}`}>
      <h2 id={`fuente-${props.source.id}`} class={styles.heading}>
        {props.source.nombre || props.source.perfume || props.source.archivo}{" "}
        <small>
          {total()} video{total() === 1 ? "" : "s"}
        </small>
      </h2>
      <div
        ref={(element) => (flowElement = element)}
        class={[styles.flow, { [styles.withBuilder as string]: hasBuilder() }]}
      >
        <svg class={styles.wires} aria-hidden="true">
          <defs>
            <For each={arrowColors()}>
              {(color, index) => (
                <marker
                  id={`${arrowPrefix}-${index()}`}
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto"
                >
                  <path d="M0 0 8 4 0 8z" fill={color} />
                </marker>
              )}
            </For>
          </defs>
          <For each={wires()}>
            {(wire) => (
              <path
                class={styles.wire}
                data-hi={scale.highlighted() === wire.code ? "" : undefined}
                d={wire.d}
                stroke={wire.color}
                marker-end={`url(#${arrowPrefix}-${arrowColors().indexOf(wire.color)})`}
              />
            )}
          </For>
        </svg>
        <div class={styles.sheetColumn}>
          <PinSwitch
            which="sheet"
            text="Fijar ficha"
            title="Prendido: la ficha del crudo te sigue mientras bajás y podés tocar sus líneas desde cualquier video"
          />
          <div ref={(element) => (sheetElement = element)} class={styles.sheet}>
            <div class={styles.sheetHead}>
              <img
                ref={(element) => (thumbElement = element)}
                src={props.source.mini}
                alt=""
                onLoad={redraw}
                onError={(event) => event.currentTarget.removeAttribute("src")}
              />
              <div>
                <div class={styles.file}>{props.source.archivo}</div>
                <div class={styles.meta}>
                  {props.source.que || "Crudo"}
                  {scale.data()?.board.creadora ? ` de ${scale.data()?.board.creadora}` : ""} · {mmss(props.source.dur)}
                  <br />
                  {props.source.partes.filter((part) => !part.falta).length} piezas
                </div>
              </div>
            </div>
            <ul class={styles.parts} aria-label={`Piezas de ${sheetName()}`}>
              <For each={props.source.partes}>
                {(part) => {
                  const content = (): JSX.Element => (
                    <>
                      <b>{part.id}</b>{" "}
                      <span>
                        {part.falta ? (part.grabada ? "Sin editar · " : "Falta · ") : ""}
                        {part.texto}
                      </span>
                    </>
                  );
                  return (
                    <li
                      ref={tipFor(() => [part])}
                      class={[
                        styles.part,
                        { [styles.missing as string]: !!part.falta, [styles.used as string]: usedIds().has(part.id) },
                      ]}
                      style={part.falta ? undefined : pieceStyle(part.tipo)}
                    >
                      <Show when={hasBuilder()} fallback={content()}>
                        <button
                          type="button"
                          class={styles.partButton}
                          data-part-id={part.id}
                          title="Tocala o arrastrala al armador"
                          onClick={(event) => {
                            if (document.body.dataset["justDragged"] !== undefined) return;
                            addPart(part.id, event.currentTarget);
                          }}
                        >
                          {content()}
                        </button>
                      </Show>
                    </li>
                  );
                }}
              </For>
            </ul>
          </div>
          <Show when={editing().length || hasBuilder() || props.source.cortado}>
            <div class={styles.editing}>
              <For each={editing()}>
                {(entry) => <EditingLabel editing={entry.editing} count={editing().length > 1 ? entry.count : 0} />}
              </For>
              <Show when={props.source.cortado}>
                {(vid) => (
                  <a
                    class={styles.cutLink}
                    href={`/v/${vid()}`}
                    target="_blank"
                    title="El crudo con todos los cortes, en el orden del guion"
                  >
                    Ver el crudo cortado →
                  </a>
                )}
              </Show>
              <Show when={hasBuilder()}>
                <button
                  type="button"
                  class={styles.otherStyle}
                  title="Claude hace los videos de este crudo con un estilo: salen como videos nuevos y los que ya están no se tocan"
                  onClick={() => void scale.otherStyleForSource(props.source.id)}
                >
                  {editing().some((entry) => entry.count) ? "Otro estilo" : "Editar con un estilo"}
                </button>
              </Show>
            </div>
          </Show>
        </div>
        <div class={styles.outputs}>
          <Show when={hasBuilder()}>
            <div class={styles.builderColumn}>
              <PinSwitch
                which="builder"
                text="Fijar armador"
                title="Prendido: «Armá una variante» te sigue mientras bajás por los videos"
              />
              <Builder source={props.source} dropIndex={dropIndex()} laneRef={(element) => (laneElement = element)} />
            </div>
          </Show>
          <ul class={styles.videos} aria-label={`Videos de ${props.source.nombre || props.source.archivo}`}>
            <For each={list()} keyed={(entry) => ("heading" in entry ? `heading:${entry.heading}` : entry.video.code)}>
              {(entry) => (
                <Show
                  when={"video" in entry() ? (entry() as { video: ListedVideo }).video : null}
                  fallback={
                    <li role="none" class={styles.subgroup}>
                      {(entry() as { heading: string }).heading}
                    </li>
                  }
                >
                  {(video) => <VideoRow video={video()} />}
                </Show>
              )}
            </For>
          </ul>
        </div>
      </div>
      <Show when={plan()?.ready.length ? plan() : null}>
        {(current) => (
          <div class={styles.renderAll}>
            <button
              type="button"
              class={[gold.gold, gold.big]}
              title="Claude hace de a uno los videos de esta lista que están completos y todavía no se hicieron"
              onClick={() => void scale.renderAll(props.source.id)}
            >
              <SparkIcon size={15} />
              {current().label} <span class={gold.count}>{current().ready.length}</span>
            </button>
            <p class={styles.renderAllNote}>
              {current().ready.length} video{current().ready.length > 1 ? "s" : ""} para renderizar
              {leftOut().length ? ` · no entran: ${leftOut().join(" · ")}` : ""}
            </p>
          </div>
        )}
      </Show>
    </section>
  );
}
