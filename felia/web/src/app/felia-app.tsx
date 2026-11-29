/** The whole Solid app: TanStack Query, the API client and the router, in that order around the pages. */
import { QueryClientProvider } from "@tanstack/solid-query";
import { RouterProvider } from "@tanstack/solid-router";
import type { JSX } from "@solidjs/web";
import type { ApiClient } from "./api/api-client.ts";
import { ApiProvider } from "./api/api-context.tsx";
import { createAppQueryClient } from "./api/query-client.ts";
import type { AppRouter } from "./router.tsx";

/**
 * Renders the app. main.tsx passes the browser's router and the real client; the tests, a memory router and a client
 * pointed at their own server.
 *
 * @param props the router and the API client.
 * @returns the app.
 */
export function FeliaApp(props: { router: AppRouter; api: ApiClient }): JSX.Element {
  const queryClient = createAppQueryClient();
  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider client={props.api}>
        <RouterProvider router={props.router} />
      </ApiProvider>
    </QueryClientProvider>
  );
}
