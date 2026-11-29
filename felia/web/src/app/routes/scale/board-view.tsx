/**
 * A board with its sheets: how much is ready to distribute (and by group), the queue to redo, the tabs (Todo, each
 * group, Renderizando), the legend of the kinds of piece, what the open tab is for, and one block per raw video.
 */
import { Link } from "@tanstack/solid-router";
import { For, Show, createMemo, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { PIECE_COLORS, groupColor, pieceStyle } from "./piece-colors.ts";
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
import styles from "./scale.module.css";

/** A bar split by state (approved, to review, to redo). */
function StateBar(props: { states: readonly ReviewState[] }): JSX.Element {
  return (
    <span class={styles.bar} aria-hidden="true">
      <For each={["ok", "rev", "redo"] as const}>
        {(state) => (
          <i
            style={{
              width: `${props.states.length ? (props.states.filter((one) => one === state).length / props.states.length) * 100 : 0}%`,
              background: REVIEW_STATES[state].color,
            }}
          />
        )}
      </For>
    </span>
  );
}

/** How many of the videos are approved, and what percent that is. */
const approved = (list: readonly ReviewState[]) => list.filter((state) => state === "ok").length;
const percent = (list: readonly ReviewState[]) => (list.length ? Math.round((approved(list) / list.length) * 100) : 0);

/** «Listo para distribuir» and «Videos, por tipo». */
function Progress(): JSX.Element {
  const scale = useScale();
  const board = () => scale.data()?.board;
  const states = createMemo(() => {
    const current = scale.data();
    return current ? current.board.videos.map((video) => reviewStateOf(current.felia[video.code])) : [];
  });
  const count = (state: ReviewState) => states().filter((one) => one === state).length;
  const inGroup = (groupId: string) => states().filter((_state, index) => board()?.videos[index]?.grupo === groupId);

  return (
    <div class={styles.progress}>
      <section class={styles.ready} aria-label="Listo para distribuir">
        <p class="label">Listo para distribuir</p>
        <p class={styles.big}>
          {percent(states())}
          <small>%</small>
        </p>
        <p class={styles.readyText}>
          <b>
            {approved(states())} de {states().length}
          </b>{" "}
          videos aprobados en Felia
        </p>
        <p class={styles.typeRow}>
          <span>Videos</span>
          <StateBar states={states()} />
          <span class={styles.num}>
            {approved(states())}/{states().length}
          </span>
          <span class={styles.num}>{percent(states())}%</span>
        </p>
        <ul class={styles.legend}>
          <For each={["ok", "rev", "redo", "sin"] as const}>
            {(state) => (
              <li>
                <i class={styles.legendDot} style={{ background: REVIEW_STATES[state].color }} />
                {REVIEW_STATES[state].label} <b>{count(state)}</b>
              </li>
            )}
          </For>
        </ul>
      </section>
      <section class={styles.byGroup} aria-label="Videos, por tipo">
        <p class="label">Videos, por tipo</p>
        <ul class={styles.groupRows}>
          <For each={board()?.grupos ?? []}>
            {(group) => (
              <li class={styles.groupRow}>
                <span>
                  <i class={styles.legendDot} style={{ background: groupColor(board()?.grupos ?? [], group.id) }} />
                  {group.nombre}
                </span>
                <StateBar states={inGroup(group.id)} />
                <span class={styles.num}>
                  {approved(inGroup(group.id))}/{inGroup(group.id).length}
                </span>
              </li>
            )}
          </For>
        </ul>
        <Show when={board()?.carpeta}>
          {(folder) => (
            <Link to="/" search={{ carpeta: folder() }} class={styles.folderLink}>
              Abrir la carpeta {scale.folderName()} <ArrowIcon />
            </Link>
          )}
        </Show>
        <p class={styles.explain}>
          Cuenta los videos de esa carpeta y sus subcarpetas, enganchados por su código aunque les cambies el nombre.
          Manda la versión más nueva (v1.1, v1.2…). Aprobado = listo para distribuir. Hacer de nuevo = Claude lo rehace.
          Rechazado = no se toca.
        </p>
      </section>
    </div>
  );
}

/** «Cola para rehacer»: the videos marked Hacer de nuevo or Rechazado. */
function RedoQueue(): JSX.Element {
  const scale = useScale();
  const toRedo = createMemo(() => {
    const current = scale.data();
    if (!current) return [];
    return current.board.videos
      .map((video) => current.felia[video.code])
      .filter((video): video is NonNullable<typeof video> => !!video && reviewStateOf(video) === "redo");
  });
  return (
    <Show when={toRedo().length}>
      <section class={styles.redo} aria-label="Cola para rehacer">
        <h2 class={styles.redoTitle}>Cola para rehacer · {toRedo().length}</h2>
        <ul>
          <For each={toRedo()}>
            {(video) => (
              <li>
                <i class={styles.legendDot} style={{ background: REVIEW_STATES.redo.color }} />
                <span class={styles.redoName}>{video.title}</span>
                <span class={styles.redoMeta}>
                  {video.comments ?? 0} comentario{video.comments === 1 ? "" : "s"}
                </span>
                <a href={`/v/${video.vid}`} target="_blank">
                  Ver en Felia
                </a>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

/** The tabs: Todo, each group and Renderizando, with how many videos each has. */
function Tabs(props: { ref: (element: HTMLElement) => void }): JSX.Element {
  const scale = useScale();
  const tabs = createMemo(() => {
    const current = scale.data();
    if (!current) return [];
    const jobs = listedJobs(current);
    const jobCount = (group: string) => jobs.filter((video) => group === "todo" || video.grupo === group).length;
    return [
      { id: "todo", name: "Todo", total: current.board.videos.length + jobCount("todo"), color: null as string | null },
      ...current.board.grupos.map((group) => ({
        id: group.id,
        name: group.nombre,
        total: current.board.videos.filter((video) => video.grupo === group.id).length + jobCount(group.id),
        color: groupColor(current.board.grupos, group.id),
      })),
      ...(current.board.armador
        ? [{ id: "renderizando", name: "Renderizando", total: renderingCount(current), color: "" }]
        : []),
    ];
  });
  return (
    <div ref={props.ref} class={styles.tabs} role="group" aria-label="Filtrar videos">
      <For each={tabs()} keyed={(tab) => tab.id}>
        {(tab) => (
          <button
            type="button"
            aria-pressed={scale.activeFilter() === tab().id ? "true" : "false"}
            class={[styles.tab, { [styles.renderingTab as string]: tab().id === "renderizando" && tab().total > 0 }]}
            onClick={() => scale.setFilter(tab().id)}
          >
            <Show when={tab().color !== null}>
              <i
                class={[
                  styles.legendDot,
                  {
                    [styles.goldDot as string]: tab().id === "renderizando",
                    [styles.beating as string]: tab().id === "renderizando" && tab().total > 0,
                  },
                ]}
                style={tab().color ? { background: tab().color as string } : undefined}
              />
            </Show>
            {tab().name} <span class={styles.tabCount}>{tab().total}</span>
          </button>
        )}
      </For>
    </div>
  );
}

/** What the open tab is for. */
function TabDescription(): JSX.Element {
  const scale = useScale();
  const text = createMemo((): JSX.Element => {
    const current = scale.data();
    if (!current) return "";
    const filter = scale.activeFilter();
    if (filter === "renderizando") {
      const count = renderingCount(current);
      if (!count)
        return (
          <>
            <b>No hay videos renderizando ahora.</b> Armá una variante y tocá «Renderizar con Claude», o usá el botón
            dorado al pie para renderizar los que faltan.
          </>
        );
      return (
        <>
          <b>Renderizando: {count}.</b> Claude los va haciendo de a uno. Cuando uno termina, su etiqueta dice «Revisar»
          y te lleva al video en Felia.
          {current.jobs.some((job) => job.estado === "aclaude")
            ? ' Los que dicen "Espera a Claude" los hace Claude en un chat: decile "hacé la cola de Contenido a escala".'
            : ""}
        </>
      );
    }
    const group = current.board.grupos.find((candidate) => candidate.id === filter);
    if (group) {
      const total =
        current.board.videos.filter((video) => video.grupo === group.id).length +
        listedJobs(current).filter((video) => video.grupo === group.id).length;
      return (
        <>
          <b>
            {group.largo}: {total}.
          </b>{" "}
          {group.como ?? ""} <span class={styles.mute}>· {group.donde ?? ""}</span>
        </>
      );
    }
    return (
      "Cada crudo de la izquierda se separa en piezas (hooks, cuerpo, CTA y cierres) y las flechas muestran en qué videos se convierte. Pasá el mouse por una pieza para leer lo que dice; tocá un video para ver su transcripción completa." +
      (current.board.armador
        ? " Tocá o arrastrá líneas al armador para hacer una variante nueva, tocá «Ver cómo queda» para verla al instante (no se renderiza nada) y «Renderizar con Claude» para que Claude arme el video de verdad."
        : "")
    );
  });
  return <p class={styles.tabText}>{text()}</p>;
}

/**
 * The board.
 *
 * @returns the board.
 */
export function BoardView(): JSX.Element {
  const scale = useScale();
  const usedTypes = createMemo(() => {
    const current = scale.data();
    if (!current) return [];
    return (Object.keys(PIECE_TYPE_NAMES) as (keyof typeof PIECE_TYPE_NAMES)[]).filter((type) =>
      current.board.fuentes.some((source) => source.partes.some((part) => part.tipo === type)),
    );
  });
  const shownSources = createMemo(() => {
    const current = scale.data();
    if (!current) return [];
    const filter = scale.activeFilter();
    return current.board.fuentes.filter(
      (source) =>
        visibleVideos(current, source, filter).length ||
        visibleJobs(current, source, filter).length ||
        (source.versiones && filter === "todo"),
    );
  });
  /** The height of what is stuck at the top (the page's bar and the tabs): the pinned sheet and builder go under it. */
  let tabsElement: HTMLElement | undefined;
  onSettled(() => {
    const tabs = tabsElement;
    if (!tabs) return;
    const measure = () => {
      const top = parseFloat(getComputedStyle(tabs).top) || 61;
      tabs.parentElement?.style.setProperty("--scale-stuck", `${Math.round(top + tabs.offsetHeight + 6)}px`);
    };
    measure();
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    resize?.observe(tabs);
    return () => resize?.disconnect();
  });

  return (
    <div
      class={styles.board}
      data-pin-sheet={scale.pinned().sheet ? "" : undefined}
      data-pin-builder={scale.pinned().builder ? "" : undefined}
    >
      <Progress />
      <RedoQueue />
      <Tabs ref={(element) => (tabsElement = element)} />
      <ul class={styles.keys} aria-label="Tipos de pieza">
        <For each={usedTypes()}>
          {(type) => (
            <li style={{ ...pieceStyle(type), "border-left": `3px solid ${PIECE_COLORS[type].accent}` }}>
              {PIECE_TYPE_NAMES[type]}
            </li>
          )}
        </For>
      </ul>
      <TabDescription />
      <For each={shownSources()} keyed={(source) => source.id}>
        {(source) => <SourceBlock source={source()} />}
      </For>
    </div>
  );
}
