/** The conversation about a script (`server/routes/script-chat.ts`). The one about an idea comes with the idea. */
import { queryOptions } from "@tanstack/react-query";
import { waitingMessages, type ChatMessage } from "../../../comun/document-chat.ts";
import type { ApiClient } from "../api-client.ts";

/** How often the conversation is asked again while a message waits. */
const WAITING_POLL_MS = 3000;

export const scriptChatKey = (id: string) => ["scripts", "chat", id] as const;

export function scriptChatQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: scriptChatKey(id),
    queryFn: async (): Promise<ChatMessage[]> =>
      (await api.call(api.rpc.api.preproduction.scripts[":id"].chat.$get({ param: { id } }))).messages,
    refetchInterval: (query) => (waitingMessages(query.state.data ?? []).length ? WAITING_POLL_MS : false),
  });
}
