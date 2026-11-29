/**
 * A board with its sheets: how much is ready to distribute (and by group), the queue to redo, the tabs (Todo, each
 * group, Renderizando), the legend of the kinds of piece, what the open tab is for, and one block per raw video.
 */
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode, type Ref } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { PIECE_COLORS, groupColor, pieceStyle } from "./piece-colors.ts";
import { EYEBROW, GOLD_SOFT } from "./scale-classes.ts";
import { ArrowIcon } from "./scale-icons.tsx";
import { useScale } from "./scale-controller.tsx";
import {
  PIECE_TYPE_NAMES,
  REVIEW_STATES,
  listedJobs,
  renderingCount,
  reviewStateOf,
  visibleJobs,
  visibleVideos,
  type ReviewState,
} from "./scale-model.ts";
import { SourceBlock } from "./source-block.tsx";

/** The height of the page's bar, under which the tabs stick. */
const BAR_HEIGHT_PX = 61;
/** The room left between the tabs and what is pinned under them. */
const STUCK_GAP_PX = 6;

const LEGEND_DOT = "inline-block size-[9px] flex-none rounded-full";
const NUMBER = "text-right text-xs font-medium text-ink-soft";

/** A bar split by state (approved, to review, to redo). */
function StateBar({ states }: { states: readonly ReviewState[] }) {
  return (
    <span className="flex h-2 overflow-hidden rounded-full bg-line-soft" aria-hidden="true">
      {(["ok", "rev", "redo"] as const).map((state) => (
        <i
          key={state}
          className="block h-full transition-[width] duration-400"
          style={{
            width: `${states.length ? (states.filter((one) => one === state).length / states.length) * 100 : 0}%`,
            background: REVIEW_STATES[state].color,
          }}
        />
      ))}
    </span>
  );
}

/** How many of the videos are approved, and what percent that is. */
const approved = (list: readonly ReviewState[]) => list.filter((state) => state === "ok").length;
const percent = (list: readonly ReviewState[]) => (list.length ? Math.round((approved(list) / list.length) * 100) : 0);

/** «Listo para distribuir» and «Videos, por tipo». */
function Progress() {
  const scale = useScale();
  const data = scale.data;
  const board = data?.board;
  const states = data ? data.board.videos.map((video) => reviewStateOf(data.felia[video.code])) : [];
  const count = (state: ReviewState) => states.filter((one) => one === state).length;
  const inGroup = (groupId: string) => states.filter((_state, index) => board?.videos[index]?.grupo === groupId);

  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-5 border-b border-line py-[22px] min-[900px]:grid-cols-[minmax(220px,300px)_1fr]">
      <section aria-label="Listo para distribuir">
        <p className={EYEBROW}>Listo para distribuir</p>
        <p className="m-0 mt-2 text-[64px] leading-[0.9] font-bold tracking-[-0.03em]">
          {percent(states)}
          <small className="ml-0.5 text-[30px]">%</small>
        </p>
        <p className="m-0 mt-2 text-sm text-ink-soft">
          <b className="text-ink">
            {approved(states)} de {states.length}
          </b>{" "}
          videos aprobados en Felia
        </p>
        <p className="m-0 mt-3 grid grid-cols-[62px_minmax(0,1fr)_40px_36px] items-center gap-2.5 text-[13.5px] font-medium">
          <span>Videos</span>
          <StateBar states={states} />
          <span className={NUMBER}>
            {approved(states)}/{states.length}
          </span>
          <span className={NUMBER}>{percent(states)}%</span>
        </p>
        <ul className="m-0 mt-3 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0 text-[13px] text-ink-soft">
          {(["ok", "rev", "redo", "sin"] as const).map((state) => (
            <li key={state} className="flex items-center gap-1.5">
              <i className={LEGEND_DOT} style={{ background: REVIEW_STATES[state].color }} />
              {REVIEW_STATES[state].label} <b className="font-medium text-ink">{count(state)}</b>
            </li>
          ))}
        </ul>
      </section>
      <section
        aria-label="Videos, por tipo"
        className="min-[900px]:border-l min-[900px]:border-line-soft min-[900px]:pl-10"
      >
        <p className={EYEBROW}>Videos, por tipo</p>
        <ul className="m-0 list-none p-0">
          {(board?.grupos ?? []).map((group) => (
            <li
              key={group.id}
              className="m-0 mt-1.5 grid grid-cols-[118px_minmax(0,1fr)_52px] items-center gap-2.5 py-1.5 text-[13.5px]"
            >
              <span className="[overflow-wrap:anywhere]">
                <i
                  className={cn(LEGEND_DOT, "mr-[7px]")}
                  style={{ background: groupColor(board?.grupos ?? [], group.id) }}
                />
                {group.nombre}
              </span>
              <StateBar states={inGroup(group.id)} />
              <span className={NUMBER}>
                {approved(inGroup(group.id))}/{inGroup(group.id).length}
              </span>
            </li>
          ))}
        </ul>
        {board?.carpeta ? (
          <Link
            to="/"
            search={{ carpeta: board.carpeta }}
            className="mt-3 inline-flex items-center gap-1.5 text-[13.5px] font-medium [overflow-wrap:anywhere] text-brand hover:underline"
          >
            Abrir la carpeta {scale.folderName} <ArrowIcon />
          </Link>
        ) : null}
        <p className="m-0 mt-2 text-xs leading-normal text-ink-mute">
          Cuenta los videos de esa carpeta y sus subcarpetas, enganchados por su código aunque les cambies el nombre.
          Manda la versión más nueva (v1.1, v1.2…). Aprobado = listo para distribuir. Hacer de nuevo = Claude lo rehace.
          Rechazado = no se toca.
        </p>
      </section>
    </div>
  );
}

