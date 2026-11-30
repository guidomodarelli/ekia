/**
 * How Claude works a Contenido a escala project: «Crudo cortado» (only the cuts) or «Editado con un estilo» (a video
 * skill). Nothing is chosen until the person picks one (unless the project already has it); the style starts at the
 * project's, the last one used (`scale_last_style`) or Reel. Without styles, only the cuts are offered. Opened with
 * `useProjectDialogs().chooseMode` (components/project-dialogs.tsx).
 */
import { useId, useRef, useState } from "react";
import type { ProjectMode, VideoStyle } from "../api/queries/scale.ts";
import { Button } from "../../ui/button.tsx";
import { ChoiceGroup, type ChoiceOption } from "../../ui/choice-group.tsx";
import { Dialog } from "../../ui/dialog.tsx";
import { SelectField } from "../../ui/fields.tsx";

/** The last style the person chose, the one offered next time. */
export const LAST_STYLE_KEY = "scale_last_style";
/** The style offered when the person never chose one. */
const DEFAULT_STYLE = "reel";

/** What the dialog asks: its texts (each one has Reloop's default) and what the project already has. */
export interface ChooseModeOptions {
  title?: string;
  text?: string;
  confirmLabel?: string;
  current: { mode?: ProjectMode | null; style?: string | null };
  /** What each option says, when the page says it otherwise. */
  cutsDescription?: string;
  styledDescription?: string;
}

/** What the person chose. */
export interface ModeChoice {
  mode: ProjectMode;
  /** The style's skill, only for `estilo`. */
  style: string | null;
}

function readLastStyle(): string {
  try {
    return localStorage.getItem(LAST_STYLE_KEY) ?? "";
  } catch (storageError) {
    console.warn(`choose-mode-dialog: no se pudo leer ${LAST_STYLE_KEY}`, storageError);
    return "";
  }
}

function rememberStyle(style: string): void {
  try {
    localStorage.setItem(LAST_STYLE_KEY, style);
  } catch (storageError) {
    console.warn(`choose-mode-dialog: no se pudo guardar ${LAST_STYLE_KEY}`, storageError);
  }
}

/**
 * The style the dialog starts with: the project's, the last one used, Reel or the first one (when it exists).
 *
 * @param styles the skills there are.
 * @param current the project's style.
 * @returns the style's id, or `""` without styles.
 */
function startingStyle(styles: readonly VideoStyle[], current: string | null | undefined): string {
  const exists = (id: string | null | undefined): id is string => !!id && styles.some((style) => style.v === id);
  const last = readLastStyle();
  if (exists(current)) return current;
  if (exists(last)) return last;
  if (exists(DEFAULT_STYLE)) return DEFAULT_STYLE;
  return styles[0]?.v ?? "";
}

/**
 * The dialog, open while it is rendered.
 *
 * @param props what it asks, the styles there are and what to do with the answer (`null` when the person closed it).
 * @returns the dialog.
 */
export function ChooseModeDialog({
  options,
  styles,
  onDone,
}: {
  options: ChooseModeOptions;
  styles: readonly VideoStyle[];
  onDone: (choice: ModeChoice | null) => void;
}) {
  const styleId = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<ProjectMode | null>(options.current.mode ?? null);
  const [style, setStyle] = useState(() => startingStyle(styles, options.current.style));
  const choices: ChoiceOption<ProjectMode>[] = [
    {
      value: "cortes",
      title: "Crudo cortado",
      description:
        options.cutsDescription ??
        "Claude se queda con la mejor toma de cada parte del guion (cada gancho, cada cuerpo, cada oferta y cada cierre) y las deja en orden. Solo cortes: no arma videos ni edita nada. Las variantes las armás vos.",
    },
    ...(styles.length
      ? [
          {
            value: "estilo" as const,
            title: "Editado con un estilo",
            description:
              options.styledDescription ??
              "Además de cortarlo, Claude arma los videos (uno por gancho) editados con la skill que elijas: subtítulos, zooms, cortes con ritmo.",
          },
        ]
      : []),
  ];
  const ready = mode === "cortes" || (mode === "estilo" && !!style);

  const confirm = () => {
    if (!mode || !ready) return;
    if (mode === "estilo") rememberStyle(style);
    onDone({ mode, style: mode === "estilo" ? style : null });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onDone(null);
      }}
      eyebrow="Contenido a escala"
      title={options.title ?? "¿Cómo lo trabaja Claude?"}
      titleClassName="font-serif text-[clamp(28px,7vw,34px)] leading-[1.05] font-normal tracking-[-0.01em]"
      description={
        options.text ??
        "Podés empezar con los cortes y, cuando te guste, pedir el mismo video editado con el estilo que quieras."
      }
      className="sm:max-w-[35rem]"
      hideCloseButton
      onOpenAutoFocus={(event) => {
        // the chosen option, or the first one
        event.preventDefault();
        const radios = [...(groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])];
        (radios.find((radio) => radio.getAttribute("aria-checked") === "true") ?? radios[0])?.focus();
      }}
      footer={
        <>
          <Button variant="outline" onClick={() => onDone(null)}>
            Después
          </Button>
          <Button variant="default" disabled={!ready} onClick={confirm}>
            {options.confirmLabel ?? "Listo"}
          </Button>
        </>
      }
    >
      <div ref={groupRef} className="grid gap-4">
        <ChoiceGroup options={choices} value={mode} onValueChange={setMode} label="Cómo lo trabaja Claude" />
        {styles.length ? (
          <label htmlFor={styleId} className="grid gap-1.5">
            <span className="text-[13px] font-medium text-muted-foreground">Estilo</span>
            <SelectField
              id={styleId}
              className="w-full sm:w-72"
              options={styles.map((option) => ({ value: option.v, label: option.n }))}
              value={style}
              onFocus={() => setMode("estilo")}
              onValueChange={(next) => {
                setStyle(next);
                setMode("estilo");
              }}
            />
          </label>
        ) : null}
      </div>
    </Dialog>
  );
}
