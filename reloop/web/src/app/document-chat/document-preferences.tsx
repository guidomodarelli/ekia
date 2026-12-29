/**
 * What Faro has to keep in mind in the open document: the corrections the person repeats, to save with the reach they
 * choose or to ignore, and what they already saved, with a way to take each one off. Nothing applies until they save it.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, SlidersHorizontal } from "lucide-react";
import { cn } from "cn";
import { newContentId } from "../../comun/content-id.ts";
import {
  MAX_PREFERENCE_LENGTH,
  ownerName,
  PREFERENCE_SCOPES,
  profileOf,
  projectOf,
  targetOf,
  type DocumentPreferences,
  type Preference,
  type PreferenceDraft,
  type PreferenceScope,
  type PreferenceSuggestion,
} from "../../comun/preferences.ts";
import type { DocumentKind } from "../../comun/revisions.ts";
import { Button } from "../../ui/button.tsx";
import { Label, TextInput } from "../../ui/fields.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover.tsx";
import { notify } from "../../ui/toaster.tsx";
import { ApiError } from "../api/api-client.ts";
import { useApi } from "../api/api-context.tsx";
import { reasonForPerson } from "../components/api-error-notice.tsx";
import type { HistoryTarget } from "../history/history-queries.ts";

const PREFERENCES = "preferences";
const DAY = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" });

const THIS_ONE: Record<DocumentKind, string> = { ideas: "Solo esta idea", scripts: "Solo este guion" };

/** How far it reaches, as the person reads it. */
function reachName(kind: DocumentKind, scope: PreferenceScope, owner: string | null): string {
  if (scope === "document") return THIS_ONE[kind];
  const [profile, project] = owner ? [profileOf(owner), projectOf(owner)] : ["", ""];
  if (scope === "project") return project ? `Proyecto ${project}` : "Un proyecto";
  return profile ? `Todo lo de ${profile}` : "Un perfil";
}

const times = (count: number, documents: number) =>
  `${count} ${count === 1 ? "vez" : "veces"} en ${documents} ${documents === 1 ? "texto" : "textos"}`;

const failed = (what: string) => (error: unknown) => {
  notify.error(`${what}: ${reasonForPerson(error)}`);
};

/**
 * The preferences of a document and how to change them. Each change answers with all of them.
 *
 * @param seen changes with the conversation: what the person asks for may be a repeated correction.
 */
function usePreferences(target: HistoryTarget, seen: number) {
  const api = useApi();
  const queryClient = useQueryClient();
  const route = api.rpc.api.preferences[":kind"][":id"];
  const { kind, id } = target;
  const param = { kind, id };
  const queryKey = [PREFERENCES, kind, id];
  const query = useQuery({
    queryKey,
    queryFn: (): Promise<DocumentPreferences> => api.call(route.$get({ param })),
  });
  useEffect(() => {
    if (seen) void queryClient.invalidateQueries({ queryKey: [PREFERENCES, kind, id] });
  }, [queryClient, kind, id, seen]);
  const settled = async ({ owner, owners, preferences, everywhere, suggestions }: DocumentPreferences) => {
    await queryClient.cancelQueries({ queryKey });
    // the ones of other documents may have changed too: they are read again when they open
    await queryClient.invalidateQueries({ queryKey: [PREFERENCES], refetchType: "none" });
    queryClient.setQueryData<DocumentPreferences>(queryKey, { owner, owners, preferences, everywhere, suggestions });
  };
  const save = useMutation({
    mutationFn: (json: PreferenceDraft) => api.call(route.$post({ param, json })),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) return queryClient.invalidateQueries({ queryKey });
    },
    onSuccess: settled,
  });
  const remove = useMutation({
    mutationFn: (preference: string) => api.call(route[":preference"].$delete({ param: { ...param, preference } })),
    onSuccess: settled,
  });
  const ignore = useMutation({
    mutationFn: (json: { key: string; ignored: boolean }) => api.call(route.ignored.$put({ param, json })),
    onSuccess: settled,
  });
  const nameOwner = useMutation({
    mutationFn: (owner: string) => api.call(route.owner.$put({ param, json: { owner } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [PREFERENCES] }),
  });
  return { query, save, remove, ignore, nameOwner };
}

