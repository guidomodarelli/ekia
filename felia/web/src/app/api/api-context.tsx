/** Shares one {@link ApiClient} with the whole app; the pages read it with {@link useApi} inside their queries. */
import { createContext, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { ApiClient } from "./api-client.ts";

const ApiContext = createContext<ApiClient>();

/**
 * Puts `client` within reach of every page under it.
 *
 * @param props the client and the tree that uses it.
 * @returns the provider.
 */
export function ApiProvider(props: { client: ApiClient; children: JSX.Element }): JSX.Element {
  return <ApiContext value={props.client}>{props.children}</ApiContext>;
}

/**
 * The app's API client. Throws (Solid's `ContextNotFoundError`) when used outside {@link ApiProvider}.
 *
 * @returns the client.
 */
export function useApi(): ApiClient {
  return useContext(ApiContext);
}
