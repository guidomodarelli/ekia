/**
 * The root route: the shared layout around every page, the page for addresses the app does not have, and the boundary
 * for an error nobody caught while rendering (the page shows what failed and «Probar de nuevo», never a blank screen).
 */
import { Outlet, createRootRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { AppLayout } from "../components/app-layout.tsx";
import { ApiErrorNotice } from "../components/api-error-notice.tsx";
import { NotFoundPage } from "../components/not-found-page.tsx";

export function PageError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <main className="mx-auto max-w-[980px] px-4 py-8">
      <ApiErrorNotice
        title="Esta parte de Reloop falló."
        error={error}
        onRetry={() => {
          reset();
          void router.invalidate();
        }}
      />
    </main>
  );
}

export const rootRoute = createRootRoute({
  component: () => (
    <AppLayout>
      <Outlet />
    </AppLayout>
  ),
  notFoundComponent: NotFoundPage,
  errorComponent: PageError,
});
