/** A player of its own for a part of the page. It stops when that part goes away. */
import { useEffect, useState, useSyncExternalStore } from "react";
import { createListeningPlayer, type ListeningPlayer, type ListeningView, type Speakable } from "./listening-player.ts";
import { listeningSettings, rememberVoicePace, type ListeningSettings } from "./listening-voice.ts";
import { browserVoice, type VoicesView } from "./voice-engine.ts";

export function useListeningPlayer<Phrase extends Speakable>(): ListeningPlayer<Phrase> {
  const [player] = useState(() =>
    createListeningPlayer<Phrase>(browserVoice, ({ name }, pace) => rememberVoicePace(name, pace)),
  );
  useEffect(() => () => player.stop(), [player]);
  return player;
}

export const useListeningView = <Phrase extends Speakable>(player: ListeningPlayer<Phrase>): ListeningView =>
  useSyncExternalStore(player.subscribe, player.view);

export const useVoices = (): VoicesView => useSyncExternalStore(browserVoice.subscribe, browserVoice.view);

export const useListeningSettings = (): ListeningSettings =>
  useSyncExternalStore(listeningSettings.subscribe, listeningSettings.view);
