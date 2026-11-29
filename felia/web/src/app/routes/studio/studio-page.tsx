/**
 * The Studio (`/studio`): stories and carousels that your Claude builds (`tools/studio.py`) and you ask for, mark,
 * comment and approve here. The address keeps the old page's hash: `#/` is the home of the chosen tab and
 * `#/pieza/<id>` one piece (`studio.py` and `felia.py` print those links). The tab (Historias | Carruseles) is
 * remembered; opening a piece marks its tab.
 */
import { Link, useLocation, useNavigate } from "@tanstack/solid-router";
import { For, Match, Switch, createEffect, createMemo, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { createToaster } from "../library/toaster.tsx";
import { ariaFlag } from "../video/model/aria.ts";
import { PieceView } from "./piece-view.tsx";
import { StudioHome } from "./studio-home.tsx";
import { HOME_HASH, KIND_PILLS, parseStudioHash, pieceHash, type StudioMode } from "./studio-model.ts";
import { readMode, writeMode } from "./studio-storage.ts";
import styles from "./studio.module.css";

const TABS: readonly { mode: StudioMode; label: string }[] = [
  { mode: "historias", label: "Historias" },
  { mode: "carrusel", label: "Carruseles" },
];

/**
 * The header's controls: the Studio's name (back to its home) and the two tabs.
 *
 * @param props the chosen tab and what choosing one does.
 * @returns the controls.
 */
function StudioHeader(props: { mode: StudioMode; onChoose: (mode: StudioMode) => void }): JSX.Element {
  return (
    <div class={styles.header}>
      <Link to="/studio" hash={HOME_HASH} class={styles.headerTitle} title="Inicio del Estudio">
        Estudio
      </Link>
      <div class={styles.tabs} role="tablist" aria-label="Qué hacés">
        <For each={TABS}>
          {(tab) => (
            <button
              type="button"
              role="tab"
              class={`${styles.tab} ${props.mode === tab.mode ? styles.tabOn : ""}`}
              aria-selected={ariaFlag(props.mode === tab.mode)}
              onClick={() => props.onChoose(tab.mode)}
            >
              <i class={styles.dot} style={{ background: KIND_PILLS[tab.mode].color }} aria-hidden="true" />
              {tab.label}
            </button>
          )}
        </For>
      </div>
    </div>
  );
}

/**
 * The Studio's page.
 *
 * @returns the page.
 */
export function StudioPage(): JSX.Element {
  const location = useLocation();
  const navigate = useNavigate();
  const view = createMemo(() => parseStudioHash(location().hash));
  const pieceId = createMemo(() => {
    const current = view();
    return current.view === "piece" ? current.id : null;
  });
  const [mode, setModeSignal] = createSignal<StudioMode>(readMode());
  const { toaster, ToastHost } = createToaster();

  const setMode = (next: StudioMode): void => {
    setModeSignal(next);
    writeMode(next);
  };
  const goTo = (hash: string): void => void navigate({ to: "/studio", hash });
  // Each view (the home or a piece) opens from the top, like the old page: the router would keep the scroll of the
  // other view, since both are the same path. (A block: Chromium's scrollTo returns a Promise, which an effect would
  // take as its cleanup.)
  createEffect(
    () => pieceId(),
    () => {
      scrollTo(0, 0);
    },
  );
  const chooseTab = (next: StudioMode): void => {
    setMode(next);
    if (pieceId()) goTo(HOME_HASH);
  };

  return (
    <SidebarLayout sidebar={{ active: "studio" }} header={<StudioHeader mode={mode()} onChoose={chooseTab} />}>
      <main class={styles.main} aria-live="polite">
        <Switch>
          <Match when={pieceId()} keyed>
            {(id) => <PieceView id={id} toaster={toaster} onPieceMode={setMode} />}
          </Match>
          <Match when={mode() === "historias"}>
            <StudioHome
              mode="historias"
              toaster={toaster}
              onOpenPiece={(piece) => {
                if (piece.tipo) setMode(piece.tipo);
                goTo(pieceHash(piece.id));
              }}
            />
          </Match>
          <Match when={mode() === "carrusel"}>
            <StudioHome
              mode="carrusel"
              toaster={toaster}
              onOpenPiece={(piece) => {
                if (piece.tipo) setMode(piece.tipo);
                goTo(pieceHash(piece.id));
              }}
            />
          </Match>
        </Switch>
      </main>
      <ToastHost raised />
    </SidebarLayout>
  );
}
