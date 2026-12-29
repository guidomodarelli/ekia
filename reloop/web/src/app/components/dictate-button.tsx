/**
 * The microphone button: a tap opens it and another closes it, and pressing it dictates for as long as it is held. The
 * keyboard does the same with Enter or Space, and with ⌃ Control where the page listens to it.
 */
import { useEffect, useRef } from "react";
import { Mic, Square } from "lucide-react";
import { IconButton } from "../../ui/button.tsx";
import { DICTATION_HOLD_MS } from "../lib/dictation.ts";
import type { DictationState } from "../lib/use-dictation.ts";

export function DictateButton({
  dictation: { recording, hint, starting, toggle, stop },
  label,
  disabled,
  compact = false,
}: {
  dictation: DictationState;
  label: string;
  disabled: boolean;
  compact?: boolean;
}) {
  const timer = useRef(0);
  const held = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const letGo = () => {
    window.clearTimeout(timer.current);
    if (held.current) stop();
  };

  return (
    <IconButton
      label={recording ? "Terminar de dictar" : label}
      variant={recording ? "destructive" : compact ? "ghost" : "outline"}
      disabled={disabled || hint === "transcribing"}
      icon={recording ? <Square className="size-4" /> : <Mic className="size-4" />}
      // a long press neither scrolls the page nor opens the phone's menu
      className="touch-none select-none [-webkit-touch-callout:none]"
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        held.current = false;
        window.clearTimeout(timer.current);
        if (event.button || recording || starting) return;
        // letting go outside the button also ends it
        event.currentTarget.setPointerCapture?.(event.pointerId);
        timer.current = window.setTimeout(() => {
          held.current = true;
          void toggle(true);
        }, DICTATION_HOLD_MS);
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onClick={(event) => {
        // the click that ends a long press is not another tap; the one of the keyboard has no `detail`
        if (held.current && event.detail) return;
        void toggle();
      }}
    />
  );
}
