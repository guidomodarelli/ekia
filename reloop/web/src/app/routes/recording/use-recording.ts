/**
 * One authoritative version for the block, supporting material and linked videos.
 * @module use-recording
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { useApi } from "../../api/api-context.tsx";
import { scriptKeys } from "../../api/queries/scripts.ts";
import { liteKeys } from "../lite/lite-queries.ts";
import {
  recordingSessionQuery,
  recordingTakesQuery,
  saveRecording,
  type RecordingCommand,
} from "./recording-queries.ts";

/**
 * Advances only on confirmation. A lost response could conceal a successful write, so recovery reads
 * the current version rather than blindly retrying a repeat or advancing a second time.
 * @param id - The script open on this device.
 * @returns Progress and commands for the reader and its panels.
 */
export function useRecording(id: string) {
  const api = useApi();
  const client = useQueryClient();
  const inFlight = useRef(false);
  const options = recordingSessionQuery(api, id);
  const mutation = useMutation({
    mutationKey: ["recording", id, "save"],
    mutationFn: ({ command, version }: { command: RecordingCommand; version: number }) =>
      saveRecording(api, id, version, command),
    onMutate: () => client.cancelQueries({ queryKey: options.queryKey }),
    onSuccess: (saved, { command }) => {
      client.setQueryData(options.queryKey, saved);
      for (const queryKey of [scriptKeys.one(id), scriptKeys.list, liteKeys.script(id), liteKeys.scripts]) {
        void client.invalidateQueries({ queryKey });
      }
      if (command.action === "video") {
        void client.invalidateQueries({
          queryKey: recordingTakesQuery(api, id).queryKey,
          refetchType: saved.videoIds.length ? "active" : "none",
        });
      }
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });
  const session = useQuery({
    ...options,
    refetchOnReconnect: !mutation.isPending,
    refetchOnWindowFocus: !mutation.isPending,
  });
  const error = session.error ?? mutation.error;
  const disabled = mutation.isPending || session.isFetching || Boolean(error);
  function send(command: RecordingCommand, afterSave?: () => void): void {
    if (disabled || inFlight.current || !session.data) return;
    inFlight.current = true;
    mutation.mutate({ command, version: session.data.version }, { onSuccess: () => afterSave?.() });
  }
  async function refresh() {
    const result = await session.refetch();
    if (result.isSuccess) {
      mutation.reset();
      void client.invalidateQueries({ queryKey: recordingTakesQuery(api, id).queryKey });
    }
  }
  return { session, send, refresh, disabled, error, saving: mutation.isPending };
}

export type RecordingControls = Pick<ReturnType<typeof useRecording>, "send" | "disabled">;
