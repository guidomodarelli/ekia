/**
 * What is being heard of the open script. It reads the words that are on the page and stops as soon as they change, so
 * nobody hears a text that is not there any more. Listening never changes the script.
 */
import { useEffect, useEffectEvent, useState } from "react";
import type { SelectedPlace } from "../../comun/document-selection.ts";
import { notify } from "../../ui/toaster.tsx";
import type { ListeningPlayer } from "./listening-player.ts";
import { START_SECONDS } from "./listening-status.ts";
import { voiceSettings } from "./listening-voice.ts";
import { phrasesOf, type Phrase } from "./phrases.ts";
import { afterOpening, openingsOf, screenTexts, selectedPhrases, type ScreenText } from "./screen-phrases.ts";
import { useListeningPlayer, useVoices } from "./use-listening.ts";
import { browserVoice } from "./voice-engine.ts";

export type ListeningScope = "start" | "opening" | "script" | "selection";

interface Listened {
  scope: ListeningScope;
  /** The opening it begins with. */
  opening: string;
  phrases: readonly Phrase[];
  /** The words of each text it reads, as they were. */
  texts: Readonly<Record<string, string>>;
  /** They changed on the page: it stopped. */
  outdated: boolean;
}

export interface ScriptListening {
  regionId: string;
  player: ListeningPlayer<Phrase>;
  /** Words per second of the person. */
  pace: number;
  listened: Listened | null;
  listen: (scope: Exclude<ListeningScope, "selection">, opening?: string) => void;
  listenSelection: (selected: { quote: string; place?: SelectedPlace | undefined }) => void;
  /** After three seconds or the opening: the rest of the script. */
  keepGoing: () => void;
  /** Another voice, speed or pause. */
  retune: () => void;
  close: () => void;
}

const wordsOf = (texts: readonly ScreenText[]) => Object.fromEntries(texts.map(({ field, text }) => [field, text]));
const phrasesIn = (texts: readonly ScreenText[]) => texts.flatMap(({ field, text }) => phrasesOf(field, text));

export function useScriptListening(regionId: string, pace: number): ScriptListening {
  const player = useListeningPlayer<Phrase>();
  // looks for the voices before they are needed: a browser may take a moment, and an iPhone only speaks inside the tap
  useVoices();
  const [listened, setListened] = useState<Listened | null>(null);

  function start(next: Omit<Listened, "outdated">): void {
    setListened({ ...next, outdated: false });
    const settings = voiceSettings(browserVoice.view(), pace);
    if (settings)
      player.play({
        phrases: next.phrases,
        settings,
        ...(next.scope === "start" ? { limit: START_SECONDS } : {}),
      });
    else player.stop();
  }

  function listen(scope: Exclude<ListeningScope, "selection">, wanted?: string): void {
    const all = screenTexts(regionId);
    const openings = openingsOf(all);
    const opening = openings.find(({ field }) => field === wanted) ?? openings[0];
    const texts = [...(opening ? [opening] : []), ...(scope === "script" ? afterOpening(all) : [])];
    const phrases = phrasesIn(texts);
    if (!phrases.length) {
      notify.info(scope === "script" ? "El guion todavía no tiene texto." : "Escribí el gancho para escucharlo.");
      return;
    }
    start({ scope, opening: opening?.field ?? "", phrases, texts: wordsOf(texts) });
  }

  function listenSelection(selected: { quote: string; place?: SelectedPlace | undefined }): void {
    const phrases = selectedPhrases(regionId, selected);
    if (!phrases?.length) {
      notify.info("Volvé a elegir el texto para escucharlo.");
      return;
    }
    const fields = new Set(phrases.map(({ field }) => field));
    const texts = screenTexts(regionId).filter(({ field }) => fields.has(field));
    start({ scope: "selection", opening: "", phrases, texts: wordsOf(texts) });
  }

  function keepGoing(): void {
    if (!listened) return;
    const rest = afterOpening(screenTexts(regionId));
    const more = phrasesIn(rest);
    setListened({
      ...listened,
      scope: "script",
      phrases: [...listened.phrases, ...more],
      texts: { ...listened.texts, ...wordsOf(rest) },
    });
    player.keepGoing(more);
  }

  const onPageChange = useEffectEvent(() => {
    if (!listened || listened.outdated) return;
    const now = wordsOf(screenTexts(regionId));
    if (Object.entries(listened.texts).every(([field, text]) => now[field] === text)) return;
    player.stop();
    setListened({ ...listened, outdated: true });
  });
  const listening = listened !== null;
  useEffect(() => {
    if (!listening) return;
    const observer = new MutationObserver(() => onPageChange());
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [listening]);

  return {
    regionId,
    player,
    pace,
    listened,
    listen,
    listenSelection,
    keepGoing,
    retune: () => {
      const settings = voiceSettings(browserVoice.view(), pace);
      if (settings) player.change(settings);
    },
    close: () => {
      player.stop();
      setListened(null);
    },
  };
}
