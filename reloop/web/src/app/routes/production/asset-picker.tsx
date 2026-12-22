/** Reuse library items by reference. The same asset may belong to several projects. */
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { TextInput } from "../../../ui/fields.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { assetLabels, type Asset } from "../../../comun/production/catalog.ts";
import { searchable } from "./intent.ts";

export function AssetPicker({
  assets,
  selected,
  onChange,
  disabled = false,
  locked = [],
}: {
  assets: Asset[];
  selected: string[];
  onChange: (selected: string[]) => void;
  disabled?: boolean;
  locked?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(12);
  const names = new Map(assets.map((asset) => [asset.key, asset.title]));
  const chosen = new Set(selected);
  const items = assets.filter(
    (asset) =>
      !chosen.has(asset.key) && searchable(assetLabels[asset.kind] + " " + asset.title).includes(searchable(search)),
  );
  return (
    <div>
      {selected.length ? (
        <ul className="mb-1 divide-y">
          {selected.map((key) => (
            <li key={key} className="flex items-center gap-2 py-1.5 text-sm">
              <span className="flex-1">{names.get(key) ?? "Pieza no disponible · " + key}</span>
              {!locked.includes(key) ? (
                <IconButton
                  label={"Desvincular " + (names.get(key) ?? key)}
                  icon={<X />}
                  disabled={disabled}
                  onClick={() => onChange(selected.filter((item) => item !== key))}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <Collapsible open={open} onOpenChange={setOpen} label="Usar algo que ya tenés en Reloop" keepMounted>
        <TextInput
          type="search"
          aria-label="Buscar material"
          placeholder="Buscar por nombre o tipo"
          value={search}
          onChange={(event) => {
            setSearch(event.currentTarget.value);
            setLimit(12);
          }}
        />
        <ul className="mt-2 max-h-[36svh] divide-y overflow-auto">
          {items.slice(0, limit).map((item) => (
            <li key={item.key} className="flex items-center gap-2 py-1.5 text-sm">
              <span className="min-w-0 flex-1">
                {item.title}
                <span className="block text-xs text-muted-foreground">{assetLabels[item.kind]}</span>
              </span>
              <IconButton
                label={"Vincular " + item.title}
                disabled={disabled}
                icon={<Plus />}
                onClick={() => onChange([...selected, item.key])}
              />
            </li>
          ))}
        </ul>
        {!items.length ? <p className="py-2 text-sm text-muted-foreground">No encontré más material.</p> : null}
        {items.length > limit ? (
          <Button size="sm" variant="link" onClick={() => setLimit(limit + 12)}>
            <Plus />
            Ver más
          </Button>
        ) : null}
      </Collapsible>
    </div>
  );
}
