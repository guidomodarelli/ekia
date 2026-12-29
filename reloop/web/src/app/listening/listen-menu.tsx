/** «Escuchar»: what of the script is heard. */
import { Volume2 } from "lucide-react";
import { Button } from "../../ui/button.tsx";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../ui/popover.tsx";
import { focusListeningBar, LISTEN_BUTTON_ID } from "./listening-bar.tsx";
import type { ScriptListening } from "./use-script-listening.ts";

/** @param props `onCompare` opens the comparison. Without it there is only one opening. */
export function ListenMenu({
  listening,
  onCompare,
}: {
  listening: ScriptListening;
  onCompare?: (() => void) | undefined;
}) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button id={LISTEN_BUTTON_ID} variant="outline">
          <Volume2 aria-hidden="true" />
          Escuchar
        </Button>
      </MenuTrigger>
      <MenuContent
        align="start"
        className="w-auto min-w-52"
        onCloseAutoFocus={(event) => {
          if (focusListeningBar()) event.preventDefault();
        }}
      >
        <MenuItem onSelect={() => listening.listen("start")}>Primeros 3 segundos</MenuItem>
        <MenuItem onSelect={() => listening.listen("opening")}>Gancho</MenuItem>
        <MenuItem onSelect={() => listening.listen("script")}>Guion entero</MenuItem>
        {onCompare ? <MenuItem onSelect={onCompare}>Comparar aperturas</MenuItem> : null}
      </MenuContent>
    </Menu>
  );
}
