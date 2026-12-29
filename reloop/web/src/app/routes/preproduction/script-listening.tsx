/** What the open script adds to listening: marking a phrase for Faro and comparing its openings. */
import { useEffect, useEffectEvent, type RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { aroundOf, placesIn, readWords, versionStamp } from "../../../comun/document-selection.ts";
import { ResponsivePanel } from "../../../ui/dialog.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { scriptKeys, type Script } from "../../api/queries/scripts.ts";
import { ListeningBar } from "../../listening/listening-bar.tsx";
import { ListeningComparison } from "../../listening/listening-comparison.tsx";
import { openingSides } from "../../listening/listening-side.ts";
import type { Phrase } from "../../listening/phrases.ts";
import { screenTexts } from "../../listening/screen-phrases.ts";
import type { ScriptListening } from "../../listening/use-script-listening.ts";
import type { useAskScriptChat } from "./script-chat.tsx";

const COMPARISON_TITLE = "Comparar aperturas";

/** The phrase as the chat needs it, in the script that is saved now. Nothing when its words changed meanwhile. */
function askedAbout(listening: ScriptListening, phrase: Phrase, script: Script) {
  const texts = screenTexts(listening.regionId);
  const text = texts.find(({ field }) => field === phrase.field)?.text;
  if (text === undefined || text !== listening.listened?.texts[phrase.field]) return null;
  const quote = text.slice(phrase.from, phrase.to);
  const words = readWords(quote);
  const around = aroundOf(readWords(text), readWords(text.slice(0, phrase.from)).length, words.length);
  const equal = texts.flatMap((shown) => placesIn(readWords(shown.text), words, around));
  const version = versionStamp("scripts", script);
  return { quote, place: { field: phrase.field, ...around, version, alone: equal.length === 1 } };
}

/**
 * The bar and the comparison of the open script. Mount it again for each script.
 *
 * @param props `settledRef` waits for what the person has just written, and `ask` sends a message to the chat.
 */
export function ScriptListeningParts({
  script,
  listening,
  comparing,
  onComparingChange,
  settledRef,
  ask,
  onAskOpening,
  onShowOpenings,
}: {
  script: Script;
  listening: ScriptListening;
  comparing: boolean;
  onComparingChange: (open: boolean) => void;
  settledRef: RefObject<(() => Promise<unknown>) | null>;
  ask: ReturnType<typeof useAskScriptChat>;
  onAskOpening: () => void;
  onShowOpenings: () => void;
}) {
  const queryClient = useQueryClient();
  const onLeave = useEffectEvent(() => listening.close());
  useEffect(() => () => onLeave(), []);

  async function mark(phrase: Phrase, request: string): Promise<void> {
    await settledRef.current?.();
    const saved = queryClient.getQueryData<Script>(scriptKeys.one(script.id)) ?? script;
    const about = askedAbout(listening, phrase, saved);
    if (!about) {
      notify.info("La frase cambió. Volvé a escucharla antes de marcarla.");
      return;
    }
    if (await ask(request, about)) notify.info("Se lo pediste a Faro. La respuesta llega al chat.");
  }

  return (
    <>
      <ListeningBar
        listening={listening}
        onMark={(phrase, request) => void mark(phrase, request)}
        onAskOpening={onAskOpening}
        onShowOpenings={onShowOpenings}
      />
      <ResponsivePanel open={comparing} onOpenChange={onComparingChange} title={COMPARISON_TITLE} desktop="wide">
        {comparing ? (
          <ListeningComparison
            sides={openingSides({ ...script }, listening.pace)}
            pace={listening.pace}
            scriptId={script.id}
          />
        ) : null}
      </ResponsivePanel>
    </>
  );
}
