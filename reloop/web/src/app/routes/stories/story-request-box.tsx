/**
 * «Pedile ideas a Claude»: the person writes what the stories are about (optional) and which group they are for (optional).
 * The button copies the request for Claude's chat (`storiesRequest`); Claude saves the sequences with `tools/stories.py`
 * and they show up on the page by itself. As a plain form, no card.
 */
import { useState } from "react";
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
 * @param props whether Reloop is on, what happens when the person asks (it answers whether the request was copied: the
 *   topic stays when it was not) and the notice under the form while Claude is expected to answer.
 * @returns the form.
 */
export function StoryRequestBox({
  online,
  notice,
  onAsk,
}: {
  online: boolean;
  notice: string;
  onAsk: (ask: StoriesAsk) => Promise<boolean>;
}) {
  const [topic, setTopic] = useState("");
  const [purpose, setPurpose] = useState("");

  async function ask(): Promise<void> {
    const copied = await onAsk({ topic: topic.trim(), purpose });
    if (copied) setTopic("");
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
        <Button type="submit" disabled={!online}>
          Copiar el pedido para Claude
        </Button>
      </div>
      {notice ? (
        <p role="status" className="mt-3 text-[13.5px] leading-snug text-muted-foreground">
          {notice}
        </p>
      ) : null}
    </form>
  );
}
