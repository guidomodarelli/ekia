/**
 * The controls of what is being heard, under the top bar while it lasts: pause, go back to the beginning, move by
 * phrases and, when three seconds are over, keep listening or try another opening.
 */
import type { ReactNode } from "react";
import { Flag, Pause, Play, RotateCcw, SkipBack, SkipForward, X } from "lucide-react";
import { textName } from "../../comun/document-selection.ts";
import { Button, IconButton } from "../../ui/button.tsx";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../ui/popover.tsx";
import { endedText, secondsText, START_SECONDS } from "./listening-status.ts";
import { estimatedSeconds, voiceFor } from "./listening-voice.ts";
import type { Phrase } from "./phrases.ts";
import { openingsOf, screenTexts } from "./screen-phrases.ts";
import { useListeningSettings, useListeningView, useVoices } from "./use-listening.ts";
import type { ScriptListening } from "./use-script-listening.ts";
import { useSpokenHighlight } from "./use-spoken-highlight.ts";
import { VoiceNotice, VoiceOptions } from "./voice-options.tsx";

const BAR_ID = "listening-bar";
/** The button that opens it: closing the bar gives the focus back to it. */
export const LISTEN_BUTTON_ID = "listen-script";
const MAIN_CONTROL = "data-listening-main";

/** Moves the keyboard to the bar. Answers whether it is there. */
export function focusListeningBar(): boolean {
  const control = document.getElementById(BAR_ID)?.querySelector<HTMLElement>(`[${MAIN_CONTROL}]`);
  control?.focus();
  return !!control;
}

/** What can be wrong with a phrase once it is heard, and what Faro is asked to do about it. */
const PHRASE_PROBLEMS = [
  { label: "Cuesta decirla", request: "Esta frase cuesta decirla en voz alta. Proponeme una más fácil de pronunciar." },
  { label: "Suena repetida", request: "Esta frase suena repetida al escucharla. Proponeme otra que sume algo nuevo." },
  {
    label: "No deja respirar",
    request: "Esta frase no deja lugar para respirar. Proponeme una con una pausa natural.",
  },
] as const;

export interface ListeningBarProps {
  listening: ScriptListening;
  /** Asks Faro for other words for a phrase. */
  onMark: (phrase: Phrase, request: string) => void;
  /** Asks Faro for another opening, when there is only one. */
  onAskOpening: () => void;
  /** Another opening is about to be heard: it has to be on screen. */
  onShowOpenings: () => void;
}

export function ListeningBar(props: ListeningBarProps) {
  return props.listening.listened ? <OpenBar {...props} listened={props.listening.listened} /> : null;
}

