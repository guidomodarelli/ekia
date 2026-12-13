/**
 * `/prueba-app` and `/prueba-app/error`: the internal check that the React app mounts, reads the API, navigates without
 * reloading and shows an API error. No real page lives here; it is the smallest reference of how a page reads the API
 * and uses the shared components.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, createRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../../../ui/button.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { rootRoute } from "../root.tsx";
import { OwnerLine } from "./owner-line.tsx";

/** A video that does not exist on purpose: Reloop answers its 404 «no existe» (the typed client only reaches real routes). */
const MISSING_VIDEO_ID = "0000000000";

const MAIN = "mx-auto max-w-[640px] px-4 py-10";
const HEADING = "mb-3 display-title text-[clamp(30px,7vw,40px)] leading-[1.05] [overflow-wrap:anywhere]";

function AppCheckPage() {
  const [count, setCount] = useState(0);
  return (
    <main className={MAIN}>
      <h1 className={HEADING}>La app de Reloop anda</h1>
      <OwnerLine />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button variant="default" size="lg" onClick={() => setCount((value) => value + 1)}>
          Contar: {count}
        </Button>
        <Button asChild variant="link">
          <Link to="/prueba-app/error">Probar un error de la API</Link>
        </Button>
      </div>
    </main>
  );
}

function AppCheckErrorPage() {
  const api = useApi();
  const missing = useQuery({
    queryKey: ["app-check", "missing"],
    queryFn: () => api.call(api.rpc.api.meta[":vid"].$get({ param: { vid: MISSING_VIDEO_ID } })),
  });
  return (
    <main className={MAIN}>
      <h1 className={HEADING}>Un error de la API</h1>
      {missing.isPending ? (
        <p className="mb-4 text-base">Pidiéndole a Reloop un video que no existe…</p>
      ) : missing.isError ? (
        <ApiErrorNotice title="No se pudo cargar la prueba de error." error={missing.error} />
      ) : (
        <p className="mb-4 text-base">Reloop contestó algo para un video que no debería existir.</p>
      )}
      <Button asChild variant="link" className="px-0">
        <Link to="/prueba-app">Volver a la prueba</Link>
      </Button>
    </main>
  );
}

export const appCheckRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/prueba-app",
  component: AppCheckPage,
});

export const appCheckErrorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/prueba-app/error",
  component: AppCheckErrorPage,
});
