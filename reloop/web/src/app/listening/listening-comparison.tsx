/**
 * Two openings or two versions, one beside the other, to hear them with the same voice, speed and pauses. What each one
 * says with the voice alone is written apart from what its first image adds, so an opening that needs the image is not
 * left out for how it sounds.
 */
import { useId, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "../../ui/button.tsx";
import { Label, SelectField } from "../../ui/fields.tsx";
import { SegmentedControl } from "../../ui/tabs.tsx";
import type { ListeningPlayer, Playback } from "./listening-player.ts";
import type { ListeningSide } from "./listening-side.ts";
import { endedText, START_SECONDS } from "./listening-status.ts";
import { voiceFor, voiceSettings } from "./listening-voice.ts";
import { OpeningNotes } from "./opening-notes.tsx";
import { phrasesOf, type Phrase } from "./phrases.ts";
import { useListeningPlayer, useListeningSettings, useListeningView, useVoices } from "./use-listening.ts";
import { browserVoice } from "./voice-engine.ts";
import { VoiceNotice, VoiceOptions } from "./voice-options.tsx";

const SCOPES = [
  { value: "start", label: "3 segundos" },
  { value: "opening", label: "Gancho" },
  { value: "script", label: "Guion entero" },
] as const;
type Scope = (typeof SCOPES)[number]["value"];

/** Between the end of one and the beginning of the other, in seconds. */
const BETWEEN_SIDES = 0.8;
const LETTERS = ["A", "B"] as const;
type Letter = (typeof LETTERS)[number];

interface Turns extends Pick<Playback<Phrase>, "settings" | "limit"> {
  turns: readonly { letter: Letter; phrases: readonly Phrase[] }[];
  onTurn: (letter: Letter) => void;
  onResult: (letter: Letter, result: string) => void;
}

/** Each one with the same voice, after the one before it ends and a silence. */
function playInOrder(player: ListeningPlayer<Phrase>, { turns, ...how }: Turns, wait = 0): void {
  const [turn, ...next] = turns;
  if (!turn) return;
  how.onTurn(turn.letter);
  player.play({
    phrases: turn.phrases,
    settings: how.settings,
    limit: how.limit,
    wait,
    onFinish: () => {
      how.onResult(turn.letter, endedText(player.view()));
      playInOrder(player, { turns: next, ...how }, BETWEEN_SIDES);
    },
  });
}

/** @param props at least two `sides`. `first` are the ones that open. `whole` when they are different scripts. */
export function ListeningComparison({
  sides,
  first,
  pace,
  whole = false,
  scriptId,
}: {
  sides: readonly ListeningSide[];
  first?: readonly [string, string];
  pace: number;
  whole?: boolean;
  scriptId: string;
}) {
  const id = useId();
  const player = useListeningPlayer<Phrase>();
  const view = useListeningView(player);
  const { voices } = useVoices();
  const { voiceName } = useListeningSettings();
  const [chosen, setChosen] = useState<Readonly<Record<Letter, string>>>({
    A: first?.[0] ?? sides[0]?.id ?? "",
    B: first?.[1] ?? sides[1]?.id ?? "",
  });
  const [scope, setScope] = useState<Scope>("start");
  const [heard, setHeard] = useState<Letter | null>(null);
  /** How each one ended with this voice and this scope. */
  const [results, setResults] = useState<Partial<Record<Letter, string>>>({});
  const sideOf = (letter: Letter) => sides.find((side) => side.id === chosen[letter]);
  const voice = voiceFor(voices, voiceName);

  const phrasesFor = ({ opening, rest }: ListeningSide) =>
    (scope === "script" ? [opening, ...rest] : [opening]).flatMap((text, index) => phrasesOf(String(index), text));

  function forget(): void {
    player.stop();
    setHeard(null);
    setResults({});
  }

  /** Hears one, or the two in that order. */
  function play(letters: readonly Letter[]): void {
    const settings = voiceSettings(browserVoice.view(), pace);
    if (!settings) return;
    playInOrder(player, {
      turns: letters.flatMap((letter) => {
        const side = sideOf(letter);
        return side ? [{ letter, phrases: phrasesFor(side) }] : [];
      }),
      settings,
      limit: scope === "start" ? START_SECONDS : undefined,
      onTurn: setHeard,
      onResult: (letter, result) => setResults((all) => ({ ...all, [letter]: result })),
    });
  }

  const sounding = view.status === "playing" || view.status === "starting";
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          label="Hasta dónde"
          options={whole ? SCOPES : SCOPES.slice(0, 2)}
          value={scope}
          onValueChange={(next) => {
            forget();
            setScope(next);
          }}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!voice}
          onClick={() => {
            setResults({});
            play(LETTERS);
          }}
        >
          <Play aria-hidden="true" />
          Las dos seguidas
        </Button>
        <VoiceOptions onChange={forget} />
      </div>
      <VoiceNotice />
      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {LETTERS.map((letter) => {
          const side = sideOf(letter);
          if (!side) return null;
          const active = heard === letter;
          const current = active && view.status !== "idle" ? view : null;
          const paused = current?.status === "paused";
          const speaking = active && sounding;
          const result = current?.status === "failed" ? endedText(current) : results[letter];
          const texts = scope === "script" ? [side.opening, ...side.rest] : [side.opening];
          const phrase = current && phrasesFor(side)[current.index];
          return (
            <section key={letter} aria-label={`Opción ${letter}`} className="grid min-w-0 content-start gap-2">
              <div className="flex items-center gap-2">
                <Label htmlFor={`${id}-${letter}`}>{letter}</Label>
                <SelectField
                  id={`${id}-${letter}`}
                  compact
                  className="min-w-0 flex-1"
                  options={sides.map(({ id: value, name }) => ({ value, label: name }))}
                  value={chosen[letter]}
                  onValueChange={(value) => {
                    forget();
                    setChosen({ ...chosen, [letter]: value });
                  }}
                />
              </div>
              <div className="grid gap-2 text-[17px] leading-snug [overflow-wrap:anywhere]">
                {texts.map((text, index) => (
                  <p key={index} className="m-0">
                    {phrase?.field === String(index) ? (
                      <>
                        {text.slice(0, phrase.from)}
                        <mark className="bg-primary/25 text-inherit">{text.slice(phrase.from, phrase.to)}</mark>
                        {text.slice(phrase.to)}
                      </>
                    ) : (
                      text
                    )}
                  </p>
                ))}
              </div>
              <p className="m-0 text-[13px] leading-snug text-muted-foreground">
                {side.image ? `Primera imagen · ${side.image}` : "El guion no dice qué se ve primero."}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!voice || !side.opening.trim()}
                  onClick={() => {
                    if (speaking) player.pause();
                    else if (paused) player.resume();
                    else play([letter]);
                  }}
                >
                  {speaking ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                  {speaking ? "Pausar" : paused ? "Seguir" : "Escuchar"} {letter}
                </Button>
                {current?.status === "cut" ? (
                  <Button size="sm" variant="ghost" onClick={() => player.keepGoing([])}>
                    Seguir escuchando
                  </Button>
                ) : null}
                <span role="status" className="text-[13px] text-muted-foreground">
                  {speaking ? "" : result}
                </span>
              </div>
              <OpeningNotes key={side.opening} scriptId={scriptId} letter={letter} opening={side.opening} />
            </section>
          );
        })}
      </div>
    </div>
  );
}