function OpenBar({
  listening,
  listened,
  onMark,
  onAskOpening,
  onShowOpenings,
}: ListeningBarProps & { listened: NonNullable<ScriptListening["listened"]> }) {
  const { player, regionId, pace } = listening;
  const view = useListeningView(player);
  const settings = useListeningSettings();
  const { voices } = useVoices();
  const voice = voiceFor(voices, settings.voiceName);
  const { scope, phrases, outdated } = listened;
  const { status, index } = view;
  const idle = status === "idle";
  const sounding = status === "playing" || status === "starting";
  const phrase = idle ? undefined : phrases[index];
  useSpokenHighlight(regionId, phrase);

  const close = () => {
    listening.close();
    document.getElementById(LISTEN_BUTTON_ID)?.focus();
  };
  const again = () => {
    // a selection has no place in the new text
    if (scope !== "selection") listening.listen(scope, listened.opening);
  };
  const play = () => {
    if (sounding) player.pause();
    else if (status === "paused") player.resume();
    else if (idle) again();
    else player.restart();
  };
  const hearAnother = () => {
    const openings = openingsOf(screenTexts(regionId)).map(({ field }) => field);
    const next = openings[(openings.indexOf(listened.opening) + 1) % openings.length];
    if (!next || next === listened.opening) return onAskOpening();
    onShowOpenings();
    listening.listen("start", next);
  };
  const onlyOne = openingsOf(screenTexts(regionId)).length < 2;

  const ended = status === "cut" || status === "done";
  const opens = scope === "start" || scope === "opening";
  const name = textName("scripts", (phrase ?? phrases[0])!.field);
  const estimate = estimatedSeconds(phrases, pace);
  let detail: ReactNode = `${name} · frase ${Math.min(index + 1, phrases.length)} de ${phrases.length}`;
  if (outdated) detail = "Cambiaste el texto y se detuvo.";
  else if (ended || status === "failed") detail = endedText(view);
  const live = outdated || ended || status === "failed";
  const mainLabel = sounding ? "Pausar" : status === "paused" ? "Seguir" : "Escuchar de nuevo";

  return (
    <section
      id={BAR_ID}
      aria-label="Escuchar el guion"
      // from xl the details stay on screen at the side
      className="sticky top-[61px] z-(--layer-page-raised) mb-3 border-b border-border bg-background py-2 xl:max-w-[calc(100%-22.5rem)]"
      onKeyDown={(event) => {
        // the keys of its menus arrive here too, and they use their own Escape
        if (event.key === "Escape" && event.currentTarget.contains(event.target as Node)) close();
      }}
    >
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
        <IconButton
          {...{ [MAIN_CONTROL]: "" }}
          label={mainLabel}
          icon={sounding ? <Pause /> : <Play />}
          variant="secondary"
          size="icon-sm"
          tooltipSide="bottom"
          disabled={!voice || (outdated && scope === "selection")}
          onClick={play}
        />
        <IconButton
          label="Desde el principio"
          icon={<RotateCcw />}
          size="icon-sm"
          tooltipSide="bottom"
          disabled={idle}
          onClick={player.restart}
        />
        <IconButton
          label="Frase anterior"
          icon={<SkipBack />}
          size="icon-sm"
          tooltipSide="bottom"
          disabled={idle || index === 0}
          onClick={() => player.go(-1)}
        />
        <IconButton
          label="Frase siguiente"
          icon={<SkipForward />}
          size="icon-sm"
          tooltipSide="bottom"
          disabled={idle || index >= phrases.length - 1}
          onClick={() => player.go(1)}
        />
        <p className="m-0 min-w-0 flex-1 px-1 text-sm max-sm:order-first max-sm:basis-full">
          <span role={live ? "status" : undefined}>{detail}</span>
          {scope === "start" || live ? null : (
            <span className="text-muted-foreground"> · Estimado ≈ {secondsText(Math.round(estimate))}</span>
          )}
          {scope === "start" && !live ? (
            <span className="text-muted-foreground"> · Hasta los {START_SECONDS} segundos</span>
          ) : null}
        </p>
        <div className="ml-auto flex items-center gap-x-1">
          {phrase ? (
            <Menu onOpenChange={(open) => (open ? player.pause() : undefined)}>
              <MenuTrigger asChild>
                <IconButton label="Marcar esta frase" icon={<Flag />} size="icon-sm" tooltipSide="bottom" />
              </MenuTrigger>
              <MenuContent align="end" className="w-auto">
                {PHRASE_PROBLEMS.map(({ label, request }) => (
                  <MenuItem key={label} onSelect={() => onMark(phrase, request)}>
                    {label}
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
          ) : null}
          <VoiceOptions onChange={listening.retune} />
          <IconButton label="Cerrar" icon={<X />} size="icon-sm" tooltipSide="bottom" onClick={close} />
        </div>
      </div>
      {ended && opens ? (
        <div className="mt-1.5 flex flex-wrap gap-2">
          <Button size="sm" onClick={listening.keepGoing}>
            Seguir escuchando
          </Button>
          <Button size="sm" variant="outline" onClick={hearAnother}>
            {onlyOne ? "Pedirle otra apertura a Faro" : "Probar otra apertura"}
          </Button>
        </div>
      ) : null}
      <VoiceNotice className="mt-1.5" />
    </section>
  );
}
