/**
 * «Cuánto dura»: the composer's duration range and, right at it, a popover (Guido, 30/11/2026: «un pop-up que esté más
 * cerca del botón») with a bar from 15 s to 90 s and the word range at the person's rate. An older, longer
 * script stretches the bar. Free duration keeps every preset one tap away and suspends the word estimate. It opens above the
 * button (the button sits at the bottom of the page) without dimming the page, the bar gets the focus, and tapping
 * outside or Escape closes it (the focus goes back to the button): a popover needs no «Listo».
 */
import { useState } from "react";
import { Button } from "../../../ui/button.tsx";
import { Slider, Switch } from "../../../ui/fields.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover.tsx";
import {
  DEFAULT_SECONDS,
  FREE_DURATION,
  MAX_SECONDS,
  MIN_SECONDS,
  RULER_TICK_SECONDS,
} from "./preproduction-constants.ts";
import { durationRange, wordRange } from "./script-text.ts";

/** The thumb's width (ReUI's `size-3`): the ticks line up with its center, as Radix places it. */
const THUMB_PX = 12;
/** Its accessible name, the button's and the popover's. */
const LABEL = "Cuánto dura el video";

/**
 * The button and its popover.
 *
 * @param props the chosen seconds, the person's rate and how to change them.
 * @returns the button (the popover floats from it).
 */
export function LengthPicker({
  seconds,
  wordsPerSecond,
  onChange,
}: {
  seconds: number;
  wordsPerSecond: number;
  onChange: (seconds: number) => void;
}) {
  const [previousTarget, setPreviousTarget] = useState(DEFAULT_SECONDS);
  const range = durationRange(seconds);
  const words = range && wordRange(range, wordsPerSecond);
  const free = !range;
  const description = range
    ? `${seconds} segundos de referencia, de ${range.minimum} a ${range.maximum} segundos`
    : "Duración libre";
  const target = free ? previousTarget : seconds;
  const min = Math.min(MIN_SECONDS, target);
  const max = Math.max(MAX_SECONDS, target);
  const position = (value: number) =>
    `calc(${THUMB_PX / 2}px + (100% - ${THUMB_PX}px) * ${((value - min) / (max - min)).toFixed(4)})`;
  const ticks: number[] = [];
  for (let value = Math.ceil(min / RULER_TICK_SECONDS) * RULER_TICK_SECONDS; value <= max; value += RULER_TICK_SECONDS)
    ticks.push(value);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="lg"
          className="shrink-0"
          title={LABEL}
          aria-label={LABEL}
          aria-description={description}
        >
          {range?.label ?? "Libre"}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        aria-label={LABEL}
        className="w-[min(420px,calc(100vw-24px))] gap-0 px-5 pt-4 pb-3"
      >
        <p className="m-0 text-xs font-medium text-muted-foreground">
          {free ? "Cuánto dura" : `${seconds} s de referencia`}
        </p>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
          <p className="m-0 text-[28px] leading-none font-semibold tracking-tight tabular-nums">
            {range?.label ?? "Libre"}
          </p>
          <span className="text-sm text-muted-foreground">
            {words ? `≈ ${words.minimum}–${words.maximum} palabras a tu ritmo` : "Lo que pida la idea"}
          </span>
        </div>
        <div className="relative mt-2">
          <Slider
            label="Cuántos segundos dura el video"
            min={min}
            max={max}
            step={1}
            value={target}
            valueText={description}
            disabled={free}
            className="h-8"
            onValueChange={onChange}
          />
          {/* each mark sets its value with one tap (Guido, 30/11/2026: «puedo apretar en 60 segundos y la barrita se
              mueve sola ahí»): under its point of the bar as before, its touch area (44 × 32 px) around the text without
              moving it, and the current one in the strong text color */}
          {/* the row is as tall as the touch area (inside the popover, so its body never scrolls) and the buttons sit
              in it without a vertical translate: the shared Button's press nudge (`active:translate-y-px`) would replace it */}
          <div className="relative -mt-[7px] h-8">
            {ticks.map((value) => (
              <Button
                key={value}
                variant="ghost"
                size="xs"
                aria-label={`${value} segundos`}
                aria-pressed={value === seconds}
                className="absolute top-0 h-8 w-11 -translate-x-1/2 px-0 text-[11px] font-medium whitespace-nowrap text-muted-foreground aria-pressed:text-foreground"
                style={{ left: position(value) }}
                onClick={() => onChange(value)}
              >
                {value} s
              </Button>
            ))}
          </div>
        </div>
        <Switch
          label="Duración libre"
          className="mt-2 py-1.5"
          checked={free}
          onCheckedChange={(checked) => {
            if (checked) setPreviousTarget(seconds);
            onChange(checked ? FREE_DURATION : previousTarget);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
