/** The voice, the speed and the pauses of what is heard, and what the person has to know about that voice. */
import { useId } from "react";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "cn";
import { IconButton } from "../../ui/button.tsx";
import { Label, SelectField } from "../../ui/fields.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover.tsx";
import { listeningSettings, PAUSES, SPEEDS, voiceFor, voiceLabel, voiceNotice } from "./listening-voice.ts";
import { useListeningSettings, useVoices } from "./use-listening.ts";

/** Which voice it is, or why there is none. */
export function VoiceNotice({ className }: { className?: string }) {
  const voices = useVoices();
  const { voiceName } = useListeningSettings();
  const { text, warning } = voiceNotice(voices, voiceFor(voices.voices, voiceName));
  return (
    <p
      role="status"
      className={cn("m-0 text-[13px] leading-snug", warning ? "text-foreground" : "text-muted-foreground", className)}
    >
      {text}
    </p>
  );
}

/** @param props `onChange` runs after a choice, so what is being heard takes it. */
export function VoiceOptions({ onChange }: { onChange?: () => void }) {
  const id = useId();
  const { voices } = useVoices();
  const settings = useListeningSettings();
  const voice = voiceFor(voices, settings.voiceName);
  const change = (next: Parameters<typeof listeningSettings.change>[0]) => {
    listeningSettings.change(next);
    onChange?.();
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton label="Voz, velocidad y pausas" icon={<SlidersHorizontal />} size="icon-sm" />
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Voz, velocidad y pausas">
        <Label htmlFor={`${id}-voice`}>Voz</Label>
        <SelectField
          id={`${id}-voice`}
          compact
          disabled={!voice}
          options={
            voice
              ? voices.map((one) => ({ value: one.name, label: voiceLabel(one) }))
              : [{ value: "", label: "Sin voz en español" }]
          }
          value={voice?.name ?? ""}
          onValueChange={(voiceName) => change({ voiceName })}
        />
        <Label htmlFor={`${id}-speed`}>Velocidad</Label>
        <SelectField
          id={`${id}-speed`}
          compact
          options={SPEEDS}
          value={settings.speed}
          onValueChange={(speed) => change({ speed })}
        />
        <Label htmlFor={`${id}-pause`}>Pausas entre frases</Label>
        <SelectField
          id={`${id}-pause`}
          compact
          options={PAUSES}
          value={settings.pause}
          onValueChange={(pause) => change({ pause })}
        />
      </PopoverContent>
    </Popover>
  );
}
