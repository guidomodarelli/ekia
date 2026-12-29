/**
 * One idea in the list, as a row (no card): the title, the whole detail (Claude writes it in Markdown, read with the
 * shared `Markdown`; long ones are read complete), the tags, when it
 * was written, its status (a select: the iPhone opens its wheel), and the buttons to edit it with Claude (a
 * conversation, `IdeaChatSheet`; only once it is organized), edit it by hand and delete it. Editing by hand turns the
 * row into the idea's boxes, with «Guardar» and «Cancelar».
 *
 * A raw idea (saved from the box, Claude atento did not organize it yet) shows what the person said, whole, with its
 * mark («Ordenando…» or «Sin ordenar»). Once organized, what the person said stays folded under the detail.
 *
 * Under it, its relations with other ideas (links that take the person there) and what Claude merged into it. An
 * idea, raw or organized, has «Crear guion» (Guiones with the idea in its composer, `?idea=<id>`) and, once Claude saved a
 * script from it, «Guion: …» with a link that opens it. Until the scripts arrive it has neither: nobody knows yet if
 * it already has one.
 */
import { LinkedInterest } from "../preproduction/interest-summary.tsx";
import { useId, useState } from "react";
import { Link } from "@tanstack/react-router";
import { FileText, History, Pencil, Sparkles, Trash2 } from "lucide-react";
import { Badge } from "../../../ui/badge.tsx";
import { Button, IconButton } from "../../../ui/button.tsx";
import { SelectField } from "../../../ui/fields.tsx";
import { Markdown } from "../../../ui/markdown.tsx";
import type { Idea, IdeaDraft, IdeaStatus } from "../../api/queries/ideas.ts";
import type { ScriptSummary } from "../../api/queries/scripts.ts";
import { CHAT_FIELD_ATTRIBUTE } from "../../document-chat/selection-place.ts";
import { plainTextOf } from "../preproduction/script-text.ts";
import { IdeaFields, draftOf, fieldsOf, type IdeaFieldsValue } from "./idea-fields.tsx";
import { IdeaMergeNotes, IdeaRelationLines } from "./idea-relations.tsx";
import {
  IDEA_STATUS_LABELS,
  RAW_IDEA_MARKS,
  bodyPreview,
  formatIdeaDate,
  ideaName,
  ideaVersion,
  isRawIdea,
  type IdeaRelations,
} from "./ideas-model.ts";

const STATUS_OPTIONS = Object.entries(IDEA_STATUS_LABELS).map(([value, label]) => ({ value, label }));

/** Saves the text over the version the person was editing. Answers null, or the version to save over when it failed. */
type SaveIdea = (draft: IdeaDraft, version: string) => Promise<string | null>;

/**
 * The row.
 *
 * @param props the idea, its relations, what a raw one says next to it, whether it is being edited or highlighted (the
 *   person came from a relation), and what to do on each action. The editor stays open when `onSave` could not
 *   save, with what the person wrote.
 * @returns the list item.
 */
