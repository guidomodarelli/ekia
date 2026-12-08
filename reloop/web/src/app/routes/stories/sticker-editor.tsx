/**
 * The sticker of one screen: its kind (the app's own: encuesta, caja de preguntas, que respondan la historia, enlace), its
 * text (the question, the word or the button's text) and, for a poll, its 2 to 4 answers. What the person writes stays on
 * screen as it is; it only goes to the story when it is complete (`stickerGap`), because Reloop refuses a half-made
 * sticker and that would take the whole save with it. While it is not complete, a line says what is missing.
 */
import { useEffect, useEffectEvent, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { ChoiceMenu } from "../../../ui/choice-menu.tsx";
import { AutoGrowTextarea } from "../../../ui/fields.tsx";
import {
  MAX_POLL_OPTIONS,
  MAX_STICKER_OPTION_LENGTH,
  MAX_STICKER_PROMPT_LENGTH,
  MIN_POLL_OPTIONS,
  STICKER_TYPES,
} from "../../../server/storage/stories-limits.ts";
import type { Sticker } from "../../api/queries/stories.ts";
import { stickerGap, stickerWithType } from "./stories-model.ts";

const NO_STICKER = { value: "", label: STICKER_TYPES.none } as const;
const STICKER_GROUP = [
  {
    heading: "Stickers",
    options: (["poll", "question", "reply", "link"] as const).map((type) => ({
      value: type,
      label: STICKER_TYPES[type],
    })),
  },
];
/** What the box of the sticker's text is called, by kind. */
const PROMPT_LABELS = {
  poll: "Pregunta de la encuesta",
  question: "Pregunta de la caja de preguntas",
  reply: "Palabra o pregunta para que respondan",
  link: "Texto del botón del enlace",
} as const;
const PROMPT_PLACEHOLDERS = {
  poll: "La pregunta de la encuesta",
  question: "Lo que le preguntás a quien te mira",
  reply: "La palabra o la pregunta",
  link: "Lo que dice el botón",
} as const;

/**
 * The editor.
 *
 * @param props the screen's place (it names every box), the sticker as the story has it, whether Reloop is on, and what
 *   to do with a sticker that is complete (`onCommit`: it saves) and what to tell when what is written is left half-made
 *   (`onIncomplete`, `true` while it is, `false` when it is complete, taken off or the screen goes: the page asks before
 *   it leaves with it).
 * @returns the sticker's controls.
 */
export function StickerEditor({
  position,
  sticker,
  online,
  onCommit,
  onIncomplete,
}: {
  position: number;
  sticker: Sticker;
  online: boolean;
  onCommit: (sticker: Sticker) => void;
  onIncomplete: (incomplete: boolean) => void;
}) {
  const [written, setWritten] = useState(sticker);
  const [seen, setSeen] = useState(JSON.stringify(sticker));
  // what the story has now replaces what is on screen (a saved version, a refresh), but never while it is the same
  if (seen !== JSON.stringify(sticker)) {
    setSeen(JSON.stringify(sticker));
    setWritten(sticker);
  }
  const gap = stickerGap(written);
  const reportIncomplete = useEffectEvent(onIncomplete);
  const incomplete = gap !== null;
  useEffect(() => {
    reportIncomplete(incomplete);
    return () => reportIncomplete(false);
  }, [incomplete]);

  /** Shows the sticker and, when it is complete and different from the story's, sends it. */
  function update(next: Sticker, save: boolean): void {
    setWritten(next);
    if (save && !stickerGap(next) && JSON.stringify(next) !== JSON.stringify(sticker))
      onCommit({ ...next, options: next.options.map((option) => option.trim()).filter((option) => option) });
  }
  function setOption(index: number, text: string): void {
    setWritten({ ...written, options: written.options.map((option, place) => (place === index ? text : option)) });
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ChoiceMenu
        question={`Sticker`}
        size="sm"
        value={written.type === "none" ? "" : written.type}
        disabled={!online}
        noAnswer={NO_STICKER}
        groups={STICKER_GROUP}
        onValueChange={(type) => update(stickerWithType(written, type || "none"), true)}
        className="w-fit"
      />
      {written.type === "none" ? null : (
        <div className="flex min-w-0 flex-col gap-2 pl-3">
          <AutoGrowTextarea
            rows={1}
            aria-label={`${PROMPT_LABELS[written.type]} de la pantalla ${position}`}
            placeholder={PROMPT_PLACEHOLDERS[written.type]}
            maxLength={MAX_STICKER_PROMPT_LENGTH}
            value={written.prompt}
            disabled={!online}
            onChange={(event) => setWritten({ ...written, prompt: event.currentTarget.value })}
            onBlur={() => update(written, true)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            className="min-h-9 max-h-[40svh] py-1.5 text-[15.5px] leading-snug w-full"
          />
          {written.type === "poll" ? (
            <ul
              aria-label={`Opciones de la encuesta de la pantalla ${position}`}
              className="m-0 flex list-none flex-col gap-2 p-0"
            >
              {written.options.map((option, index) => (
                // the options have no id: a place is what names each one
                <li key={index} className="flex min-w-0 items-center gap-2">
                  <AutoGrowTextarea
                    rows={1}
                    aria-label={`Opción ${index + 1} de la pantalla ${position}`}
                    placeholder={`Opción ${index + 1}`}
                    maxLength={MAX_STICKER_OPTION_LENGTH}
                    value={option}
                    disabled={!online}
                    onChange={(event) => setOption(index, event.currentTarget.value)}
                    onBlur={() => update(written, true)}
                    className="min-h-9 max-h-[40svh] py-1.5 text-[15.5px] leading-snug min-w-0 flex-1"
                  />
                  <IconButton
                    label={`Quitar la opción ${index + 1} de la pantalla ${position}`}
                    size="icon-sm"
                    icon={<X className="size-4" />}
                    disabled={!online || written.options.length <= MIN_POLL_OPTIONS}
                    onClick={() =>
                      update({ ...written, options: written.options.filter((_, place) => place !== index) }, true)
                    }
                  />
                </li>
              ))}
            </ul>
          ) : null}
          {written.type === "poll" && written.options.length < MAX_POLL_OPTIONS ? (
            <Button
              variant="outline"
              size="xs"
              className="w-fit"
              disabled={!online}
              onClick={() => update({ ...written, options: [...written.options, ""] }, false)}
            >
              <Plus aria-hidden />
              Sumar una opción
            </Button>
          ) : null}
          {gap ? (
            <p role="status" className="m-0 text-[13px] text-muted-foreground">
              {gap}: hasta que esté completo no se guarda.
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
