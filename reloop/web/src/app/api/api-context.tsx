/** Shares one {@link ApiClient} with the whole app; the pages read it with {@link useApi} inside their queries. */
import { createContext, useContext, type ReactNode } from "react";
import type { ApiClient } from "./api-client.ts";

const ApiContext = createContext<ApiClient | null>(null);

/**
 * Puts `client` within reach of every page under it.
 *
 * @param props the client and the tree that uses it.
 * @returns the provider.
 */
export function ApiProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  return <ApiContext value={client}>{children}</ApiContext>;
}

/**
 * The app's API client.
 *
 * @returns the client.
 * @throws when used outside {@link ApiProvider}.
 */
export function useApi(): ApiClient {
  const client = useContext(ApiContext);
  if (!client) throw new Error("useApi: falta <ApiProvider> alrededor de la app (reloop-app.tsx)");
  return client;
}
