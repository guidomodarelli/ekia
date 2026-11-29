/** TanStack Query's client for the app: one per app, with the defaults every page shares. */
import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";

/**
 * Creates the app's query client.
 *
 * - `retry: false`: Felia runs on the computer; an error is not a flaky network, and the person sees it at once
 *   (with its message) instead of after three silent retries.
 * - Every failed query or mutation is logged with its key, so the console says which call failed and why.
 *
 * @returns the client {@link FeliaApp} provides.
 */
export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => console.error(`FeliaApp:query failed: ${JSON.stringify(query.queryKey)}`, error),
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) =>
        console.error(
          `FeliaApp:mutation failed: ${JSON.stringify(mutation.options.mutationKey ?? "sin clave")}`,
          error,
        ),
    }),
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}
