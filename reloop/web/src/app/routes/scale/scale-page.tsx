/**
 * Variantes de video (`/scale`): the projects, and the open one's board: each raw video split into pieces, the videos
 * that come out of it with their state in Reloop, the variant builder with its instant preview, and the «Generar
 * con Claude» queue. A new project without a sheet shows what is missing and its request for Claude instead.
 * The state and the actions live in `scale-controller.tsx`; the rules, in `scale-model.ts`.
 */
import { SCALE_TITLE } from "../../../comun/scale-labels.ts";
import { getRouteApi } from "@tanstack/react-router";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { BoardView } from "./board-view.tsx";
import { ImporterDialog } from "./importer-dialog.tsx";
import { useNamePrompt } from "../../../ui/prompt-dialog.tsx";
import { Skeleton } from "../../../ui/skeleton.tsx";
import { PreviewDialog } from "./preview-dialog.tsx";
import { ProjectZone } from "./project-zone.tsx";
import { RequestSteps } from "./request-steps.tsx";
import { EYEBROW } from "./scale-classes.ts";
import { useScaleConfirm } from "./scale-confirm.tsx";
import { ScaleContext, useScale, useScaleController } from "./scale-controller.tsx";

const scaleRouteApi = getRouteApi("/scale");

const TITLE = "m-0 mt-1 display-title text-4xl leading-[1.02] [overflow-wrap:anywhere] md:text-5xl";
const SUMMARY = "m-0 mt-3 max-w-[760px] text-[15px] leading-[1.55] [overflow-wrap:anywhere] text-muted-foreground";

/** «Actualizado 10:42»: when Reloop's videos were read last. */
function SyncTime() {
  const scale = useScale();
  return (
    <p className="m-0 ml-auto text-xs whitespace-nowrap text-muted-foreground">
      {scale.updatedAt
        ? `Actualizado ${new Date(scale.updatedAt).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}`
        : null}
    </p>
  );
}

/** The line under the title. */
function summaryOf(board: NonNullable<ReturnType<typeof useScale>["boardData"]>): string {
  if (!board.fuentes.length) {
    const request = board.pedido ?? {};
    return (
      (request.desde === "guiones" ? "Viene de Guiones. " : "") +
      (board.modo === "estilo"
        ? "Claude separa la grabación en piezas y arma un video por gancho, editado con el estilo que elegiste."
        : "Claude se queda con la mejor toma de cada parte y las deja en orden, como el guion. Después armás vos todas las variantes que quieras.")
    );
  }
  if (!board.campana) return board.resumen ?? "";
  const who = board.creadora ? ` · ${board.quien || "Quién graba"}: ${board.creadora}` : "";
  return `${board.campana}${who}. ${board.resumen ?? ""}`;
}

/** The title and the line under it. */
function Heading() {
  const scale = useScale();
  const board = scale.boardData;
  let heading = <h1 className={TITLE}>Cargando…</h1>;
  if (scale.projects.isSuccess && !scale.projectList.length)
    heading = (
      <>
        <h1 className={TITLE}>Todavía no armaste ningún proyecto</h1>
        <p className={SUMMARY}>Cargá una grabación para armar distintas versiones del video.</p>
      </>
    );
  else if (board) {
    const summary = summaryOf(board);
    heading = (
      <>
        <h1 className={TITLE}>{board.nombre}</h1>
        {summary ? <p className={SUMMARY}>{summary}</p> : null}
      </>
    );
  } else if (scale.projects.isError || scale.board.isError) heading = <h1 className={TITLE}>No se pudo cargar</h1>;
  return (
    <>
      <p className={EYEBROW}>{SCALE_TITLE}</p>
      {heading}
    </>
  );
}

/** The page's body under the projects zone: the request of a new project, or the board. */
function Body() {
  const scale = useScale();
  if (scale.projects.isError)
    return (
      <ApiErrorNotice
        title="No se pudieron cargar tus proyectos."
        error={scale.projects.error}
        onRetry={() => void scale.projects.refetch()}
      />
    );
  if (scale.board.isError)
    return (
      <ApiErrorNotice
        title="No se pudo abrir este proyecto."
        error={scale.board.error}
        onRetry={() => void scale.board.refetch()}
      />
    );
  if (scale.boardData && !scale.boardData.fuentes.length) return <RequestSteps />;
  if (scale.boardData && (scale.data || scale.syncError))
    return (
      <>
        {scale.syncError ? (
          <ApiErrorNotice
            title="No se pudo comprobar qué videos están listos o en cola."
            error={scale.syncError.error}
            onRetry={() => void scale.syncError?.refetch()}
          />
        ) : null}
        {scale.data ? <BoardView /> : null}
      </>
    );
  if (scale.projectId)
    return (
      <div className="mt-6 grid gap-4" aria-busy="true">
        {[0, 1].map((placeholder) => (
          <Skeleton key={placeholder} className="h-[72px] motion-reduce:animate-none" />
        ))}
      </div>
    );
  return null;
}

/**
 * The page.
 *
 * @returns the page.
 */
export function ScalePage() {
  const search = scaleRouteApi.useSearch();
  const navigate = scaleRouteApi.useNavigate();
  const { confirm, host: confirmHost } = useScaleConfirm();
  const { askName, nameDialog } = useNamePrompt();
  const controller = useScaleController({
    search,
    setAddress: (projectId) =>
      void navigate({ to: "/scale", search: projectId ? { p: projectId } : {}, replace: true }),
    confirm,
    askName,
  });

  return (
    <ScaleContext value={controller}>
      <SidebarLayout sidebar={{ active: "scale" }} header={<SyncTime />}>
        <main className="max-w-[1180px] px-4 pt-6 pb-24 md:px-10 md:pt-8 [body[data-dragging]_&]:cursor-grabbing [body[data-dragging]_&_*]:cursor-grabbing!">
          <Heading />
          {controller.projects.isSuccess ? <ProjectZone /> : null}
          <Body />
        </main>
      </SidebarLayout>
      <PreviewDialog />
      <ImporterDialog />
      {confirmHost}
      {nameDialog}
    </ScaleContext>
  );
}
