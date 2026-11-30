/**
 * The one box to write a new idea, as it comes: typed or dictated (the shared {@link DictatedBox}). It is saved as it is
 * (raw) and Claude atento organizes it: a title, more detail and tags.
 */
import { DictatedBox, type DictatedBoxTexts } from "./dictated-box.tsx";

const NEW_IDEA_TEXTS: DictatedBoxTexts = {
  form: "Nueva idea",
  box: "Tu idea",
  placeholder: { phone: "Contá tu idea o tocá el micrófono", computer: "Contá tu idea, o mantené ⌃ Control y decila" },
  dictate: "Dictar la idea",
  send: "Guardar idea",
  enter: "guarda",
  sending: "Guardando…",
  // what the notice above the box says while the dictation listens, transcribes and after it (as in Guiones)
  notices: {
    listening: "Contá tu idea. Cuando termines, tocá el cuadrado.",
    holding: "Contá tu idea. Soltá ⌃ Control cuando termines.",
    transcribing: "Pasando a texto…",
    review: "Revisá la idea y guardala: Claude le pone título y etiquetas.",
  },
};

/**
 * The box.
 *
 * @param props what it has and how to change it, whether it is saving, what to do to save (the page sends the raw
 *   idea and empties the box when Reloop took it) and whether ⌃ Control dictates into it (not while the conversation
 *   with Claude is open: that box takes it).
 * @returns the form «Nueva idea».
 */
export function NewIdeaBox({
  value,
  onChange,
  saving,
  onSave,
  controlKey,
}: {
  value: string;
  onChange: (value: string) => void;
  saving: boolean;
  onSave: () => void;
  controlKey: boolean;
}) {
  return (
    <DictatedBox
      value={value}
      onChange={onChange}
      sending={saving}
      onSend={onSave}
      texts={NEW_IDEA_TEXTS}
      controlKey={controlKey}
      className="mt-8"
      boxClassName="max-h-[50svh] min-h-[4.5rem]"
    />
  );
}
