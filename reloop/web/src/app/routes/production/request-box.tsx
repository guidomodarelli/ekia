/** Share the existing recorder and text input with Ideas, including phone dictation. */
import { DictatedBox } from "../ideas/dictated-box.tsx";
import type { Intent } from "./intent.ts";

export function intentLabel(intent: Intent) {
  switch (intent.action) {
    case "record":
      return "Ver guiones";
    case "review":
      return "Ver pendientes";
    case "unpublished":
      return "Ver sin publicar";
    case "memory":
      return "Ver lo que recuerda";
    case "idea":
      return "Guardar idea";
    case "find":
      return "Buscar";
    case "create":
      return "Preparar pedido";
  }
}
export function RequestBox({
  value,
  onChange,
  send,
  pending,
  submit,
  blocked = false,
  autoFocus = false,
}: {
  value: string;
  onChange: (text: string) => void;
  send: string;
  pending: boolean;
  submit: () => void;
  blocked?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <DictatedBox
      value={value}
      onChange={onChange}
      sending={pending}
      blocked={blocked}
      controlKey={false}
      onSend={submit}
      autoFocus={autoFocus}
      boxClassName="min-h-26 p-4 text-base leading-relaxed md:text-lg"
      texts={{
        form: "Hacer un pedido",
        box: "Tu pedido",
        send,
        enter: "continúa",
        sending: "Guardando…",
        placeholder: {
          phone: "Dictá una idea o pedí una edición…",
          computer: "Escribí una idea, pedí un video o buscá algo que ya tenés…",
        },
        dictate: "Dictar pedido",
        notices: {
          listening: "Te escucho. Tocá el cuadrado para terminar.",
          transcribing: "Pasando tu voz a texto…",
          review: "Revisá el texto antes de seguir.",
        },
      }}
    />
  );
}
