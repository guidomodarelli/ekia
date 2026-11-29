/**
 * Contenido a escala (`/scale`): the projects, and the open one's board: each raw video split into pieces, the videos
 * that come out of it with their state in Felia, the variant builder with its instant preview, and the «Renderizar
 * con Claude» queue. A new project without a sheet shows what is missing and its request for Claude instead.
 * The state and the actions live in `scale-controller.tsx`; the rules, in `scale-model.ts`.
 */
import { useNavigate, useSearch } from "@tanstack/solid-router";
import { Match, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { createDialogs } from "../library/dialogs.tsx";
import { createPopupMenu } from "../library/popup-menu.tsx";
import { createToaster } from "../library/toaster.tsx";
import { BoardView } from "./board-view.tsx";
import { createConfirm } from "./confirm-dialog.tsx";
import { ImporterDialog } from "./importer-dialog.tsx";
import { PieceTooltipHost } from "./piece-tooltip.tsx";
import { PreviewDialog } from "./preview-dialog.tsx";
import { ProjectZone } from "./project-zone.tsx";
import { RequestSteps } from "./request-steps.tsx";
import { ScaleContext, createScaleController, useScale } from "./scale-controller.tsx";
import styles from "./scale.module.css";

/** «Actualizado 10:42»: when Felia's videos were read last. */
function SyncTime(): JSX.Element {
  const scale = useScale();
  return (
    <p class={styles.sync}>
      <Show when={scale.updatedAt()}>
        {(at) => <>Actualizado {new Date(at()).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}</>}
      </Show>
    </p>
  );
}

/** The title and the line under it. */
function Heading(): JSX.Element {
  const scale = useScale();
  const summary = () => {
    const board = scale.boardData();
    if (!board) return "";
    if (!board.fuentes.length) {
      const request = board.pedido ?? {};
      return (
        (request.desde === "guiones" ? "Viene de Guiones. " : "") +
        (board.modo === "estilo"
          ? "Claude corta el crudo en piezas y arma un video por gancho, editado con el estilo que elegiste."
          : "Claude se queda con la mejor toma de cada parte y las deja en orden, como el guion. Después armás vos todas las variantes que quieras.")
      );
    }
    if (!board.campana) return board.resumen ?? "";
    const who = board.creadora ? ` · ${board.quien || "Quién graba"}: ${board.creadora}` : "";
    return `${board.campana}${who}. ${board.resumen ?? ""}`;
  };
  return (
    <>
      <p class="label">Contenido a escala</p>
      <Switch fallback={<h1 class={styles.title}>Cargando…</h1>}>
        <Match when={scale.projects.isSuccess && !scale.projectList().length}>
          <h1 class={styles.title}>Todavía no armaste ningún proyecto</h1>
          <p class={styles.summary}>
            Tocá "+ Nuevo proyecto" y cargá lo que grabaste, o llevalo desde Guiones con "Editar a escala". De un mismo
            crudo salen muchos videos, y acá ves cómo se arma cada uno y en qué estado está.
          </p>
        </Match>
        <Match when={scale.boardData()}>
          {(board) => (
            <>
              <h1 class={styles.title}>{board().nombre}</h1>
              <Show when={summary()}>
                <p class={styles.summary}>{summary()}</p>
              </Show>
            </>
          )}
        </Match>
        <Match when={scale.projects.isError || scale.board.isError}>
          <h1 class={styles.title}>No se pudo cargar</h1>
        </Match>
      </Switch>
    </>
  );
}

/** The page's body under the projects zone: the request of a new project, or the board. */
function Body(): JSX.Element {
  const scale = useScale();
  return (
    <Switch>
      <Match when={scale.projects.isError}>
        <ApiErrorNotice
          title="No se pudieron cargar tus proyectos."
          error={scale.projects.error}
          onRetry={() => void scale.projects.refetch()}
        />
      </Match>
      <Match when={scale.board.isError}>
        <ApiErrorNotice
          title="No se pudo abrir este proyecto."
          error={scale.board.error}
          onRetry={() => void scale.board.refetch()}
        />
      </Match>
      <Match when={scale.boardData() && !scale.boardData()?.fuentes.length}>
        <RequestSteps />
      </Match>
      <Match when={scale.data()}>
        <BoardView />
      </Match>
      <Match when={scale.projectId()}>
        <div class={styles.loading} aria-busy="true">
          <span />
          <span />
        </div>
      </Match>
    </Switch>
  );
}

/**
 * The page.
 *
 * @returns the page.
 */
export function ScalePage(): JSX.Element {
  const search = useSearch({ from: "/scale" });
  const navigate = useNavigate();
  const { toaster, ToastHost } = createToaster();
  const { dialogs, DialogHost } = createDialogs();
  const { menu, MenuHost } = createPopupMenu();
  const { confirm, ConfirmHost } = createConfirm();
  const controller = createScaleController({
    search,
    setAddress: (projectId) =>
      void navigate({ to: "/scale", search: projectId ? { p: projectId } : {}, replace: true }),
    toaster,
    dialogs,
    confirm,
  });

  return (
    <ScaleContext value={controller}>
      <SidebarLayout sidebar={{ active: "scale" }} header={<SyncTime />}>
        <main class={styles.page}>
          <Heading />
          <Show when={controller.projects.isSuccess}>
            <ProjectZone menu={menu} />
          </Show>
          <Body />
        </main>
      </SidebarLayout>
      <PreviewDialog />
      <ImporterDialog />
      <PieceTooltipHost />
      <ConfirmHost />
      <DialogHost />
      <MenuHost />
      <ToastHost raised={false} />
    </ScaleContext>
  );
}
