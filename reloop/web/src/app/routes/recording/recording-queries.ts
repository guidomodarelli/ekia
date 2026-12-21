/**
 * Versioned recording actions and read-only transcript comparisons. Both devices address the same sessions.
 * @module recording-queries
 */
import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../../api/api-client.ts";
import type { RecordingCommand, recordingView } from "../../../server/storage/recording-session.ts";
import type { recordingTakes } from "../../../server/storage/recording-takes.ts";

export type RecordingSession = ReturnType<typeof recordingView>;
export type RecordingEvidence = Awaited<ReturnType<typeof recordingTakes>>;
export type { RecordingCommand };

/** A focus or a return to the script always rechecks the current version. */
export function recordingSessionQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: ["recording", id, "session"] as const,
    queryFn: ({ signal }): Promise<RecordingSession> =>
      api.call(api.rpc.api.recording[":id"].$get({ param: { id } }, { init: { signal } })),
  });
}

/**
 * Retrieves the comparisons used by both Tomas and Aprendizajes. Empty IDs never trigger a request.
 * @param api - The app's authenticated client.
 * @param id - A saved script selected by the owner.
 * @returns The query options including the evidence behind each suggested change.
 */
export function recordingTakesQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: ["recording", id, "takes"] as const,
    enabled: Boolean(id),
    queryFn: ({ signal }): Promise<RecordingEvidence> =>
      api.call(api.rpc.api.recording[":id"].takes.$get({ param: { id } }, { init: { signal } })),
  });
}

/** Send the version the person acted on. A conflict must be reconciled before sending another action. */
export function saveRecording(
  api: ApiClient,
  id: string,
  version: number,
  command: RecordingCommand,
): Promise<RecordingSession> {
  return api.call(api.rpc.api.recording[":id"].$post({ param: { id }, json: { version, ...command } }));
}
