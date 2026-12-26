/**
 * What is done with the open script, right under its title: reading it while recording, copying it and marking it
 * recorded are always one tap away; once it is recorded (or has its project) so is taking it to Variantes de video, the
 * next step. The menu keeps what is used now and then.
 */
import { ListChecks, Copy, CircleCheck, MessageSquare, Ellipsis, Layers3, RefreshCw } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../../../ui/popover.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import { ScaleIcon, TrashIcon } from "../../components/icons.tsx";
import { RECORDING_GUIDE_LABEL } from "../recording/recording-links.ts";
import { MicrophoneIcon } from "./preproduction-icons.tsx";
import { WithRelatedPieces } from "../production/related-pieces.tsx";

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
}) {
  const scaleLabel = hasProject ? "Abrir variantes" : "Crear variantes";
  const scaleIsNext = !reviewing && (recorded || hasProject);
  const recordedButton = (
    <Button
      variant={recorded ? "secondary" : "outline"}
      disabled={!online || changingStatus}
      aria-pressed={recorded}
      onClick={onToggleRecorded}
    >
      <CircleCheck aria-hidden="true" />
      {recorded ? "Ya lo grabaste" : "Ya lo grabé"}
    </Button>
  );
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {reviewing ? (
        <Button disabled={!online || changingStatus} onClick={onToggleReview}>
          <CircleCheck aria-hidden="true" />
          Listo para grabar
        </Button>
      ) : spoken ? (
        <>
          <Button disabled={!online || preparingRecording || changingStatus} onClick={onRecord}>
            <ListChecks aria-hidden="true" />
            {preparingRecording && !verifyingReading ? "Guardando guion…" : RECORDING_GUIDE_LABEL}
          </Button>
          <Tooltip label="Leé con desplazamiento automático o escuchá cada frase" side="bottom">
            <Button
              variant="outline"
              disabled={changingStatus || preparingRecording}
              aria-busy={verifyingReading}
              onClick={onRead}
            >
              <MicrophoneIcon />
              {verifyingReading ? "Verificando guion…" : "Leer mientras grabo"}
            </Button>
          </Tooltip>
        </>
      ) : null}
      <Button variant="outline" disabled={changingStatus} onClick={onCopy}>
        <Copy aria-hidden="true" />
        Copiar guion
      </Button>
      {reviewing ? null : recorded ? (
        <Tooltip label="Tocá para dejarlo otra vez como «Por grabar»" side="bottom">
          {recordedButton}
        </Tooltip>
      ) : (
        recordedButton
      )}
      {scaleIsNext ? (
        <Tooltip
          label={
            hasProject ? "Este guion ya tiene su proyecto" : "Cargá lo que grabaste y Faro lo corta en muchos videos"
          }
          side="bottom"
        >
          <Button variant="outline" disabled={changingStatus} onClick={onScale}>
            <ScaleIcon className="size-4" />
            {scaleLabel}
          </Button>
        </Tooltip>
      ) : null}
      <Menu>
        <MenuTrigger asChild>
          <IconButton label="Más acciones" icon={<Ellipsis />} tooltipSide="bottom" />
        </MenuTrigger>
        <MenuContent align="end" className="w-auto min-w-52">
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
