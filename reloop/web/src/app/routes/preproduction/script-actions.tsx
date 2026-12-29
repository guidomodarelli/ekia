/** Acciones inmediatas del guion y menú de operaciones secundarias. */
import type { ReactNode } from "react";
import { History, ListChecks, Copy, CircleCheck, MessageSquare, Ellipsis, Layers3, RefreshCw } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../../../ui/popover.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import { ScaleIcon, TrashIcon } from "../../components/icons.tsx";
import { RECORDING_GUIDE_LABEL } from "../recording/recording-links.ts";
import { MicrophoneIcon } from "./preproduction-icons.tsx";
import { WithRelatedPieces } from "../production/related-pieces.tsx";

/** The button that opens the versions: the focus goes back there. */
export const SCRIPT_VERSIONS_ID = "script-versions";

/**
 * The row.
 *
 * @param props whether the script is recorded, whether it has a project in Variantes de video, whether Reloop is on and
 *   what each action does.
 * @returns the buttons and the menu.
 */
export function ScriptActions({
  recorded,
  reviewing,
  changingStatus,
  onToggleReview,
  hasProject,
  spoken,
  online,
  onRead,
  verifyingReading,
  onRecord,
  preparingRecording,
  onCopy,
  onToggleRecorded,
  onAnotherVersion,
  onScale,
  onDelete,
  related,
  listen,
}: {
  recorded: boolean;
  reviewing: boolean;
  changingStatus: boolean;
  onToggleReview: () => void;
  hasProject: boolean;
  /** Whether someone says it: a reel of only text has nothing to read while recording. */
  spoken: boolean;
  online: boolean;
  onRead: () => void;
  verifyingReading: boolean;
  onRecord: () => void;
  preparingRecording: boolean;
  onCopy: () => void;
  onToggleRecorded: () => void;
  onAnotherVersion: () => void;
  onScale: () => void;
  onDelete: () => void;
  /** Opens what goes with the script. Absent where there is no local workspace. */
  related: { resource: string; open: () => void } | undefined;
  /** «Escuchar», for a script that someone says. */
  listen: ReactNode;
}) {
  const scaleLabel = hasProject ? "Abrir variantes" : "Crear variantes";
  const scaleIsNext = !reviewing && (recorded || hasProject);
  const showReader = !reviewing && spoken;
  const showGuide = showReader && !scaleIsNext;
  const showRecorded = !reviewing && !spoken && !scaleIsNext;
  const guideLabel = preparingRecording && !verifyingReading ? "Guardando guion…" : RECORDING_GUIDE_LABEL;
  return (
    <div role="group" aria-label="Acciones del guion" className="flex shrink-0 items-center gap-1">
      {reviewing ? (
        <Tooltip label="Listo para grabar" side="bottom">
          <Button
            size="sm"
            aria-label="Listo para grabar"
            disabled={!online || changingStatus}
            onClick={onToggleReview}
          >
            <CircleCheck aria-hidden="true" /> Listo
          </Button>
        </Tooltip>
      ) : scaleIsNext ? (
        <Button size="sm" disabled={changingStatus} onClick={onScale}>
          <ScaleIcon className="size-4" /> {scaleLabel}
        </Button>
      ) : showGuide ? (
        <Button
          size="sm"
          aria-label={guideLabel}
          disabled={!online || preparingRecording || changingStatus}
          onClick={onRecord}
        >
          <ListChecks aria-hidden="true" /> {guideLabel === RECORDING_GUIDE_LABEL ? "Guía" : guideLabel}
        </Button>
      ) : (
        <Button size="sm" disabled={!online || changingStatus} onClick={onToggleRecorded}>
          <CircleCheck aria-hidden="true" /> Ya lo grabé
        </Button>
      )}
      {spoken ? listen : null}
      {showReader ? (
        <Tooltip label="Leé con desplazamiento automático o escuchá cada frase" side="bottom">
          <Button
            size="sm"
            variant="ghost"
            aria-label="Leer mientras grabo"
            disabled={changingStatus || preparingRecording}
            aria-busy={verifyingReading}
            onClick={onRead}
          >
            <MicrophoneIcon /> {verifyingReading ? "Verificando…" : "Leer"}
          </Button>
        </Tooltip>
      ) : (
        <IconButton
          label="Copiar guion"
          icon={<Copy />}
          disabled={changingStatus}
          onClick={onCopy}
          tooltipSide="bottom"
        />
      )}
      <Menu>
        <MenuTrigger asChild>
          <IconButton label="Más acciones" icon={<Ellipsis />} tooltipSide="bottom" />
        </MenuTrigger>
        <MenuContent align="end" className="w-auto min-w-52">
          {showReader ? (
            <MenuItem disabled={changingStatus} onSelect={onCopy}>
              <Copy aria-hidden="true" /> Copiar guion
            </MenuItem>
          ) : null}
          {showReader && !showGuide ? (
            <MenuItem disabled={!online || preparingRecording || changingStatus} onSelect={onRecord}>
              <ListChecks aria-hidden="true" /> {guideLabel}
            </MenuItem>
          ) : null}
          {!reviewing && !showRecorded ? (
            <MenuItem disabled={!online || changingStatus} onSelect={onToggleRecorded}>
              <CircleCheck aria-hidden="true" /> {recorded ? "Volver a Por grabar" : "Ya lo grabé"}
            </MenuItem>
          ) : null}
          {!reviewing && !recorded ? (
            <MenuItem disabled={!online || changingStatus} onSelect={onToggleReview}>
              <MessageSquare aria-hidden="true" />
              Pasar a revisión
            </MenuItem>
          ) : null}
          <MenuItem disabled={!online || changingStatus} onSelect={onAnotherVersion}>
            <RefreshCw aria-hidden="true" />
            Otra versión
          </MenuItem>
          {scaleIsNext ? null : (
            <MenuItem disabled={changingStatus} onSelect={onScale}>
              <ScaleIcon className="size-4" />
              {scaleLabel}
            </MenuItem>
          )}
          <MenuSeparator />
          <MenuItem variant="destructive" disabled={!online || changingStatus} onSelect={onDelete}>
            <TrashIcon />
            Borrar guion
          </MenuItem>
          {related ? (
            <WithRelatedPieces resource={related.resource}>
              {(label) => (
                <MenuItem onSelect={related.open}>
                  <Layers3 aria-hidden="true" />
                  {label}
                </MenuItem>
              )}
            </WithRelatedPieces>
          ) : null}
        </MenuContent>
      </Menu>
    </div>
  );
}

/** Acceso al historial junto al estado, incluso cuando el resumen está plegado. */
export function ScriptVersions({ label, disabled, open }: { label: string; disabled: boolean; open: () => void }) {
  return (
    <Tooltip label="Compará versiones y recuperá lo que quieras" side="bottom">
      <Button
        id={SCRIPT_VERSIONS_ID}
        variant="ghost"
        size="sm"
        disabled={disabled}
        aria-label={label === "Versiones" ? undefined : `Versiones, ${label}`}
        onClick={open}
      >
        <History aria-hidden="true" />
        {label}
      </Button>
    </Tooltip>
  );
}
