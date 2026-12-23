/**
 * «Pedile ideas a Claude»: the person writes what the stories are about (optional) and which group they are for (optional).
 * The button sends the request to Claude (`storiesRequest`); the page shows its proposals, takes the answer and shows the
 * stories when they are saved. As a plain form, no card.
 */
import { useState } from "react";
import { Send } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { ChoiceMenu } from "../../../ui/choice-menu.tsx";
import { AutoGrowTextarea } from "../../../ui/fields.tsx";
import { STORY_PURPOSES } from "../../../server/storage/stories-limits.ts";

/** What the person asked for. */
export interface StoriesAsk {
  topic: string;
  purpose: string;
}

const NO_PURPOSE = { value: "", label: "Lo que veas" } as const;
const PURPOSE_GROUPS = [
  {
    heading: "Grupo",
    options: Object.entries(STORY_PURPOSES).map(([value, label]) => ({ value, label })),
  },
];

/**
 * The form.
 *
 * @param props whether Reloop is on, whether a request is on its way and what happens when the person asks (it answers
 *   whether Reloop took the request: the topic stays when it did not).
 * @returns the form.
 */
export function StoryRequestBox({
  online,
  sending,
  onAsk,
}: {
  online: boolean;
  sending: boolean;
  onAsk: (ask: StoriesAsk) => Promise<boolean>;
}) {
  const [topic, setTopic] = useState("");
  const [purpose, setPurpose] = useState("");

  async function ask(): Promise<void> {
    if (sending) return;
    const sent = topic;
    if (await onAsk({ topic: topic.trim(), purpose })) setTopic((current) => (current === sent ? "" : current)); // what was written meanwhile is another request
  }

  return (
    <form
      aria-label="Pedile ideas a Claude"
      className="mt-8"
      onSubmit={(event) => {
        event.preventDefault();
        void ask();
      }}
    >
      <h2 className="text-[17px] font-medium">Pedile ideas a Claude</h2>
      <AutoGrowTextarea
        aria-label="¿Sobre qué?"
        rows={2}
        placeholder="¿Sobre qué? (opcional) Por ejemplo, tu día a día, una pregunta de tus clientes o algo que vendés…"
        value={topic}
        disabled={!online}
        onChange={(event) => setTopic(event.currentTarget.value)}
        className="mt-3 min-h-16 w-full"
      />
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-3">
        <ChoiceMenu
          question="Grupo"
          value={purpose}
          noAnswer={NO_PURPOSE}
          groups={PURPOSE_GROUPS}
          disabled={!online}
          onValueChange={setPurpose}
        />
        <Button type="submit" disabled={!online || sending}>
          <Send aria-hidden="true" />
          Pedírselas a Claude
        </Button>
      </div>
    </form>
  );
}
