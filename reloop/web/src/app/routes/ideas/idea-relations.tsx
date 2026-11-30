/**
 * What an idea's row says of the other ideas (no card: lines of text under the detail).
 *
 * - {@link IdeaRelationLines}: «Variante de …», «Variantes: …» and «Relacionada con: …», each idea as a link that takes
 *   the person to it, with a ✕ to remove that relation by hand.
 * - {@link IdeaMergeNotes}: what Claude merged into this idea (the person said the same idea with something more): the
 *   note of what was added and, folded, the person's words, so they never think it was lost.
 */
import { GitBranch, Link2, Sparkles, X } from "lucide-react";
import type { ReactNode } from "react";
import { Button, IconButton } from "../../../ui/button.tsx";
import type { Idea } from "../../api/queries/ideas.ts";
import { formatIdeaDate, ideaName, type IdeaRelations } from "./ideas-model.ts";

/**
 * The relations of the idea, one line per kind (nothing when it has none).
 *
 * @param props its relations, how to go to another idea and how to remove a relation.
 * @returns the lines.
 */
export function IdeaRelationLines({
  relations,
  onGoTo,
  onUnlink,
}: {
  relations: IdeaRelations;
  onGoTo: (id: string) => void;
  onUnlink: (other: Idea) => void;
}) {
  const { mother, variants, related } = relations;
  if (!mother && !variants.length && !related.length) return null;
  const linked = (others: Idea[]) =>
    others.map((other) => (
      <span key={other.id} className="inline-flex max-w-full items-center">
        <Button
          variant="link"
          size="sm"
          className="h-auto min-w-0 shrink px-0 text-left text-[13px] whitespace-normal [overflow-wrap:anywhere]"
          onClick={() => onGoTo(other.id)}
        >
          {ideaName(other)}
        </Button>
        <IconButton
          label={`Quitar la relación con «${ideaName(other)}»`}
          size="icon-xs"
          icon={<X className="size-3" />}
          onClick={() => onUnlink(other)}
        />
      </span>
    ));
  return (
    <div className="mt-2 flex flex-col gap-0.5 text-[13px] text-muted-foreground">
      {mother ? <RelationLine icon={<GitBranch />} label="Variante de" others={linked([mother])} /> : null}
      {variants.length ? <RelationLine icon={<GitBranch />} label="Variantes:" others={linked(variants)} /> : null}
      {related.length ? <RelationLine icon={<Link2 />} label="Relacionada con:" others={linked(related)} /> : null}
    </div>
  );
}

function RelationLine({ icon, label, others }: { icon: ReactNode; label: string; others: ReactNode[] }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 [&>svg]:size-3.5 [&>svg]:shrink-0">
      {icon}
      <span>{label}</span>
      {others}
    </p>
  );
}

/**
 * What Claude merged into the idea, oldest first (nothing when it merged nothing).
 *
 * @param props the idea's merges.
 * @returns the notes, each with the person's words folded under it.
 */
export function IdeaMergeNotes({ merges }: { merges: Idea["merges"] }) {
  if (!merges.length) return null;
  return (
    <ul aria-label="Lo que Claude sumó a esta idea" className="mt-3 flex flex-col gap-2 text-[13.5px]">
      {merges.map((merge) => (
        <li key={merge.at} className="border-l-2 border-primary pl-3">
          <p className="flex items-start gap-1.5 leading-snug">
            <Sparkles aria-hidden className="mt-0.5 size-3.5 shrink-0 text-primary" />
            <span>
              <span className="text-muted-foreground">
                Claude sumó acá algo que dijiste ({formatIdeaDate(merge.at)}):{" "}
              </span>
              {merge.note}
            </span>
          </p>
          <details className="mt-1 text-muted-foreground">
            <summary className="w-fit cursor-pointer select-none hover:text-foreground">Lo que dijiste</summary>
            <p className="mt-1 leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere]">{merge.said}</p>
          </details>
        </li>
      ))}
    </ul>
  );
}