/** «Cola para rehacer»: the videos marked Hacer de nuevo or Rechazado. */
function RedoQueue() {
  const scale = useScale();
  const data = scale.data;
  const toRedo = data
    ? data.board.videos
        .map((video) => data.felia[video.code])
        .filter((video): video is NonNullable<typeof video> => !!video && reviewStateOf(video) === "redo")
    : [];
  if (!toRedo.length) return null;
  return (
    <section className="border-b border-line py-3.5" aria-label="Cola para rehacer">
      <h2 className="m-0 text-sm font-semibold text-[#9a3412]">Cola para rehacer · {toRedo.length}</h2>
      <ul className="m-0 mt-1.5 list-none p-0">
        {toRedo.map((video) => (
          <li
            key={video.vid}
            className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-[#fde2c4] py-[7px] text-sm first:border-t-0"
          >
            <i className={LEGEND_DOT} style={{ background: REVIEW_STATES.redo.color }} />
            <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{video.title}</span>
            <span className="text-muted-foreground">
              {video.comments ?? 0} comentario{video.comments === 1 ? "" : "s"}
            </span>
            <a
              href={`/v/${video.vid}`}
              target="_blank"
              rel="noreferrer"
              className="ml-auto text-[13px] font-medium text-[#9a3412]"
            >
              Ver en Felia
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The tabs: Todo, each group and Renderizando, with how many videos each has. */
function FilterTabs({ tabsRef }: { tabsRef: Ref<HTMLDivElement> }) {
  const scale = useScale();
  const data = scale.data;
  if (!data) return null;
  const jobs = listedJobs(data);
  const jobCount = (group: string) => jobs.filter((video) => group === "todo" || video.grupo === group).length;
  const tabs = [
    { id: "todo", name: "Todo", total: data.board.videos.length + jobCount("todo"), color: null as string | null },
    ...data.board.grupos.map((group) => ({
      id: group.id,
      name: group.nombre,
      total: data.board.videos.filter((video) => video.grupo === group.id).length + jobCount(group.id),
      color: groupColor(data.board.grupos, group.id) as string | null,
    })),
    ...(data.board.armador
      ? [{ id: "renderizando", name: "Renderizando", total: renderingCount(data), color: "" as string | null }]
      : []),
  ];
  return (
    <div
      ref={tabsRef}
      className="sticky top-[61px] z-(--layer-page-floating) mt-[18px] flex flex-wrap gap-1.5 bg-paper py-2.5 md:mt-[26px]"
      role="group"
      aria-label="Filtrar videos"
    >
      {tabs.map((tab) => {
        const pressed = scale.activeFilter === tab.id;
        const rendering = tab.id === "renderizando";
        return (
          <Button
            variant="outline"
            key={tab.id}
            size="sm"
            aria-pressed={pressed}
            className={cn(
              "h-auto gap-[7px] px-[13px] py-[7px] text-[13.5px]",
              pressed && "border-ink bg-ink text-paper hover:border-ink hover:bg-ink",
              rendering && tab.total > 0 && !pressed && GOLD_SOFT,
            )}
            onClick={() => scale.setFilter(tab.id)}
          >
            {tab.color !== null ? (
              <i
                className={cn(
                  LEGEND_DOT,
                  rendering && "bg-[#d97706]",
                  rendering && tab.total > 0 && "animate-beat motion-reduce:animate-none",
                )}
                style={tab.color ? { background: tab.color } : undefined}
              />
            ) : null}
            {tab.name}{" "}
            <span className={cn("text-[11px]", pressed ? "text-on-stage-soft" : "text-ink-mute")}>{tab.total}</span>
          </Button>
        );
      })}
    </div>
  );
}

/** What the open tab is for. */
function TabDescription() {
  const scale = useScale();
  const data = scale.data;
  if (!data) return null;
  const filter = scale.activeFilter;
  let text: ReactNode;
  if (filter === "renderizando") {
    const count = renderingCount(data);
    text = !count ? (
      <>
        <b>No hay videos renderizando ahora.</b> Armá una variante y tocá «Renderizar con Claude», o usá el botón dorado
        al pie para renderizar los que faltan.
      </>
    ) : (
      <>
        <b>Renderizando: {count}.</b> Claude los va haciendo de a uno. Cuando uno termina, su etiqueta dice «Revisar» y
        te lleva al video en Felia.
        {data.jobs.some((job) => job.estado === "aclaude")
          ? ' Los que dicen "Espera a Claude" los hace Claude en un chat: decile "hacé la cola de Contenido a escala".'
          : ""}
      </>
    );
  } else {
    const group = data.board.grupos.find((candidate) => candidate.id === filter);
    if (group) {
      const total =
        data.board.videos.filter((video) => video.grupo === group.id).length +
        listedJobs(data).filter((video) => video.grupo === group.id).length;
      text = (
        <>
          <b>
            {group.largo}: {total}.
          </b>{" "}
          {group.como ?? ""} <span className="text-ink-mute">· {group.donde ?? ""}</span>
        </>
      );
    } else
      text =
        "Cada crudo de la izquierda se separa en piezas (hooks, cuerpo, CTA y cierres) y las flechas muestran en qué videos se convierte. Pasá el mouse por una pieza para leer lo que dice; tocá un video para ver su transcripción completa." +
        (data.board.armador
          ? " Tocá o arrastrá líneas al armador para hacer una variante nueva, tocá «Ver cómo queda» para verla al instante (no se renderiza nada) y «Renderizar con Claude» para que Claude arme el video de verdad."
          : "");
  }
  return (
    <p className="m-0 mt-2.5 max-w-[760px] text-[13.5px] leading-normal text-muted-foreground [&_b]:text-ink">{text}</p>
  );
}

/**
 * The board.
 *
 * @returns the board.
 */
export function BoardView() {
  const scale = useScale();
  const data = scale.data;
  const boardRef = useRef<HTMLDivElement | null>(null);
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const usedTypes = data
    ? (Object.keys(PIECE_TYPE_NAMES) as (keyof typeof PIECE_TYPE_NAMES)[]).filter((type) =>
        data.board.fuentes.some((source) => source.partes.some((part) => part.tipo === type)),
      )
    : [];
  const filter = scale.activeFilter;
  const shownSources = data
    ? data.board.fuentes.filter(
        (source) =>
          visibleVideos(data, source, filter).length ||
          visibleJobs(data, source, filter).length ||
          (source.versiones && filter === "todo"),
      )
    : [];

  // what is stuck at the top (the page's bar and the tabs): the pinned sheet and builder go under it
  useEffect(() => {
    const tabs = tabsRef.current;
    const board = boardRef.current;
    if (!tabs || !board) return;
    const measure = () => {
      const top = parseFloat(getComputedStyle(tabs).top) || BAR_HEIGHT_PX;
      board.style.setProperty("--scale-stuck", `${Math.round(top + tabs.offsetHeight + STUCK_GAP_PX)}px`);
    };
    measure();
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    resize?.observe(tabs);
    return () => resize?.disconnect();
  }, []);

  return (
    <div ref={boardRef} className="mt-2">
      <Progress />
      <RedoQueue />
      <FilterTabs tabsRef={tabsRef} />
      <ul className="m-0 mt-1 flex list-none flex-wrap gap-1.5 p-0" aria-label="Tipos de pieza">
        {usedTypes.map((type) => (
          <li
            key={type}
            className="rounded-md px-[9px] py-[3px] text-xs font-medium"
            style={{ ...pieceStyle(type), borderLeft: `3px solid ${PIECE_COLORS[type].accent}` }}
          >
            {PIECE_TYPE_NAMES[type]}
          </li>
        ))}
      </ul>
      <TabDescription />
      {shownSources.map((source) => (
        <SourceBlock key={source.id} source={source} />
      ))}
    </div>
  );
}
