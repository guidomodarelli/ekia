/**
 * «Pedile una serie a Claude»: the person writes what the series is about, how many episodes it has and, if they want a
 * calendar, the day of the first one. The button copies the request for Claude's chat (`seriesRequest`); Claude saves
 * the series with `tools/series.py` and it shows up on the page by itself. As a plain form, no card.
 */
import { useId, useState } from "react";
import { Button } from "../../../ui/button.tsx";
import { AutoGrowTextarea, Label, TextInput } from "../../../ui/fields.tsx";
import { EPISODE_COUNTS } from "./series-model.ts";

/** What the person asked for. */
export interface SeriesAsk {
  topic: string;
  count: number;
  startDate: string;
}

/** The count as the box holds it: only digits, never above what fits ("" while the person is typing). */
function cleanCount(text: string): string {
  const digits = text.replace(/\D/g, "").slice(0, 4);
  return digits && Number(digits) > EPISODE_COUNTS.max ? String(EPISODE_COUNTS.max) : digits;
}

/**
 * The form.
 *
 * @param props whether Reloop is on, what happens when the person asks (it answers whether the request was copied: the
 *   topic stays when it was not), and the notice under the form while Claude is expected to answer.
 * @returns the form.
 */
export function SeriesRequestBox({
  online,
  notice,
  onAsk,
}: {
  online: boolean;
  notice: string;
  onAsk: (ask: SeriesAsk) => Promise<boolean>;
}) {
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(String(EPISODE_COUNTS.default));
  const [startDate, setStartDate] = useState("");
  const countId = useId();
  const dateId = useId();
  const ready = !!topic.trim() && !!Number(count);

  async function ask(): Promise<void> {
    if (!ready) return;
    const copied = await onAsk({ topic: topic.trim(), count: Number(count), startDate });
    if (copied) setTopic("");
  }

  return (
    <form
      aria-label="Pedile una serie a Claude"
      className="mt-8"
      onSubmit={(event) => {
        event.preventDefault();
        void ask();
      }}
    >
      <h2 className="text-[17px] font-medium">Pedile una serie a Claude</h2>
      <AutoGrowTextarea
        aria-label="De qué va la serie"
        rows={2}
        placeholder="De qué va: por ejemplo, una objeción de tus clientes por episodio, un error común o un paso de un proceso…"
        value={topic}
        disabled={!online}
        onChange={(event) => setTopic(event.currentTarget.value)}
        className="mt-3 min-h-16 w-full"
      />
      <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={countId} className="text-[13px] text-muted-foreground">
            Cuántos episodios
          </Label>
          <TextInput
            id={countId}
            type="number"
            inputMode="numeric"
            min={EPISODE_COUNTS.min}
            max={EPISODE_COUNTS.max}
            value={count}
            disabled={!online}
            onChange={(event) => setCount(cleanCount(event.currentTarget.value))}
            onBlur={() => setCount((current) => current || String(EPISODE_COUNTS.default))}
            className="w-24"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={dateId} className="text-[13px] text-muted-foreground">
            Primer día (opcional)
          </Label>
          <TextInput
            id={dateId}
            type="date"
            value={startDate}
            disabled={!online}
            onChange={(event) => setStartDate(event.currentTarget.value)}
            className="w-[10.5rem]"
          />
        </div>
        <Button type="submit" disabled={!online || !ready}>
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
