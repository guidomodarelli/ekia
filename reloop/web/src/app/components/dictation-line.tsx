/** What the dictation is doing, over its box: for how long, where the audio goes and how to throw it away. */
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "../../ui/button.tsx";
import { dictationDestination } from "../lib/dictation.ts";
import type { DictationState } from "../lib/use-dictation.ts";

const ASKING = "Permití el micrófono para empezar.";

function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, []);
  // not in the live region: a screen reader would say every second
  return (
    <span role="timer" aria-label="Tiempo dictado" className="tabular-nums">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

export function DictationLine({
  dictation: { recording, hint, starting, cancel },
  notice,
  onCancel,
}: {
  dictation: DictationState;
  notice: string;
  onCancel: () => void;
}) {
  const going = starting || hint !== null;
  const text = starting ? ASKING : notice;
  if (!going && !text) return null;
  return (
    <div className="mb-2 text-[13.5px] leading-snug text-muted-foreground">
      <div className="flex items-center gap-2">
        <p role="status" className="min-w-0">
          {text}
        </p>
        {recording ? <Elapsed /> : null}
        {going ? (
          <Button
            variant="outline"
            size="sm"
            className="ml-auto shrink-0"
            onClick={() => {
              cancel();
              onCancel();
            }}
          >
            <X aria-hidden />
            Cancelar
          </Button>
        ) : null}
      </div>
      {going ? <p className="mt-1 text-xs">{dictationDestination()}</p> : null}
    </div>
  );
}
