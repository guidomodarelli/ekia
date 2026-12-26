/** What goes with the open piece: its script, takes, versions, stories and results, without visiting another section. */
import { ChevronRight, Layers3, Send } from "lucide-react";
import type { ReactNode } from "react";
import { assetLabels, stages, type Asset } from "../../../comun/production/catalog.ts";
import { Button } from "../../../ui/button.tsx";
import { Sheet } from "../../../ui/dialog.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { useProduction } from "./data.ts";
import { address, assetHref, LocalLink } from "./links.tsx";
import { PartialCatalogNotice } from "./partial-catalog-notice.tsx";
import { footage, type Project } from "./project-model.ts";

function groupsFor(projects: Project[], resource: string) {
  return projects.filter((project) => project.assets.some((asset) => asset.key === resource));
}

/** Offer the action only for actual pieces in the same projects the sheet will display. */
export function WithRelatedPieces({
  resource,
  children,
}: {
  resource: string;
  children: (label: string) => ReactNode;
}) {
  const data = useProduction();
  if (data.loading || data.refreshingSources) return null;
  const linked = groupsFor(data.projects, resource).some(({ assets }) =>
    assets.some((asset) => asset.key !== resource),
  );
  if (linked) return children("Lo relacionado");
  return data.error || data.partial ? children("Revisar vínculos") : null;
}

/**
 * A panel over the piece. It reads the catalog only while it is open.
 * @param props.resource - Key of the open piece, such as `video:<id>`.
 * @param props.lite - Whether links stay in the phone's pages.
 * @param props.close - Called when it is dismissed or a link is followed.
 */
export function RelatedPieces({ resource, lite, close }: { resource: string; lite: boolean; close: () => void }) {
  const data = useProduction({ reuseSources: !lite && resource.startsWith("script:") });
  const groups = groupsFor(data.projects, resource);
  const pieces = new Map<string, Asset>();
  for (const group of groups)
    for (const asset of group.assets) if (asset.key !== resource) pieces.set(asset.key, asset);
  const taken = new Set(groups.flatMap((group) => group.assets.flatMap(footage)));
  return (
    <Sheet
      open
      onOpenChange={(open) => (open ? undefined : close())}
      side={lite ? "bottom" : "right"}
      title="Lo relacionado"
      onOpenAutoFocus={(event) => {
        // The first control is «Cerrar»: focusing it would open its tooltip over the first piece.
        event.preventDefault();
        if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
      }}
      footer={
        <Button variant="outline" asChild>
          <LocalLink href={address("create", lite, { resource })} onClick={close}>
            <Send />
            Pedir algo con esto
          </LocalLink>
        </Button>
      }
    >
      {data.partial && !data.error ? <PartialCatalogNotice onRetry={data.retry} /> : null}
      {data.error ? (
        <ApiErrorNotice error={data.error} title="No pude leer lo relacionado." onRetry={data.retry} />
      ) : data.loading || data.refreshingSources ? (
        <p role="status">Buscando lo que va con esta pieza…</p>
      ) : pieces.size ? (
        <ul className="divide-y border-y">
          {[...pieces.values()].map((asset) => (
            <li key={asset.key}>
              <LocalLink
                href={assetHref(asset, lite)}
                onClick={close}
                className="flex items-center gap-3 py-3 hover:text-primary"
              >
                <span className="min-w-0 flex-1 wrap-anywhere">
                  <span className="block text-sm font-semibold">{asset.title || assetLabels[asset.kind]}</span>
                  <span className="block text-xs text-muted-foreground">
                    {taken.has(asset.key) ? "Toma" : assetLabels[asset.kind] + " · " + stages[asset.stage]}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </LocalLink>
            </li>
          ))}
        </ul>
      ) : data.partial ? null : (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Layers3 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Todavía no hay nada relacionado con esta pieza.
        </p>
      )}
    </Sheet>
  );
}
