import { TooltipProvider } from "../../web/src/ui/tooltip.tsx";
import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ProposalReview } from "../../web/src/app/history/proposal-review.tsx";
import { incomingChanges } from "../../web/src/app/history/proposal-picks.ts";
import { comparePieces } from "../../web/src/comun/document-diff.ts";

const openings = (...words: string[]) => ({
  fields: {},
  lists: { openings: words.map((text) => ({ text, extra: {} })) },
});

const ignore = () => undefined;

afterEach(cleanup);

it("permite ubicar una apertura aunque se elijan todos los cambios al combinar", () => {
  const [a, b, c] = ["Abrí la planilla vieja.", "Mirá quién escribió.", "Guardá otra copia."] as const;
  const original = openings(a, b);
  const proposal = openings(b, c, a);
  const changes = incomingChanges(comparePieces(original, proposal), original, proposal, original);
  const choices = Object.fromEntries(changes.map(({ key }) => [key, true]));
  render(
    <TooltipProvider>
      <ProposalReview
        original={original}
        proposal={proposal}
        current={original}
        late={false}
        layout="inline"
        onLayoutChange={ignore}
        onPreview={ignore}
        onDiscard={ignore}
        discarding={false}
        decided={{ choices, places: {} }}
        onDecide={ignore}
        combination={<button>Combinar</button>}
      />
    </TooltipProvider>,
  );
  expect(screen.getByRole("option", { name: "Antes de «Abrí la planilla vieja.»" })).toHaveProperty(
    "value",
    "before:0",
  );
});