/** What waits for the person to say who the document is for. `scope` is what they were saving, or null to only say it. */
interface Naming {
  row: string;
  rule: Pick<PreferenceDraft, "text" | "key"> | null;
  scope: PreferenceScope;
}

/** The row of what is written by hand, and the one of whose the document is. */
const BY_HAND = "by-hand";
const OWNER = "owner";

/** «Preferencias (2)», with what is suggested first. */
export function DocumentPreferencesPanel({ target, seen }: { target: HistoryTarget; seen: number }) {
  const { kind } = target;
  const { query, save, remove, ignore, nameOwner } = usePreferences(target, seen);
  const [shown, setShown] = useState(false);
  const [writing, setWriting] = useState<string | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const writtenId = useId();
  const busy = save.isPending || remove.isPending || ignore.isPending || nameOwner.isPending;
  const { owner = null, owners = [], preferences = [], everywhere = [], suggestions = [] } = query.data ?? {};
  const here = { ...target, owner };

  /** The button that was pressed goes away with its row. */
  const settle = () => {
    setNaming(null);
    heading.current?.focus();
  };

  function keep(
    { text, key }: Naming["rule"] & object,
    scope: PreferenceScope,
    { row, named }: { row: string; named?: string },
  ): void {
    if (!named && !targetOf(here, scope)) {
      setNaming({ row, rule: { text, ...(key ? { key } : {}) }, scope });
      return;
    }
    const id = newContentId();
    const draft = {
      id,
      text,
      scope,
      expectedOwner: owner,
      ...(key ? { key } : {}),
      ...(named ? { owner: named } : {}),
    };
    save.mutate(draft, {
      onSuccess: ({ existing, owner: now }) => {
        settle();
        if (row === BY_HAND) setWriting(null);
        if (existing) {
          const where = existing.scope === "everywhere" ? "Todos los pedidos" : reachName(kind, existing.scope, now);
          notify.info(`Ya la tenías. Vale para: ${where.toLowerCase()}.`);
          return;
        }
        notify.undoable(`Guardada. ${reachName(kind, scope, now)}.`, async () => {
          await remove.mutateAsync(id).then(undefined, failed("No se pudo deshacer"));
        });
      },
      onError: failed("No se pudo guardar la preferencia"),
    });
  }

  const takeOff = ({ id, text, scope, key }: Preference) =>
    remove.mutate(id, {
      onSuccess: () => {
        settle();
        notify.undoable("Faro ya no la va a tener en cuenta.", async () => {
          await save
            .mutateAsync({ id, text, scope, key, expectedOwner: owner })
            .then(undefined, failed("No se pudo recuperar"));
        });
      },
      onError: failed("No se pudo quitar la preferencia"),
    });

  const sayNo = ({ key }: PreferenceSuggestion) =>
    ignore.mutate(
      { key, ignored: true },
      {
        onSuccess: () => {
          settle();
          notify.undoable("No te la vuelvo a sugerir acá.", async () => {
            await ignore.mutateAsync({ key, ignored: false }).then(undefined, failed("No se pudo deshacer"));
          });
        },
        onError: failed("No se pudo ignorar"),
      },
    );

  function ownerSaid(name: string): void {
    if (!naming) return;
    const { rule, scope, row } = naming;
    if (rule) keep(rule, scope, { row, named: name });
    else nameOwner.mutate(name, { onSuccess: settle, onError: failed("No se pudo guardar de quién es") });
  }

  const ownerForm = (row: string) =>
    naming?.row === row ? (
      <OwnerForm
        owner={owner}
        owners={owners}
        needsProject={naming.scope === "project"}
        saving={busy}
        onSave={ownerSaid}
        onCancel={() => setNaming(null)}
      />
    ) : null;

  const written = writing?.trim() ?? "";
  return (
    <Popover
      open={shown}
      onOpenChange={(next) => {
        setShown(next);
        // what was just written over the text counts too
        if (next) void query.refetch();
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className={cn("shrink-0 text-xs", suggestions.length && "text-primary")}>
          <SlidersHorizontal aria-hidden />
          <span>
            <span className="max-[640px]:sr-only">Preferencias</span>
            {suggestions.length ? (
              <>
                {" "}
                {suggestions.length}
                <span className="max-[640px]:sr-only"> para ver</span>
              </>
            ) : preferences.length ? (
              ` (${preferences.length})`
            ) : (
              ""
            )}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Preferencias"
        className="w-96 max-w-[calc(100vw-1.5rem)]"
        // a form inside takes Escape first
        onEscapeKeyDown={(event) => {
          if (naming || writing !== null) event.preventDefault();
        }}
      >
        <h3 ref={heading} tabIndex={-1} className="m-0 text-sm font-medium outline-none">
          Preferencias
        </h3>
        {query.data ? null : query.error ? (
          <div role="alert" className="text-sm">
            <p className="m-0">No se pudieron traer: {reasonForPerson(query.error)}</p>
            <Button variant="link" size="sm" className="px-0" onClick={() => void query.refetch()}>
              Volver a intentar
            </Button>
          </div>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Trayendo las preferencias…</p>
        )}

        {suggestions.length ? (
          <ul aria-label="Correcciones que repetís" className="m-0 grid list-none gap-4 p-0">
            {suggestions.map((suggestion) => (
              <li key={suggestion.key} className="grid gap-1.5">
                <p className="m-0 [overflow-wrap:anywhere]">{suggestion.text}</p>
                <Origin suggestion={suggestion} />
                {ownerForm(suggestion.key) ?? (
                  <ScopeButtons
                    kind={kind}
                    owner={owner}
                    first={suggestion.scope}
                    label={`Guardar «${suggestion.text}»`}
                    disabled={busy}
                    onChoose={(scope) => keep(suggestion, scope, { row: suggestion.key })}
                    onIgnore={() => sayNo(suggestion)}
                  />
                )}
              </li>
            ))}
          </ul>
        ) : null}

        {preferences.length || everywhere.length ? (
          <ul
            aria-label="Lo que Faro tiene en cuenta"
            className={cn("m-0 grid list-none gap-3 p-0", suggestions.length && "border-t border-border pt-3")}
          >
            {preferences.map((preference) => (
              <li key={preference.id} className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="m-0 [overflow-wrap:anywhere]">{preference.text}</p>
                  <p className="m-0 text-xs text-muted-foreground">
                    {reachName(kind, preference.scope, owner)} ·{" "}
                    {preference.from
                      ? `lo corregiste ${times(preference.from.times, preference.from.documents)}`
                      : "la escribiste vos"}{" "}
                    · {DAY.format(new Date(preference.at))}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="xs"
                  disabled={busy}
                  aria-label={`Quitar la preferencia «${preference.text}»`}
                  onClick={() => takeOff(preference)}
                >
                  Quitar
                </Button>
              </li>
            ))}
            {everywhere.map((text) => (
              <li key={text}>
                <p className="m-0 [overflow-wrap:anywhere]">{text}</p>
                <p className="m-0 text-xs text-muted-foreground">
                  Todos los pedidos · se cambia en{" "}
                  <Link to="/memoria" className="underline">
                    Lo que Faro recuerda
                  </Link>
                </p>
              </li>
            ))}
          </ul>
        ) : query.data && !suggestions.length && writing === null ? (
          <p className="m-0 text-sm text-muted-foreground">
            Todavía no hay ninguna. Si repetís una corrección, te la sugiero acá y vos decidís hasta dónde vale.
          </p>
        ) : null}

        {!query.data ? null : writing === null ? (
          <Button variant="outline" size="sm" className="self-start" onClick={() => setWriting("")}>
            <Plus aria-hidden />
            Escribir una
          </Button>
        ) : (
          <form
            aria-label="Escribir una preferencia"
            className="grid gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              // Enter keeps it where it changes the least
              if (written && !busy) keep({ text: written }, "document", { row: BY_HAND });
            }}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || naming) return;
              event.stopPropagation();
              setWriting(null);
              heading.current?.focus();
            }}
          >
            <Label htmlFor={writtenId}>¿Qué tiene que tener en cuenta Faro?</Label>
            <TextInput
              id={writtenId}
              autoFocus
              value={writing}
              maxLength={MAX_PREFERENCE_LENGTH}
              placeholder="Por ejemplo, empezá por el error"
              onChange={(event) => setWriting(event.target.value)}
            />
            {naming?.row === BY_HAND ? null : (
              <ScopeButtons
                kind={kind}
                owner={owner}
                first="document"
                label="Guardar la preferencia"
                disabled={busy || !written}
                onChoose={(scope) => keep({ text: written }, scope, { row: BY_HAND })}
              />
            )}
          </form>
        )}
        {ownerForm(BY_HAND)}

        {query.data && (!naming || naming.row === OWNER)
          ? (ownerForm(OWNER) ?? (
              <p className="m-0 flex flex-wrap items-center gap-x-1.5 border-t border-border pt-2 text-xs text-muted-foreground">
                {owner ? `Es de ${profileOf(owner)}${projectOf(owner) ? `, proyecto ${projectOf(owner)}` : ""}.` : ""}
                <Button
                  variant="link"
                  size="xs"
                  className="px-0"
                  disabled={busy}
                  onClick={() => setNaming({ row: OWNER, rule: null, scope: "profile" })}
                >
                  {owner ? "Cambiar de quién es" : "Decir de quién es"}
                </Button>
              </p>
            ))
          : null}
      </PopoverContent>
    </Popover>
  );
}

