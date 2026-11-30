/** Who uses this Reloop (`GET /api/me`): on the computer it is the owner the kit set up. */
import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../api-client.ts";

/** What `/api/me` answers. */
export interface Owner {
  email: string;
  name: string;
}

/**
 * The query for the owner, to use with `useQuery(() => ownerQuery(api))`.
 *
 * @param api the app's client ({@link useApi}).
 * @returns the query options.
 */
export function ownerQuery(api: ApiClient) {
  return queryOptions({ queryKey: ["owner"], queryFn: (): Promise<Owner> => api.call(api.rpc.api.me.$get()) });
}
