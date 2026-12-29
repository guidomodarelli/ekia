/** The chat about the open script. Talking does not change the script or make a version. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ChatMessage } from "../../../comun/document-chat.ts";
import { useApi } from "../../api/api-context.tsx";
import { scriptChatKey, scriptChatQuery } from "../../api/queries/document-chat.ts";
import { DocumentChat } from "../../document-chat/document-chat.tsx";
import { SCRIPT_SECTION_ID } from "./script-editor.tsx";

export function ScriptChat({ id, title, version }: { id: string; title: string; version: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const conversation = useQuery(scriptChatQuery(api, id));
  const route = api.rpc.api.preproduction.scripts[":id"].chat;
  const param = { id };

  /** What Reloop answers is newer than any read already on its way. */
  async function changed(answer: Promise<{ messages: ChatMessage[] }>): Promise<void> {
    const { messages } = await answer;
    await queryClient.cancelQueries({ queryKey: scriptChatKey(id) });
    queryClient.setQueryData(scriptChatKey(id), messages);
  }

  return (
    <DocumentChat
      document={{ kind: "scripts", id }}
      title={title}
      version={version}
      regionId={SCRIPT_SECTION_ID}
      messages={conversation.data}
      loadError={conversation.error}
      controlKey
      boxId="script-chat-message"
      actions={{
        send: (json) => changed(api.call(route.$post({ param, json }))),
        cancel: () => changed(api.call(route.cancel.$post({ param }))),
        askAgain: (provider) => changed(api.call(route.retry.$post({ param, json: { provider } }))),
        refresh: () => void conversation.refetch(),
      }}
      className="xl:mr-[22.5rem]"
    />
  );
}
