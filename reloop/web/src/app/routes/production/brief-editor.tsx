/** A pinned form revision protects local edits against another device saving first. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Save } from "lucide-react";
import { useState } from "react";
import { briefFields, briefLimits, emptyBrief } from "../../../comun/production/constants/brief.ts";
import type { Brief, Plan, Workspace } from "../../../comun/production/workspace.ts";
import { metricNames, metrics } from "../../../comun/outcomes.ts";
import { Button } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { AutoGrowTextarea, SelectField, TextInput } from "../../../ui/fields.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { useLeaveGuard } from "../../lib/use-leave-guard.ts";
import { BriefChanges } from "./brief-changes.tsx";
import { AssetPicker } from "./asset-picker.tsx";
import type { Project } from "./project-model.ts";
import { keys, type ProductionData } from "./data.ts";

type TextField = keyof typeof briefFields;
function initialFields(project: Project): Brief {
  const plan = project.plan;
  if (!plan) return { ...emptyBrief, title: project.title.slice(0, briefLimits.title) };
  const fields = { ...emptyBrief, resources: plan.resources, metric: plan.metric };
  for (const name of Object.keys(briefFields) as TextField[]) fields[name] = plan[name];
  return fields;
}

export function BriefEditor({
  project,
  data,
  startOpen = false,
}: {
  project: Project;
  data: ProductionData;
  startOpen?: boolean;
}) {
  const api = useApi();
  const cache = useQueryClient();
  const [open, setOpen] = useState(startOpen);
  const [draft, setDraft] = useState<{ base: Brief; fields: Brief; revision: number } | null>(null);
  const fields = draft?.fields ?? initialFields(project);
  const revision = draft?.revision ?? project.plan?.revision ?? 0;
  const conflict = revision !== (project.plan?.revision ?? 0);
  const save = useMutation({
    mutationFn: (): Promise<Plan> =>
      api.call(
        api.rpc.api.production.projects[":id"].$put({ param: { id: project.id }, json: { ...fields, revision } }),
      ),
    onSuccess: async (saved) => {
      await cache.cancelQueries({ queryKey: keys.workspace });
      cache.setQueryData<Workspace>(keys.workspace, (current) => ({
        projects: [saved, ...(current?.projects ?? data.plans).filter((item) => item.id !== project.id)],
        preferences: current?.preferences ?? data.preferences,
      }));
      setDraft(null);
      void cache.invalidateQueries({ queryKey: keys.workspace });
    },
    onError: () => void cache.invalidateQueries({ queryKey: keys.workspace }),
  });
  useLeaveGuard({ settled: () => Promise.resolve(), hasUnsavedWork: () => !!draft || save.isPending });
  const change = (patch: Partial<Brief>) => {
    setDraft({ base: draft?.base ?? initialFields(project), fields: { ...fields, ...patch }, revision });
    save.reset();
  };
  const descriptions = Object.keys(briefFields) as TextField[];
  const active = project.plan;
  return (
    <div className="my-5">
      <Collapsible
        label={"Público y objetivo" + (draft ? " · Sin guardar" : "")}
        open={open}
        onOpenChange={setOpen}
        keepMounted
      >
        <form
          className="grid gap-4 py-4"
          aria-label="Contexto del proyecto"
          onSubmit={(event) => {
            event.preventDefault();
            if (!conflict && !save.isPending && fields.title.trim()) save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {descriptions.map((name) => {
              const short = name === "title" || name === "profile" || name === "style";
              const Control = short ? TextInput : AutoGrowTextarea;
              return (
                <label
                  key={name}
                  className={
                    "grid gap-1.5 self-start text-sm font-medium " +
                    (name === "title" || name === "notes" ? "sm:col-span-2" : "")
                  }
                >
                  {briefFields[name]}
                  <Control
                    value={fields[name]}
                    required={name === "title"}
                    maxLength={
                      name === "title" ? briefLimits.title : short ? briefLimits.identity : briefLimits.paragraph
                    }
                    disabled={save.isPending}
                    onChange={(event) => change({ [name]: event.currentTarget.value })}
                  />
                </label>
              );
            })}
          </div>
          <label className="grid gap-1.5 text-sm font-medium">
            Cómo vas a medir el resultado
            <SelectField
              value={fields.metric}
              disabled={save.isPending}
              options={[
                { value: "", label: "Todavía no lo decidí" },
                ...metricNames.map((value) => ({ value, label: metrics[value] })),
              ]}
              onValueChange={(value) => change({ metric: value as Brief["metric"] })}
            />
          </label>
          <AssetPicker
            assets={data.assets.filter((item) => item.key !== project.id)}
            selected={fields.resources}
            disabled={save.isPending}
            onChange={(resources) => change({ resources })}
          />
          {conflict && draft ? (
            <BriefChanges
              key={active?.revision}
              base={draft.base}
              draft={fields}
              saved={initialFields(project)}
              assets={data.assets}
              apply={(merged) => {
                setDraft({ base: initialFields(project), fields: merged, revision: active?.revision ?? 0 });
                save.reset();
              }}
            />
          ) : null}
          {save.isError && !conflict ? (
            <ApiErrorNotice title="No pude guardar el contexto. Tu borrador sigue acá." error={save.error} />
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={!fields.title.trim() || conflict || save.isPending || (!draft && !!active)}>
              <Save />
              {save.isPending ? "Guardando…" : "Guardar proyecto"}
            </Button>
            {save.isSuccess ? (
              <span role="status" className="inline-flex items-center gap-1 text-sm">
                <Check className="size-4" aria-hidden="true" />
                Guardado
              </span>
            ) : null}
          </div>
        </form>
      </Collapsible>
    </div>
  );
}
