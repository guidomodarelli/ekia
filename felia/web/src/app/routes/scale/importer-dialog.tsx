/**
 * «Importar de otro contenido»: your contents on the left and their pieces on the right (all of them, or only hooks,
 * body or closings), with ▶ to listen to a piece and «+ Sumar» to bring it to the end of the builder with the name of
 * where it comes from. Searching a phrase looks in every content at once. On the phone the list and the pieces take
 * turns (‹ Contenidos goes back).
 */
import { For, Show, createMemo, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { messageForPerson } from "../../components/api-error-notice.tsx";
import type { Board, SheetPart, SheetSource } from "../../api/queries/scale.ts";
import { pieceStyle } from "./piece-colors.ts";
import { SearchIcon } from "./scale-icons.tsx";
import { useScale } from "./scale-controller.tsx";
import { closeLabelOf, decimalComma, importedSpan, pieceLength, type DraftItem } from "./scale-model.ts";
import { STORAGE_KEYS, readStored, writeStored } from "./scale-storage.ts";
import { CloseBadge } from "./video-row.tsx";
import styles from "./importer-dialog.module.css";

/** The kinds of piece the importer filters by. */
const FILTERS = [
  { id: "todo", name: "Todo" },
  { id: "hook", name: "Ganchos" },
  { id: "cuerpo", name: "Cuerpo" },
  { id: "cta", name: "Cierres" },
] as const;
type ImporterFilter = (typeof FILTERS)[number]["id"];

/** The avatars' colors (one per content, always the same). */
const AVATAR_COLORS = [
  "#6c58e6",
  "#8B5CF6",
  "#D97706",
  "#0D9488",
  "#be123c",
  "#0f766e",
  "#7c3aed",
  "#16A34A",
  "#475569",
];
/** Words that do not give an avatar its second letter. */
const SHORT_WORDS = ["de", "del", "la", "el", "los", "las", "un", "una", "con", "y"];

const avatarColor = (id: string) =>
  AVATAR_COLORS[[...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % AVATAR_COLORS.length] as string;
function initials(name: string): string {
  const words = String(name || "?")
    .split(/\s+/)
    .filter(Boolean);
  const number = words.find((word) => /^\d+$/.test(word));
  if (number) return number.slice(0, 3);
  const second = words.slice(1).find((word) => !SHORT_WORDS.includes(word.toLowerCase()));
  return `${(words[0] ?? "?")[0] ?? "?"}${second?.[0] ?? ""}`.toUpperCase();
}
/** Straight double quotes in what is shown (no « »). */
const straightQuotes = (text: unknown) => String(text ?? "").replace(/[«»]/g, '"');
const pieceCount = (board: Board) =>
  board.fuentes.reduce((sum, source) => sum + source.partes.filter((part) => !part.falta).length, 0);
const matches = (part: SheetPart, filter: ImporterFilter) =>
  filter === "todo" ||
  part.tipo === filter ||
  (filter === "cuerpo" && part.tipo === "oferta") ||
  (filter === "cta" && /^(cta|ext|rmk)$/.test(part.tipo));
const isFilter = (value: unknown): value is ImporterFilter => FILTERS.some((filter) => filter.id === value);

/**
 * The importer (shown while a builder's «Importar de otro contenido» is open).
 *
 * @returns the dialog.
 */
export function ImporterDialog(): JSX.Element {
  const scale = useScale();
  return <Show when={scale.importerSource()}>{(sourceId) => <ImporterBody sourceId={sourceId()} />}</Show>;
}

function ImporterBody(props: { sourceId: string }): JSX.Element {
  const scale = useScale();
  const stored = readStored(STORAGE_KEYS.importerFilter);
  const [filter, setFilterSignal] = createSignal<ImporterFilter>(isFilter(stored) ? stored : "todo");
  const [query, setQuery] = createSignal("");
  const [chosen, setChosen] = createSignal<string | null>(null);
  const [showingList, setShowingList] = createSignal(false);
  const [listening, setListening] = createSignal<string | null>(null);
  let miniVideo: HTMLVideoElement | undefined;
  /** Stops the mini player at the end of the piece it plays. */
  let stopAtEnd: (() => void) | null = null;

  const boards = createMemo((): Board[] => {
    const current = scale.data();
    if (!current) return [];
    const others = scale
      .projectList()
      .map((project) => scale.otherBoards()[project.id])
      .filter((board): board is Board => !!board && board.id !== current.board.id);
    return [current.board, ...others];
  });
  const shownBoard = createMemo(() => {
    const id = chosen() ?? boards().find((board) => board.id !== scale.projectId())?.id ?? boards()[0]?.id;
    return boards().find((board) => board.id === id) ?? null;
  });
  const searching = () => query().trim().toLowerCase();
  const closeImporter = () => scale.setImporterSource(null);
  const setFilter = (value: ImporterFilter) => {
    setFilterSignal(value);
    writeStored(STORAGE_KEYS.importerFilter, value);
  };

  const itemOf = (board: Board, source: SheetSource, part: SheetPart): DraftItem =>
    board.id === scale.projectId() ? { id: part.id } : { de: board.id, f: source.id, id: part.id };
  const added = (item: DraftItem) =>
    scale
      .draftOf(props.sourceId)
      .some(
        (existing) =>
          !existing.nuevo &&
          existing.id === item.id &&
          (existing.de ?? "") === (item.de ?? "") &&
          (!item.de || (existing.f ?? "") === (item.f ?? "")),
      );
  const add = (item: DraftItem) => {
    if (added(item)) return;
    scale.setDraft(props.sourceId, [...scale.draftOf(props.sourceId), item]);
  };

  const stopListening = () => {
    miniVideo?.pause();
    if (stopAtEnd) miniVideo?.removeEventListener("timeupdate", stopAtEnd);
    stopAtEnd = null;
    setListening(null);
  };
  const listen = (key: string, source: SheetSource, part: SheetPart) => {
    if (listening() === key) return stopListening();
    const span = importedSpan(source, part);
    if (!span || !miniVideo) return;
    stopListening();
    setListening(key);
    const video = miniVideo;
    const url = `${location.origin}/raw/${span.vid}`;
    const play = () => {
      video.currentTime = span.start;
      video.play().catch((playError: unknown) => {
        console.warn("scale-importer:listen el navegador no dejó reproducir", playError);
        stopListening();
      });
    };
    stopAtEnd = () => {
      if (video.currentTime >= span.end - 0.03) stopListening();
    };
    video.addEventListener("timeupdate", stopAtEnd);
    if (video.src !== url) {
      video.src = url;
      video.addEventListener("loadedmetadata", play, { once: true });
      video.load();
    } else play();
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeImporter();
    }
  };
  onSettled(() => {
    scale.wantBoards(scale.projectList().map((project) => project.id));
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      stopListening();
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  });

  /** One piece: ▶, its id, what it says, its label and duration, and «+ Sumar». */
  const Row = (rowProps: { board: Board; source: SheetSource; part: SheetPart }): JSX.Element => {
    const key = () => `${rowProps.board.id}|${rowProps.source.id}|${rowProps.part.id}`;
    const span = () => importedSpan(rowProps.source, rowProps.part);
    const item = () => itemOf(rowProps.board, rowProps.source, rowProps.part);
    const label = () => (rowProps.part.tipo === "cta" ? closeLabelOf([rowProps.part]) : "sin");
    return (
      <li class={styles.piece}>
        <button
          type="button"
          class={[styles.play, { [styles.playing as string]: listening() === key() }]}
          disabled={!span()}
          title={
            span()
              ? "Escuchar"
              : "Todavía no hay una versión editada: en la vista previa se ve como un cartel y Claude la corta del crudo"
          }
          aria-label={`Escuchar ${rowProps.part.id}`}
          onClick={() => listen(key(), rowProps.source, rowProps.part)}
        >
          {listening() === key() ? "❚❚" : "▶"}
        </button>
        <b class={styles.pieceId} style={pieceStyle(rowProps.part.tipo)}>
          {rowProps.part.id}
        </b>
        <span class={styles.text}>
          {straightQuotes(rowProps.part.texto)}
          <small>{span() ? straightQuotes(rowProps.part.donde ?? "") : "Del crudo, sin editar todavía"}</small>
        </span>
        <Show when={label() !== "sin"}>
          <CloseBadge label={label()} />
        </Show>
        <span class={styles.duration}>{decimalComma(rowProps.part.d || pieceLength(rowProps.part))} s</span>
        <button
          type="button"
          class={[styles.add, { [styles.added as string]: added(item()) }]}
          disabled={added(item())}
          aria-label={added(item()) ? `${rowProps.part.id} sumada` : `Sumar ${rowProps.part.id}`}
          onClick={() => add(item())}
        >
          {added(item()) ? "✓ Sumada" : "+ Sumar"}
        </button>
      </li>
    );
  };

  const Filters = (): JSX.Element => (
    <div class={styles.filters} role="group" aria-label="Tipo de pieza">
      <For each={FILTERS}>
        {(option) => (
          <button
            type="button"
            aria-pressed={filter() === option.id ? "true" : "false"}
            onClick={() => setFilter(option.id)}
          >
            {option.name}
          </button>
        )}
      </For>
    </div>
  );

  const searchResults = createMemo(() =>
    boards()
      .map((board) => ({
        board,
        rows: board.fuentes.flatMap((source) =>
          source.partes
            .filter(
              (part) =>
                !part.falta && matches(part, filter()) && String(part.texto).toLowerCase().includes(searching()),
            )
            .map((part) => ({ source, part })),
        ),
      }))
      .filter((group) => group.rows.length),
  );

  return (
    <div
      class={styles.backdrop}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeImporter();
      }}
    >
      <div
        class={[styles.dialog, { [styles.showingList as string]: showingList() || !!searching() }]}
        role="dialog"
        aria-modal="true"
        aria-label="Importar de otro contenido"
      >
        <div class={styles.head}>
          <div>
            <p class="label">Importar de otro contenido</p>
            <h3 class={styles.title}>Traé una parte de otro video</h3>
          </div>
          <button type="button" class={styles.close} aria-label="Cerrar" onClick={closeImporter}>
            ×
          </button>
        </div>
        <div class={styles.body}>
          <nav class={styles.nav} aria-label="Tus contenidos">
            <label class={styles.search}>
              <SearchIcon />
              <input
                type="search"
                placeholder="Buscar una frase: seguime, comentá…"
                aria-label="Buscar en todos tus contenidos"
                value={query()}
                ref={(element) => {
                  if (innerWidth > 760) setTimeout(() => element.focus(), 30);
                }}
                onInput={(event) => setQuery(event.currentTarget.value)}
              />
            </label>
            <p class={styles.groupName}>Tus videos</p>
            <Show
              when={!scale.otherBoardsLoading() || boards().length > 1}
              fallback={<p class={styles.loading}>Cargando tus contenidos…</p>}
            >
              <Show when={scale.otherBoardsError()}>
                {(failure) => (
                  <p class={styles.loading}>
                    No se pudieron cargar todos tus contenidos: {messageForPerson(failure())}
                  </p>
                )}
              </Show>
              <ul class={styles.contents}>
                <For each={boards()} keyed={(board) => board.id}>
                  {(board) => (
                    <li>
                      <button
                        type="button"
                        class={styles.content}
                        aria-pressed={!searching() && shownBoard()?.id === board().id ? "true" : "false"}
                        onClick={() => {
                          setChosen(board().id);
                          setQuery("");
                          stopListening();
                          setShowingList(true);
                        }}
                      >
                        <span class={styles.avatar} style={{ background: avatarColor(board().id) }}>
                          {initials(board().nombre)}
                        </span>
                        <span class={styles.contentName}>
                          <b>{board().nombre}</b>
                          <small>
                            {pieceCount(board())} piezas
                            {board().fuentes.length > 1 ? ` · ${board().fuentes.length} crudos` : ""}
                          </small>
                        </span>
                        <Show when={board().id === scale.projectId()}>
                          <span class={styles.thisOne}>Este</span>
                        </Show>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </nav>
          <section class={styles.list} aria-label="Piezas">
            <button
              type="button"
              class={styles.back}
              onClick={() => {
                setShowingList(false);
                setQuery("");
                stopListening();
              }}
            >
              ‹ Contenidos
            </button>
            <Show
              when={!searching()}
              fallback={
                <>
                  <div class={styles.listTop}>
                    <h4>Buscando "{query().trim()}"</h4>
                    <span>{searchResults().reduce((sum, group) => sum + group.rows.length, 0)} piezas</span>
                  </div>
                  <Filters />
                  <Show
                    when={searchResults().length}
                    fallback={<p class={styles.empty}>No encontré esa frase en tus contenidos.</p>}
                  >
                    <For each={searchResults()}>
                      {(group) => (
                        <>
                          <p class={styles.sourceName}>{group.board.nombre}</p>
                          <ul class={styles.pieces}>
                            <For each={group.rows}>
                              {(row) => <Row board={group.board} source={row.source} part={row.part} />}
                            </For>
                          </ul>
                        </>
                      )}
                    </For>
                  </Show>
                </>
              }
            >
              <Show when={shownBoard()} fallback={<p class={styles.empty}>Elegí un contenido de la lista.</p>}>
                {(board) => (
                  <>
                    <div class={styles.listTop}>
                      <h4>{board().nombre}</h4>
                      <span>
                        {pieceCount(board())} piezas
                        {board().creadora ? ` · ${board().creadora}` : ""}
                        {board().id === scale.projectId() ? " · este contenido" : ""}
                      </span>
                    </div>
                    <Filters />
                    <Show
                      when={board().fuentes.some((source) =>
                        source.partes.some((part) => !part.falta && matches(part, filter())),
                      )}
                      fallback={<p class={styles.empty}>No hay piezas de ese tipo en este contenido.</p>}
                    >
                      <For each={board().fuentes}>
                        {(source) => (
                          <Show when={source.partes.some((part) => !part.falta && matches(part, filter()))}>
                            <Show when={board().fuentes.length > 1}>
                              <p class={styles.sourceName}>
                                {source.perfume || source.id}
                                {source.archivo ? ` · ${source.archivo}` : ""}
                              </p>
                            </Show>
                            <ul class={styles.pieces}>
                              <For each={source.partes.filter((part) => !part.falta && matches(part, filter()))}>
                                {(part) => <Row board={board()} source={source} part={part} />}
                              </For>
                            </ul>
                          </Show>
                        )}
                      </For>
                    </Show>
                  </>
                )}
              </Show>
            </Show>
          </section>
        </div>
        <div class={styles.footer}>
          <span>
            Lo que sumás va al final del armador, con el nombre de dónde viene. Después lo movés donde quieras.
          </span>
          <button type="button" class={styles.done} onClick={closeImporter}>
            Listo
          </button>
        </div>
        <div class={[styles.mini, { [styles.miniOn as string]: !!listening() }]} aria-hidden="true">
          <video ref={(element) => (miniVideo = element)} playsinline preload="auto" />
        </div>
      </div>
    </div>
  );
}
