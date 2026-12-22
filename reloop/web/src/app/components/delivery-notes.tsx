/**
 * How to say each phrase of a script (tone, volume, face): the notes Claude writes in `como_decirlo`. They stay hidden
 * until the person asks for them (Guido, 22/12/2026: they add noise next to the text), and the choice is kept in this
 * browser for Guiones, the recording by blocks and Lite.
 */
import { useState } from "react";
import { cn } from "cn";
import { Drama } from "lucide-react";
import { IconToggle, Toggle } from "../../ui/toggle.tsx";
import { readPreference, savePreference } from "../routes/lite/lite-storage.ts";
import { scriptHtml } from "../routes/preproduction/script-text.ts";

const SHOWN_KEY = "delivery_notes_shown";
const SHOWN = "yes";
const LABEL = "Cómo decirlo";

/** Whether the notes show, and how to change it: hidden unless this browser says otherwise. */
export function useDeliveryNotes(): [shown: boolean, setShown: (shown: boolean) => void] {
  const [shown, setShown] = useState(() => readPreference(SHOWN_KEY) === SHOWN);
  return [
    shown,
    (next) => {
      setShown(next);
      savePreference(SHOWN_KEY, next ? SHOWN : null);
    },
  ];
}

/**
 * The button that shows or hides the notes; the page renders it only when the script has some.
 *
 * @param props whether they show, what to do on a tap and `iconOnly` where there is no room for its text.
 * @returns the toggle.
 */
export function DeliveryToggle({
  shown,
  onChange,
  iconOnly = false,
  className,
}: {
  shown: boolean;
  onChange: (shown: boolean) => void;
  iconOnly?: boolean;
  className?: string;
}) {
  if (iconOnly)
    return (
      <IconToggle label={LABEL} icon={<Drama />} pressed={shown} onPressedChange={onChange} tooltipSide="bottom" />
    );
  return (
    <Toggle size="sm" pressed={shown} onPressedChange={onChange} className={cn("pointer-coarse:h-10", className)}>
      <Drama aria-hidden="true" />
      {LABEL}
    </Toggle>
  );
}

/** The note of one phrase, small and grey under it (nothing while hidden or without a note). */
export function DeliveryNote({
  note,
  shown,
  className,
}: {
  note: string | undefined;
  shown: boolean;
  className?: string;
}) {
  if (!shown || !note) return null;
  return (
    <p
      className={cn("m-0 mt-1 text-sm leading-snug text-muted-foreground [overflow-wrap:anywhere]", className)}
      dangerouslySetInnerHTML={{ __html: scriptHtml(note) }}
    />
  );
}
