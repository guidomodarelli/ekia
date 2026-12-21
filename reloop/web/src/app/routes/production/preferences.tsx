/** Explicit, scoped editorial preferences with their provenance and reversible activation. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Check, NotebookPen, Plus, RotateCcw, Undo2, X } from "lucide-react";
import { useState } from "react";
import type { Preference, PreferenceDraft, Scope } from "../../../comun/production/workspace.ts";
import { briefLimits } from "../../../comun/production/constants/brief.ts";
import { Button } from "../../../ui/button.tsx";
import { AutoGrowTextarea, SelectField, TextInput } from "../../../ui/fields.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { keys, newId, type ScreenProps } from "./data.ts";
import type { Project } from "./project-model.ts";
import { address } from "./links.tsx";

const scopeLabels = {
  project: "En este proyecto",
  profile: "En las próximas piezas de esta persona",
  style: "Solo con esta persona y este estilo",
};
export type Suggestion = { text: string; source: string; resource?: string; location?: string; key?: string };
export function PreferenceForm({
  project,
  lite,
  suggestion,
  close,
}: {
  project: Project;
  lite: boolean;
  suggestion: Suggestion;
  close: () => void;
}) {
  const api = useApi();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [text, setText] = useState(suggestion.text);
  const [profile, setProfile] = useState(project.plan?.profile ?? "");
  const [style, setStyle] = useState(project.plan?.style ?? "");
  const [scope, setScope] = useState<Scope | "once">(suggestion.resource ? "once" : "project");
  const [id] = useState(newId);
  const save = useMutation({
    mutationFn: (input: PreferenceDraft) =>
      api.call(api.rpc.api.production.preferences[":id"].$put({ param: { id }, json: input })),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: keys.workspace });
      close();
    },
  });
  const invalid =
    !text.trim() ||
    ((scope === "profile" || scope === "style") && !profile.trim()) ||
    (scope === "style" && !style.trim());
  function submit() {
    if (save.isPending || invalid) return;
    if (scope === "once") {
      void navigate({
        href: address("create", lite, {
          project: project.id,
          resource: suggestion.resource,
          kind: suggestion.resource?.startsWith("video:") ? "edit" : "script",
        }),
        state: (previous) => ({
          ...previous,
          productionText: text,
          correction: { resource: suggestion.resource, location: suggestion.location },
        }),
      });
      return;
    }
    save.mutate({
      projectId: project.id,
      scope,
      text,
      source: suggestion.source.slice(0, briefLimits.source),
      profile: scope === "project" ? "" : profile,
      style: scope === "style" ? style : "",
    });
  }
  return (
    <form
      className="my-5 grid max-w-2xl gap-3 border-y py-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <p className="text-sm text-muted-foreground">{suggestion.source}</p>
      <label className="grid gap-1.5 text-sm font-medium">
        Qué querés recordar
        <AutoGrowTextarea
          value={text}
          disabled={save.isPending}
          maxLength={briefLimits.paragraph}
          onChange={(event) => {
            setText(event.currentTarget.value);
            save.reset();
          }}
        />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        Cuándo aplicarlo
        <SelectField
          value={scope}
          disabled={save.isPending}
          options={[
            ...(suggestion.resource ? [{ value: "once", label: "Solo esta vez" }] : []),
            ...Object.entries(scopeLabels).map(([value, label]) => ({ value, label })),
          ]}
          onValueChange={(value) => {
            setScope(value as Scope | "once");
            save.reset();
          }}
        />
      </label>
      {scope === "profile" || scope === "style" ? (
        <label className="grid gap-1.5 text-sm font-medium">
          Persona
          <TextInput
            required
            maxLength={briefLimits.identity}
            disabled={save.isPending}
            value={profile}
            onChange={(event) => setProfile(event.currentTarget.value)}
          />
        </label>
      ) : null}
      {scope === "style" ? (
        <label className="grid gap-1.5 text-sm font-medium">
          Estilo
          <TextInput
            required
            maxLength={briefLimits.identity}
            disabled={save.isPending}
            value={style}
            onChange={(event) => setStyle(event.currentTarget.value)}
          />
        </label>
      ) : null}
      <p className="text-sm text-muted-foreground">
        {scope === "once"
          ? "Se prepara una corrección para esta pieza. No se guarda como preferencia."
          : "Se aplica a los próximos pedidos de Reloop con ese alcance. Podés desactivarla cuando quieras."}
      </p>
      {save.error ? <ApiErrorNotice title="No pude confirmar la preferencia." error={save.error} /> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending || invalid}>
          {scope === "once" ? <ArrowRight /> : <Check />}
          {save.isPending ? "Guardando…" : scope === "once" ? "Preparar corrección" : "Guardar preferencia"}
        </Button>
        <Button variant="ghost" disabled={save.isPending} onClick={close}>
          <X />
          Cancelar
        </Button>
      </div>
    </form>
  );
}
function Rule({ rule }: { rule: Preference }) {
  const api = useApi();
  const cache = useQueryClient();
  const toggle = useMutation({
    mutationFn: () =>
      api.call(
        api.rpc.api.production.preferences[":id"].$patch({
          param: { id: rule.id },
          json: { revision: rule.revision, active: !rule.active },
        }),
      ),
    onSettled: () => cache.invalidateQueries({ queryKey: keys.workspace }),
  });
  return (
    <li className="grid gap-2 py-4 sm:grid-cols-[1fr_auto] sm:items-center">
      <div>
        <p className="font-medium">{rule.text}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {[rule.active ? "Activa" : "Desactivada", scopeLabels[rule.scope], rule.profile, rule.style, rule.source]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <Button variant="outline" size="sm" disabled={toggle.isPending} onClick={() => toggle.mutate()}>
        {rule.active ? <Undo2 /> : <RotateCcw />}
        {toggle.isPending ? "Guardando…" : rule.active ? "Desactivar" : "Volver a aplicar"}
      </Button>
      {toggle.error ? (
        <ApiErrorNotice title="No pude confirmar el cambio. Revisá el estado." error={toggle.error} />
      ) : null}
    </li>
  );
}
export function Preferences({
  project,
  props,
  suggestion,
  change,
}: {
  project: Project | undefined;
  props: ScreenProps;
  suggestion: Suggestion | null;
  change: (value: Suggestion | null) => void;
}) {
  const { data, lite } = props;
  const rules = data.preferences.filter(
    (rule) =>
      !project ||
      rule.projectId === project.id ||
      (rule.profile &&
        rule.profile === project.plan?.profile &&
        (rule.scope === "profile" || rule.style === project.plan.style)),
  );
  return (
    <section className="my-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="display-title text-2xl">Preferencias</h2>
        {project && !suggestion ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => change({ text: "", source: "Indicación en " + project.title })}
          >
            <Plus />
            Nueva preferencia
          </Button>
        ) : null}
      </div>
      {project && suggestion ? (
        <PreferenceForm
          key={suggestion.key ?? suggestion.source}
          project={project}
          lite={lite}
          suggestion={suggestion}
          close={() => change(null)}
        />
      ) : null}
      {rules.length ? (
        <ul className="mt-3 divide-y border-y">
          {rules.map((rule) => (
            <Rule key={rule.id} rule={rule} />
          ))}
        </ul>
      ) : (
        <p className="mt-3 flex items-start gap-2 text-sm text-muted-foreground">
          <NotebookPen className="size-4 shrink-0" aria-hidden="true" />
          {project
            ? "Todavía no hay preferencias. Vos decidís qué querés repetir."
            : "Elegí un proyecto para recordar una indicación."}
        </p>
      )}
    </section>
  );
}