/** Why it is suggested, with each time it happened. */
function Origin({ suggestion }: { suggestion: PreferenceSuggestion }) {
  const { examples, times: count, documents } = suggestion;
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">Lo corregiste {times(count, documents)}</summary>
      <ul aria-label="Dónde lo corregiste" className="m-0 mt-1 grid list-none gap-1 p-0">
        {examples.map(({ kind, id, title, at, text }) => (
          <li key={`${kind}/${id}/${at}/${text}`} className="[overflow-wrap:anywhere]">
            «{text}» · {title || "Sin título"} · {DAY.format(new Date(at))}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** One tap saves it with that reach. The one that explains the correction goes in front. */
function ScopeButtons({
  kind,
  owner,
  first,
  label,
  disabled,
  onChoose,
  onIgnore,
}: {
  kind: DocumentKind;
  owner: string | null;
  first: PreferenceScope;
  label: string;
  disabled: boolean;
  onChoose: (scope: PreferenceScope) => void;
  onIgnore?: () => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-muted-foreground">Guardar para</span>
      {PREFERENCE_SCOPES.map((scope) => (
        <Button
          key={scope}
          size="xs"
          variant={scope === first ? "default" : "outline"}
          disabled={disabled}
          onClick={() => onChoose(scope)}
        >
          {reachName(kind, scope, owner)}
        </Button>
      ))}
      {onIgnore ? (
        <Button size="xs" variant="ghost" disabled={disabled} onClick={onIgnore}>
          Ignorar
        </Button>
      ) : null}
    </div>
  );
}

/** Who the document is for. It is only a name, the same one the kit uses. */
function OwnerForm({
  owner,
  owners,
  needsProject,
  saving,
  onSave,
  onCancel,
}: {
  owner: string | null;
  owners: readonly string[];
  needsProject: boolean;
  saving: boolean;
  onSave: (owner: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [profile, setProfile] = useState(owner ? profileOf(owner) : "");
  const [project, setProject] = useState(owner ? projectOf(owner) : "");
  const [person, piece] = [ownerName(profile), ownerName(project)];
  const complete = !!person && (!!piece || !needsProject);
  const profiles = [...new Set(owners.map(profileOf))];
  const projects = owners.filter((name) => profileOf(name) === person && projectOf(name)).map(projectOf);
  return (
    <form
      aria-label="De quién es"
      className="grid gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (complete && !saving) onSave(piece ? `${person}/${piece}` : person);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onCancel();
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <div className="grid gap-1">
          <Label htmlFor={`${id}-profile`}>Es de</Label>
          <TextInput
            id={`${id}-profile`}
            autoFocus={!owner || !needsProject}
            list={`${id}-profiles`}
            value={profile}
            placeholder="ana"
            autoComplete="off"
            onChange={(event) => setProfile(event.target.value)}
          />
          <datalist id={`${id}-profiles`}>
            {profiles.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`${id}-project`}>{needsProject ? "Proyecto" : "Proyecto, si tiene"}</Label>
          <TextInput
            id={`${id}-project`}
            autoFocus={!!owner && needsProject}
            list={`${id}-projects`}
            value={project}
            placeholder="taller"
            autoComplete="off"
            onChange={(event) => setProject(event.target.value)}
          />
          <datalist id={`${id}-projects`}>
            {projects.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!complete || saving}>
          {saving ? "Guardando…" : "Guardar"}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
