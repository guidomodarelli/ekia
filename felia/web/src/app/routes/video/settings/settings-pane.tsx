/**
 * The settings tab (owner only): what the others can do with the link (see the transcript, comment, download; saved on
 * the video, everything allowed when missing), and the video's place in the library (its folder, pinned on top).
 */
import { useQuery } from "@tanstack/react-query";
import { useApi } from "../../../api/api-context.tsx";
import { foldersQuery } from "../../../api/queries/video.ts";
import { Button } from "../../../../ui/button.tsx";
import { Separator } from "../../../../ui/feedback.tsx";
import { SelectField, Switch } from "../../../../ui/fields.tsx";
import type { ShareSettings } from "../model/video-meta.ts";
import { useReview, useVideoMeta } from "../state/review-context.tsx";

/** Each setting: its switch and what the notice says when it is off and on. */
const SHARE_SETTINGS: readonly { key: keyof ShareSettings; label: string; off: string; on: string }[] = [
  {
    key: "tx",
    label: "Mostrar la transcripción",
    off: "La transcripción queda oculta para los demás",
    on: "Transcripción visible",
  },
  { key: "com", label: "Permitir comentarios", off: "Comentarios cerrados para los demás", on: "Comentarios abiertos" },
  { key: "dl", label: "Permitir descargar", off: "Descargar queda oculto para los demás", on: "Descarga permitida" },
];

/** The small headings of the tab. */
const SECTION_LABEL = "m-0 text-xs font-semibold tracking-[0.04em] text-ink-mute uppercase";

/**
 * The pane.
 *
 * @returns the settings.
 */
export function SettingsPane() {
  const review = useReview();
  const { meta, settings } = useVideoMeta();
  const folders = useQuery(foldersQuery(useApi()));

  const changeSetting = async (setting: (typeof SHARE_SETTINGS)[number], value: boolean): Promise<void> => {
    const previous = review.meta().settings;
    review.setMeta((current) => ({ ...current, settings: { ...review.settings(), [setting.key]: value } }));
    const saved = await review.save(
      () => review.calls.changeMeta({ settings: { [setting.key]: value } }),
      "No se pudo guardar el ajuste.",
    );
    if (saved) review.toast(value ? setting.on : setting.off);
    else review.setMeta((current) => ({ ...current, settings: previous ?? {} }));
  };

  const moveTo = async (folder: string): Promise<void> => {
    const saved = await review.save(() => review.calls.changeMeta({ folder: folder || null }), "No se pudo mover.");
    if (!saved) return;
    const name = folders.data?.find((item) => item.id === folder)?.name;
    review.toast(folder ? `Movido a ${name ?? "la carpeta"}` : "Movido a la Biblioteca");
  };

  const togglePinned = async (): Promise<void> => {
    const saved = await review.save(
      () => review.calls.changeMeta({ pinned: !review.meta().pinnedAt }),
      "No se pudo guardar.",
    );
    if (saved) review.toast(saved.pinnedAt ? "Fijado arriba en la biblioteca" : "Desfijado");
  };

  return (
    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pt-[18px] pb-6">
      <p className={SECTION_LABEL}>Para los demás</p>
      {SHARE_SETTINGS.map((setting) => (
        <div key={setting.key} className="border-b border-line-soft py-[15px]">
          <Switch
            label={setting.label}
            checked={settings[setting.key]}
            onCheckedChange={(checked) => void changeSetting(setting, checked)}
            className="flex w-full flex-row-reverse justify-between text-[14.5px] font-normal"
          />
        </div>
      ))}
      <Separator className="mt-5 mb-6" />
      <p className={SECTION_LABEL}>Biblioteca</p>
      <div className="mt-3.5 flex flex-col gap-3.5">
        <label className="flex items-center gap-3">
          <span className="w-[58px] flex-none text-[13px] font-medium text-ink-soft">Carpeta</span>
          <SelectField
            className="min-w-0 flex-1 [&>select]:w-full"
            value={meta.folder ?? ""}
            onValueChange={(folder) => void moveTo(folder)}
            options={[
              { value: "", label: "Biblioteca (sin carpeta)" },
              ...(folders.data ?? []).map((folder) => ({ value: folder.id, label: folder.name })),
            ]}
          />
        </label>
        <Button variant="outline" onClick={() => void togglePinned()} className="rounded-[10px]">
          {meta.pinnedAt ? "Desfijar" : "Fijar arriba"}
        </Button>
      </div>
    </div>
  );
}