export function IdeaRow({
  idea,
  relations,
  scripts,
  rawMark,
  editing,
  highlighted,
  onGoTo,
  onUnlink,
  onEdit,
  onChat,
  onVersions,
  onCancelEdit,
  onSave,
  onStatusChange,
  onDelete,
}: {
  idea: Idea;
  relations: IdeaRelations;
  /** The scripts Claude saved from this idea, or null while the scripts have not arrived (nothing is said then). */
  scripts: ScriptSummary[] | null;
  rawMark: string;
  editing: boolean;
  highlighted: boolean;
  onGoTo: (id: string) => void;
  onUnlink: (other: Idea) => void;
  onEdit: () => void;
  onChat: () => void;
  /** Opens the versions of the idea. */
  onVersions: (revision?: number) => void;
  onCancelEdit: () => void;
  onSave: SaveIdea;
  onStatusChange: (status: IdeaStatus) => void;
  onDelete: () => void;
}) {
  const titleId = useId();
  const name = ideaName(idea);
  const raw = isRawIdea(idea);
  return (
    <li
      id={ideaRowId(idea.id)}
      aria-labelledby={titleId}
      data-highlighted={highlighted}
      className="-mx-3 scroll-mt-20 rounded-sm border-b border-border px-3 py-5 transition-colors duration-700 last:border-b-0 data-[highlighted=true]:bg-primary/8"
    >
      {editing ? (
        <IdeaEditor idea={idea} titleId={titleId} onCancel={onCancelEdit} onSave={onSave} />
      ) : (
        <>
          <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
            {raw ? (
              <p
                id={titleId}
                className="min-w-0 flex-1 basis-[16rem] text-[17px] leading-snug whitespace-pre-wrap [overflow-wrap:anywhere]"
              >
                {idea.raw}
              </p>
            ) : (
              <h2
                id={titleId}
                {...{ [CHAT_FIELD_ATTRIBUTE]: "title" }}
                className="min-w-0 flex-1 basis-[16rem] text-[17px] leading-snug font-medium [overflow-wrap:anywhere]"
              >
                {idea.title}
              </h2>
            )}
            <div className="flex shrink-0 items-center gap-1">
              <SelectField
                compact
                aria-label={`Estado de «${name}»`}
                options={STATUS_OPTIONS}
                value={idea.status}
                onValueChange={(status) => onStatusChange(status as IdeaStatus)}
                className="w-[8.5rem]"
              />
              {raw ? null : (
                <IconButton
                  id={ideaChatId(idea.id)}
                  label={`Editar «${name}» con Faro`}
                  icon={<Sparkles className="size-4" />}
                  onClick={onChat}
                />
              )}
              <IconButton label={`Editar «${name}»`} icon={<Pencil className="size-4" />} onClick={onEdit} />
              <IconButton
                id={ideaVersionsId(idea.id)}
                label={`Versiones de «${name}»`}
                icon={<History className="size-4" />}
                onClick={() => onVersions()}
              />
              <IconButton label={`Borrar «${name}»`} icon={<Trash2 className="size-4" />} onClick={onDelete} />
            </div>
          </div>
          {/* before the detail: Claude writes it later and what is here has to stay under the pointer */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {raw ? (
              <Badge variant={rawMark === RAW_IDEA_MARKS.organizing ? "info-light" : "secondary"}>{rawMark}</Badge>
            ) : null}
            {idea.tags.map((tag) => (
              <Badge key={tag} variant="secondary" className="max-w-full truncate">
                {tag}
              </Badge>
            ))}
            <time dateTime={idea.createdAt} className={idea.tags.length ? "ml-1" : undefined}>
              {formatIdeaDate(idea.createdAt)}
            </time>
            {!scripts ? null : (
              <Button asChild variant="outline" size="xs" className="ml-auto">
                <Link to="/preproduction" search={{ idea: idea.id }}>
                  <FileText aria-hidden />
                  Crear guion
                </Link>
              </Button>
            )}
          </div>
          {idea.body ? <IdeaBody body={idea.body} /> : null}
          {!raw && idea.raw ? (
            <details className="mt-2 text-[13.5px] text-muted-foreground">
              <summary className="w-fit cursor-pointer select-none hover:text-foreground">Lo que dijiste</summary>
              <p className="mt-1.5 leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere]">{idea.raw}</p>
            </details>
          ) : null}
          <IdeaMergeNotes merges={idea.merges} />
          <IdeaRelationLines relations={relations} onGoTo={onGoTo} onUnlink={onUnlink} />
          {scripts?.map((script) => (
            <div key={script.id}>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
                <FileText aria-hidden className="size-3.5 shrink-0" />
                <span>Guion:</span>
                <Link
                  to="/preproduction"
                  hash={`/g/${script.id}`}
                  className="min-w-0 font-medium text-primary [overflow-wrap:anywhere] hover:underline"
                >
                  {plainTextOf(script.titulo)}
                </Link>
                {script.idea_revision ? (
                  <Button variant="link" size="sm" onClick={() => onVersions(script.idea_revision)}>
                    Comparar con la V{script.idea_revision} de la idea
                  </Button>
                ) : (
                  <span>Versión de origen no disponible</span>
                )}
              </p>
              <LinkedInterest id={script.id} />
            </div>
          ))}
        </>
      )}
    </li>
  );
}

/** The button that opens the conversation about an idea: the focus goes back there. */
export const ideaChatId = (id: string) => `idea-chat-${id}`;

/** The button that opens the versions of an idea: the focus goes back there. */
export const ideaVersionsId = (id: string) => `idea-versions-${id}`;

/** The id of an idea's row in the page (a relation scrolls to it). */
export const ideaRowId = (id: string) => `idea-${id}`;

/**
 * The idea's detail: its first lines (so a long idea does not push the others away) and «Ver más» for the rest.
 *
 * @param props the detail, in Markdown.
 * @returns the detail and, when there is more, the button that unfolds or folds it.
 */
function IdeaBody({ body }: { body: string }) {
  const [expanded, setExpanded] = useState(false);
  const detailId = useId();
  const { preview, truncated } = bodyPreview(body);
  return (
    <div className="mt-2">
      <div id={detailId} {...{ [CHAT_FIELD_ATTRIBUTE]: "body" }}>
        <Markdown className="text-[15px] leading-[1.6] text-foreground/85">
          {expanded || !truncated ? body : preview}
        </Markdown>
      </div>
      {truncated ? (
        <Button
          variant="link"
          size="sm"
          className="h-auto px-0 text-[13.5px]"
          aria-expanded={expanded}
          aria-controls={detailId}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? "Ver menos" : "Ver más"}
        </Button>
      ) : null}
    </div>
  );
}

function IdeaEditor({
  idea,
  titleId,
  onCancel,
  onSave,
}: {
  idea: Idea;
  titleId: string;
  onCancel: () => void;
  onSave: SaveIdea;
}) {
  const [fields, setFields] = useState<IdeaFieldsValue>(() => fieldsOf(idea));
  const [saving, setSaving] = useState(false);
  // the text it opened with, not the one a refresh brings while the person writes
  const [version, setVersion] = useState(() => ideaVersion(idea));
  const draft = draftOf(fields);
  return (
    <form
      aria-label={`Editar «${ideaName(idea)}»`}
      onSubmit={(event) => {
        event.preventDefault();
        if (!draft.title || saving) return;
        setSaving(true);
        void onSave(draft, version)
          .then((next) => next !== null && setVersion(next))
          .finally(() => setSaving(false));
      }}
    >
      <h2 id={titleId} className="sr-only">
        {ideaName(idea)}
      </h2>
      <IdeaFields value={fields} onChange={setFields} disabled={saving} autoFocus>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!draft.title || saving}>
            {saving ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </IdeaFields>
    </form>
  );
}
