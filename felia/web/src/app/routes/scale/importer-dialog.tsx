/**
 * «Importar de otro contenido», on the shared {@link Dialog}: your contents on the left and their pieces on the right
 * (all of them, or only hooks, body or closings), with ▶ to listen to a piece and «+ Sumar» to bring it to the end of
 * the builder with the name of where it comes from. Searching a phrase looks in every content at once. On the phone it
 * fills the screen from the bottom and the list and the pieces take turns (‹ Contenidos goes back).
 */
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { Dialog } from "../../../ui/dialog.tsx";
import { TextInput } from "../../../ui/fields.tsx";
import { SegmentedControl } from "../../../ui/tabs.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import type { Board, SheetPart, SheetSource } from "../../api/queries/scale.ts";
import { messageForPerson } from "../../components/api-error-notice.tsx";
import { pieceStyle } from "./piece-colors.ts";
import { DIALOG_TITLE, EYEBROW } from "./scale-classes.ts";
import { SearchIcon } from "./scale-icons.tsx";
import { useScale } from "./scale-controller.tsx";
import { closeLabelOf, decimalComma, importedSpan, pieceLength, type DraftItem } from "./scale-model.ts";
import { STORAGE_KEYS, readStored, writeStored } from "./scale-storage.ts";
import { CloseBadge } from "./video-row.tsx";

/** The kinds of piece the importer filters by. */
const FILTERS = [
  { value: "todo", label: "Todo" },
  { value: "hook", label: "Ganchos" },
  { value: "cuerpo", label: "Cuerpo" },
  { value: "cta", label: "Cierres" },
] as const;
type ImporterFilter = (typeof FILTERS)[number]["value"];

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
/** From this width the list and the pieces show side by side, and the search takes the focus. */
const SIDE_BY_SIDE_MIN_PX = 761;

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
const isFilter = (value: unknown): value is ImporterFilter => FILTERS.some((filter) => filter.value === value);

const SOURCE_NAME = "m-0 mt-[18px] mb-1 ml-0.5 text-[11px] font-medium text-ink-mute";
const EMPTY = "m-0 mt-4 text-[13px] leading-[1.45] text-ink-mute";
const LIST_TOP =
  "flex flex-wrap items-baseline gap-2.5 [&>h4]:m-0 [&>h4]:text-[19px] [&>h4]:font-semibold [&>h4]:[overflow-wrap:anywhere] [&>span]:text-[13px] [&>span]:text-ink-mute";

/**
 * The importer (shown while a builder's «Importar de otro contenido» is open).
 *
 * @returns the dialog.
 */
export function ImporterDialog() {
  const scale = useScale();
  const sourceId = scale.importerSource;
  return (
    <Dialog
      open={!!sourceId}
      onOpenChange={(open) => {
        if (!open) scale.setImporterSource(null);
      }}
      title="Importar de otro contenido"
      hideTitle
      onOpenAutoFocus={(event) => {
        if (innerWidth < SIDE_BY_SIDE_MIN_PX) event.preventDefault(); // the phone's keyboard stays down
      }}
      className={cn(
        "flex h-[min(680px,calc(100svh-32px))] flex-col gap-0 overflow-hidden bg-paper p-0 sm:max-w-[1040px]",
        "max-[760px]:top-auto max-[760px]:bottom-0 max-[760px]:h-[calc(100svh-40px)] max-[760px]:max-w-full max-[760px]:translate-y-0 max-[760px]:rounded-b-none",
      )}
    >
      {sourceId ? <ImporterBody sourceId={sourceId} /> : null}
    </Dialog>
  );
}

