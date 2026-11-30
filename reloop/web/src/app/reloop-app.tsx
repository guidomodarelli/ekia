/** The whole React app: TanStack Query, the API client and the router, in that order around the pages. */
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { useState } from "react";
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
export function ReloopApp({ router, api }: { router: AppRouter; api: ApiClient }) {
  const [queryClient] = useState(createAppQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider client={api}>
        <RouterProvider router={router} />
      </ApiProvider>
    </QueryClientProvider>
  );
}
