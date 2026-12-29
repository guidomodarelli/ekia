/** The chat about the open script. Talking does not change the script or make a version. */
import { useEffect, type RefObject } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { providerOf } from "../../../comun/assistant-provider.ts";
import { newContentId } from "../../../comun/content-id.ts";
import type { ChatMessage, ChatMessageDraft } from "../../../comun/document-chat.ts";
import type { RevisionContent } from "../../../comun/revisions.ts";
import { notify } from "../../../ui/toaster.tsx";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import { useApi } from "../../api/api-context.tsx";
import { scriptChatKey, scriptChatQuery } from "../../api/queries/document-chat.ts";
import type { ProposalRequest } from "../../history/creative-paths.tsx";
import { historyKeys } from "../../history/history-queries.ts";
import { activeThread, readDraft } from "../../document-chat/chat-draft.ts";
import { CHAT_TEXTS, DocumentChat, type ChatProposals } from "../../document-chat/document-chat.tsx";
import type { Selected } from "../../document-chat/selection-place.ts";
import type { TimeLimit } from "../../document-chat/protected-texts.tsx";
import { SCRIPT_SECTION_ID } from "./script-editor.tsx";

/**
 * Asks Faro in the chat of the script for another take on a proposal, or for other words for a phrase. Answers whether it
 * was sent.
 */
export function useAskScriptChat(id: string | null) {
  const api = useApi();
  const queryClient = useQueryClient();
  const response = useAttentiveResponse();
  return async (
    text: string,
    source: ProposalRequest | Pick<ChatMessageDraft, "quote" | "place">,
  ): Promise<boolean> => {
    if (!id || !response) {
      notify.error(CHAT_TEXTS.unknown);
      return false;
    }
    try {
      const messagesBefore = await queryClient.ensureQueryData(scriptChatQuery(api, id));
      const json = {
        ...activeThread(readDraft({ kind: "scripts", id }), messagesBefore),
        id: newContentId(),
        text,
        mode: "explore" as const,
        ...source,
        provider: providerOf(response),
      };
      const { messages } = await api.call(api.rpc.api.preproduction.scripts[":id"].chat.$post({ param: { id }, json }));
      await queryClient.cancelQueries({ queryKey: scriptChatKey(id) });
      queryClient.setQueryData(scriptChatKey(id), messages);
      return true;
    } catch (sendError) {
      notify.error(`No se pudo mandar el mensaje: ${reasonForPerson(sendError)}`);
      return false;
    }
  };
}

export function ScriptChat({
  id,
  title,
  version,
  stamp,
  content,
  limit,
  proposals,
  settledRef,
  onListen,
}: {
  id: string;
  title: string;
  version: string;
  stamp: string;
  content: RevisionContent;
  limit: TimeLimit | undefined;
  proposals: ChatProposals;
  /** Waits for what the person has just written in the script. */
  settledRef: RefObject<(() => Promise<unknown>) | null>;
  onListen?: ((selected: Selected) => void) | undefined;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const conversation = useQuery(scriptChatQuery(api, id));
  const route = api.rpc.api.preproduction.scripts[":id"].chat;
  const param = { id };

  const lastProposal = conversation.data?.filter(({ proposal }) => proposal).at(-1)?.proposal;
  useEffect(() => {
    if (lastProposal) void queryClient.invalidateQueries({ queryKey: historyKeys.list({ kind: "scripts", id }) });
  }, [queryClient, id, lastProposal]);

  /** The words that were selected have to be in the script Reloop has: a tap on a button may not leave the line. */
  async function saved(): Promise<void> {
    const line = document.activeElement;
    // a button keeps the keyboard where it was
    if (
      line instanceof HTMLElement &&
      !(line instanceof HTMLButtonElement) &&
      document.getElementById(SCRIPT_SECTION_ID)?.contains(line)
    )
      line.blur();
    await settledRef.current?.();
  }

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
      openText={{ stamp }}
      content={content}
      limit={limit}
      proposals={proposals}
      messages={conversation.data}
      loadError={conversation.error}
      controlKey
      onListen={onListen}
      boxId="script-chat-message"
      actions={{
        send: async (json) => {
          await saved();
          await changed(api.call(route.$post({ param, json })));
        },
        settled: saved,
        cancel: (thread) => changed(api.call(route.cancel.$post({ param, query: thread ? { thread } : {} }))),
        askAgain: (provider, thread) =>
          changed(api.call(route.retry.$post({ param, query: thread ? { thread } : {}, json: { provider } }))),
        refresh: () => void conversation.refetch(),
      }}
      className="xl:mr-[calc(var(--summary-width)+var(--summary-gap))]"
    />
  );
}