function ImporterBody({ sourceId }: { sourceId: string }) {
  const scale = useScale();
  const [filter, setFilterState] = useState<ImporterFilter>(() => {
    const stored = readStored(STORAGE_KEYS.importerFilter);
    return isFilter(stored) ? stored : "todo";
  });
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [showingList, setShowingList] = useState(false);
  const [listening, setListening] = useState<string | null>(null);
  const miniVideoRef = useRef<HTMLVideoElement | null>(null);
  /** Stops the mini player at the end of the piece it plays. */
  const stopAtEndRef = useRef<(() => void) | null>(null);

  const data = scale.data;
  const others = scale.projectList
    .map((project) => scale.otherBoards[project.id])
    .filter((board): board is Board => !!board && board.id !== data?.board.id);
  const boards: Board[] = data ? [data.board, ...others] : [];
  const shownId = chosen ?? boards.find((board) => board.id !== scale.projectId)?.id ?? boards[0]?.id;
  const shownBoard = boards.find((board) => board.id === shownId) ?? null;
  const searching = query.trim().toLowerCase();
  const setFilter = (value: ImporterFilter) => {
    setFilterState(value);
    writeStored(STORAGE_KEYS.importerFilter, value);
  };

  const itemOf = (board: Board, source: SheetSource, part: SheetPart): DraftItem =>
    board.id === scale.projectId ? { id: part.id } : { de: board.id, f: source.id, id: part.id };
  const draft = scale.draftOf(sourceId);
  const added = (item: DraftItem) =>
    draft.some(
      (existing) =>
        !existing.nuevo &&
        existing.id === item.id &&
        (existing.de ?? "") === (item.de ?? "") &&
        (!item.de || (existing.f ?? "") === (item.f ?? "")),
    );
  const add = (item: DraftItem) => {
    if (added(item)) return;
    scale.setDraft(sourceId, [...scale.currentDraftOf(sourceId), item]);
  };

  const stopListening = () => {
    const video = miniVideoRef.current;
    video?.pause();
    if (stopAtEndRef.current) video?.removeEventListener("timeupdate", stopAtEndRef.current);
    stopAtEndRef.current = null;
    setListening(null);
  };
  const listen = (key: string, source: SheetSource, part: SheetPart) => {
    if (listening === key) return stopListening();
    const span = importedSpan(source, part);
    const video = miniVideoRef.current;
    if (!span || !video) return;
    stopListening();
    setListening(key);
    const url = `${location.origin}/raw/${span.vid}`;
    const play = () => {
      video.currentTime = span.start;
      video.play().catch((playError: unknown) => {
        console.warn("scale-importer:listen el navegador no dejó reproducir", playError);
        stopListening();
      });
    };
    const stopAtEnd = () => {
      if (video.currentTime >= span.end - 0.03) stopListening();
    };
    stopAtEndRef.current = stopAtEnd;
    video.addEventListener("timeupdate", stopAtEnd);
    if (video.src !== url) {
      video.src = url;
      video.addEventListener("loadedmetadata", play, { once: true });
      video.load();
    } else play();
  };

  // every content's sheet, for the list and the search; the mini player stops when the importer closes
  const projectIds = scale.projectList.map((project) => project.id).join("|");
  const wantBoards = scale.wantBoards;
  useEffect(() => {
    wantBoards(projectIds.split("|"));
  }, [projectIds]);
  useEffect(
    () => () => {
      miniVideoRef.current?.pause();
    },
    [],
  );

  /** One piece: ▶, its id, what it says, its label and duration, and «+ Sumar». */
  const row = (board: Board, source: SheetSource, part: SheetPart) => {
    const key = `${board.id}|${source.id}|${part.id}`;
    const span = importedSpan(source, part);
    const item = itemOf(board, source, part);
    const label = part.tipo === "cta" ? closeLabelOf([part]) : "sin";
    const isAdded = added(item);
    const playing = listening === key;
    return (
      <li key={key} className="flex flex-wrap items-center gap-x-2.5 gap-y-2 border-b border-line-soft px-0.5 py-[9px]">
        <Tooltip
          label={
            span
              ? "Escuchar"
              : "Todavía no hay una versión editada: en la vista previa se ve como un cartel y Claude la corta del crudo"
          }
        >
          <span className="inline-flex flex-none" tabIndex={span ? undefined : 0}>
            <button
              type="button"
              className={cn(
                "flex size-8 flex-none cursor-pointer items-center justify-center rounded-full border border-line bg-white text-[11px] text-ink hover:border-ink disabled:cursor-default disabled:opacity-35",
                playing && "border-ink bg-ink text-white",
              )}
              disabled={!span}
              aria-label={`Escuchar ${part.id}`}
              onClick={() => listen(key, source, part)}
            >
              {playing ? "❚❚" : "▶"}
            </button>
          </span>
        </Tooltip>
        <b
          className="min-w-11 flex-none rounded-[5px] border-l-3 border-transparent px-1.5 py-[3px] text-[11px] font-medium"
          style={pieceStyle(part.tipo)}
        >
          {part.id}
        </b>
        <span className="min-w-0 flex-1 text-[13.5px] leading-[1.4] [overflow-wrap:anywhere] max-[760px]:basis-[calc(100%-100px)]">
          {straightQuotes(part.texto)}
          <small className="mt-0.5 block text-[11.5px] text-ink-mute">
            {span ? straightQuotes(part.donde ?? "") : "Del crudo, sin editar todavía"}
          </small>
        </span>
        {label !== "sin" ? <CloseBadge label={label} /> : null}
        <span className="flex-none text-[11.5px] font-medium text-ink-mute">
          {decimalComma(part.d || pieceLength(part))} s
        </span>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "h-auto min-h-[34px] min-w-[88px] rounded-lg font-semibold max-[760px]:ml-auto",
            isAdded
              ? "border-[#bbf7d0] bg-status-approved-soft text-[#166534] disabled:opacity-100"
              : "border-ink bg-ink text-paper hover:border-ink hover:bg-ink",
          )}
          disabled={isAdded}
          aria-label={isAdded ? `${part.id} sumada` : `Sumar ${part.id}`}
          onClick={() => add(item)}
        >
          {isAdded ? "✓ Sumada" : "+ Sumar"}
        </Button>
      </li>
    );
  };

  const filters = (
    <SegmentedControl
      label="Tipo de pieza"
      options={FILTERS}
      value={filter}
      onValueChange={setFilter}
      className="mt-3 max-[760px]:flex max-[760px]:w-full max-[760px]:[&>*]:flex-1"
    />
  );

  const searchResults = boards
    .map((board) => ({
      board,
      rows: board.fuentes.flatMap((source) =>
        source.partes
          .filter(
            (part) => !part.falta && matches(part, filter) && String(part.texto).toLowerCase().includes(searching),
          )
          .map((part) => ({ source, part })),
      ),
    }))
    .filter((group) => group.rows.length);
  const listTurn = showingList || !!searching;
  const pieceList = "m-0 mt-2.5 list-none border-t border-line p-0";

  return (
    <>
      <div className="flex items-start gap-3 px-4 pt-4 pb-2.5 pr-12 min-[761px]:px-[22px] min-[761px]:pt-5 min-[761px]:pb-3.5">
        <div>
          <p className={EYEBROW}>Importar de otro contenido</p>
          <h3 className={DIALOG_TITLE}>Traé una parte de otro video</h3>
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 border-t border-line min-[761px]:grid-cols-[270px_minmax(0,1fr)]">
        <nav
          className={cn(
            "min-h-0 overflow-auto px-3 pt-3.5 pb-[18px] min-[761px]:border-r min-[761px]:border-line",
            listTurn && "max-[760px]:hidden",
          )}
          aria-label="Tus contenidos"
        >
          <label className="flex items-center gap-2 text-[13.5px] text-ink-mute">
            <span className="sr-only">Buscar en todos tus contenidos</span>
            <span className="relative flex w-full items-center">
              <span className="pointer-events-none absolute left-3 flex text-ink-mute">
                <SearchIcon />
              </span>
              <TextInput
                type="search"
                placeholder="Buscar una frase: seguime, comentá…"
                aria-label="Buscar en todos tus contenidos"
                className="w-full rounded-lg pl-9 text-base min-[761px]:text-[13.5px]"
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
            </span>
          </label>
          <p className="m-0 mx-1.5 mt-[18px] mb-[7px] text-[11px] font-medium text-ink-mute">Tus videos</p>
          {scale.otherBoardsLoading && boards.length <= 1 ? (
            <p className="m-0 px-1.5 py-3 text-[13.5px] text-ink-mute">Cargando tus contenidos…</p>
          ) : (
            <>
              {scale.otherBoardsError ? (
                <p className="m-0 px-1.5 py-3 text-[13.5px] text-ink-mute" role="alert">
                  No se pudieron cargar todos tus contenidos: {messageForPerson(scale.otherBoardsError)}
                </p>
              ) : null}
              <ul className="m-0 list-none p-0">
                {boards.map((board) => {
                  const pressed = !searching && shownBoard?.id === board.id;
                  return (
                    <li key={board.id}>
                      <button
                        type="button"
                        className={cn(
                          "flex min-h-12 w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-[9px] py-2 text-left text-inherit hover:bg-white/70",
                          pressed && "bg-white shadow-[inset_3px_0_0_var(--ink)] hover:bg-white",
                        )}
                        aria-pressed={pressed}
                        onClick={() => {
                          setChosen(board.id);
                          setQuery("");
                          stopListening();
                          setShowingList(true);
                        }}
                      >
                        <span
                          className="flex size-[30px] flex-none items-center justify-center rounded-lg text-[11.5px] font-semibold text-white"
                          style={{ background: avatarColor(board.id) }}
                        >
                          {initials(board.nombre)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <b className="block truncate text-sm font-medium">{board.nombre}</b>
                          <small className="mt-px block text-xs text-ink-mute">
                            {pieceCount(board)} piezas
                            {board.fuentes.length > 1 ? ` · ${board.fuentes.length} crudos` : ""}
                          </small>
                        </span>
                        {board.id === scale.projectId ? (
                          <span className="flex-none rounded-[4px] border border-line px-[5px] py-px text-[10px] font-medium text-ink-mute">
                            Este
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </nav>
        <section
          className={cn("relative min-h-0 overflow-auto px-5 pt-4 pb-5", !listTurn && "max-[760px]:hidden")}
          aria-label="Piezas"
        >
          <button
            type="button"
            className="hidden w-full cursor-pointer border-0 bg-transparent py-1 text-left text-[15px] font-medium text-brand max-[760px]:block"
            onClick={() => {
              setShowingList(false);
              setQuery("");
              stopListening();
            }}
          >
            ‹ Contenidos
          </button>
          {searching ? (
            <>
              <div className={LIST_TOP}>
                <h4>Buscando "{query.trim()}"</h4>
                <span>{searchResults.reduce((sum, group) => sum + group.rows.length, 0)} piezas</span>
              </div>
              {filters}
              {searchResults.length ? (
                searchResults.map((group) => (
                  <div key={group.board.id}>
                    <p className={SOURCE_NAME}>{group.board.nombre}</p>
                    <ul className={pieceList}>
                      {group.rows.map(({ source, part }) => row(group.board, source, part))}
                    </ul>
                  </div>
                ))
              ) : (
                <p className={EMPTY}>No encontré esa frase en tus contenidos.</p>
              )}
            </>
          ) : shownBoard ? (
            <>
              <div className={LIST_TOP}>
                <h4>{shownBoard.nombre}</h4>
                <span>
                  {pieceCount(shownBoard)} piezas
                  {shownBoard.creadora ? ` · ${shownBoard.creadora}` : ""}
                  {shownBoard.id === scale.projectId ? " · este contenido" : ""}
                </span>
              </div>
              {filters}
              {shownBoard.fuentes.some((source) =>
                source.partes.some((part) => !part.falta && matches(part, filter)),
              ) ? (
                shownBoard.fuentes.map((source) => {
                  const parts = source.partes.filter((part) => !part.falta && matches(part, filter));
                  if (!parts.length) return null;
                  return (
                    <div key={source.id}>
                      {shownBoard.fuentes.length > 1 ? (
                        <p className={SOURCE_NAME}>
                          {source.perfume || source.id}
                          {source.archivo ? ` · ${source.archivo}` : ""}
                        </p>
                      ) : null}
                      <ul className={pieceList}>{parts.map((part) => row(shownBoard, source, part))}</ul>
                    </div>
                  );
                })
              ) : (
                <p className={EMPTY}>No hay piezas de ese tipo en este contenido.</p>
              )}
            </>
          ) : (
            <p className={EMPTY}>Elegí un contenido de la lista.</p>
          )}
        </section>
      </div>
      <div className="flex items-center gap-3 border-t border-line px-4 py-3 pb-[calc(12px+env(safe-area-inset-bottom))] text-xs text-muted-foreground min-[761px]:px-5 min-[761px]:pb-3 min-[761px]:text-[13px]">
        <span>Lo que sumás va al final del armador, con el nombre de dónde viene. Después lo movés donde quieras.</span>
        <Button
          variant="outline"
          className="ml-auto flex-none rounded-[9px] border-ink bg-ink font-semibold text-paper hover:border-ink hover:bg-ink"
          onClick={() => scale.setImporterSource(null)}
        >
          Listo
        </Button>
      </div>
      <div
        className={cn(
          "absolute right-[18px] bottom-[70px] hidden aspect-[9/16] w-[132px] overflow-hidden rounded-[10px] bg-black shadow-[0_14px_30px_-10px_rgba(0,0,0,0.55)]",
          listening && "block",
        )}
        aria-hidden="true"
      >
        <video ref={miniVideoRef} className="size-full object-cover" playsInline preload="auto" />
      </div>
    </>
  );
}
