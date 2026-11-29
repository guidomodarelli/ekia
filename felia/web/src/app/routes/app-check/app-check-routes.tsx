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

/** A video that does not exist on purpose: Felia answers its 404 «no existe» (the typed client only reaches real routes). */
const MISSING_VIDEO_ID = "0000000000";

const MAIN = "mx-auto max-w-[640px] px-4 py-10";
const HEADING = "mb-3 font-serif text-[clamp(30px,7vw,40px)] leading-[1.05] [overflow-wrap:anywhere]";
const TEXT_LINK = "text-[15px] text-brand-strong underline underline-offset-3";

function AppCheckPage() {
  const [count, setCount] = useState(0);
  return (
    <main className={MAIN}>
      <h1 className={HEADING}>La app de Felia anda</h1>
      <OwnerLine />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button variant="primary" className="min-h-11" onClick={() => setCount((value) => value + 1)}>
          Contar: {count}
        </Button>
        <Link to="/prueba-app/error" className={TEXT_LINK}>
          Probar un error de la API
        </Link>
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
        <p className="mb-4 text-base">Pidiéndole a Felia un video que no existe…</p>
      ) : missing.isError ? (
        <ApiErrorNotice title="No se pudo cargar la prueba de error." error={missing.error} />
      ) : (
        <p className="mb-4 text-base">Felia contestó algo para un video que no debería existir.</p>
      )}
      <Link to="/prueba-app" className={TEXT_LINK}>

        Volver a la prueba
      </Link>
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
