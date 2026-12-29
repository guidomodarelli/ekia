/** The commands of the chat, in both ways: the menu next to the mode, and the list that opens while one is typed. */
import { useEffect, useRef, useState } from "react";
import { Slash } from "lucide-react";
import { cn } from "cn";
import { IconButton } from "../../ui/button.tsx";
import { Kbd } from "../../ui/feedback.tsx";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../../ui/popover.tsx";
import { IS_PHONE } from "../lib/device.ts";
import { ariaKeysOf, labelOf } from "../shortcuts/shortcut-keys.ts";
import { ShortcutsHelp } from "../shortcuts/shortcuts-help.tsx";
import { useShortcutKeys } from "../shortcuts/use-shortcuts.ts";
import { CHAT_COMMANDS, type ChatCommand } from "./chat-commands.ts";

function CommandText({ command: { name, hint } }: { command: ChatCommand }) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
      <span>/{name}</span>
      <span className="text-xs text-muted-foreground">{hint}</span>
    </span>
  );
}

/** `onChoose` leaves the focus where the command goes on. */
export function ChatCommandMenu({ onChoose }: { onChoose: (command: ChatCommand) => void }) {
  const keys = useShortcutKeys();
  const [helping, setHelping] = useState(false);
  const chosen = useRef<(() => void) | null>(null);
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <IconButton
            label="Comandos y atajos"
            variant="outline"
            size="icon-sm"
            icon={<Slash className="size-3.5" />}
          />
        </MenuTrigger>
        <MenuContent
          align="start"
          className="w-72 max-w-[calc(100vw-24px)]"
          onCloseAutoFocus={(event) => {
            if (!chosen.current) return;
            event.preventDefault();
            chosen.current();
            chosen.current = null;
          }}
        >
          {CHAT_COMMANDS.map((command) => (
            <MenuItem
              key={command.name}
              {...(command.shortcut ? { "aria-keyshortcuts": ariaKeysOf(keys[command.shortcut]) } : {})}
              onSelect={() => {
                chosen.current = () => onChoose(command);
              }}
            >
              <CommandText command={command} />
              {command.shortcut && !IS_PHONE ? <Kbd>{labelOf(keys[command.shortcut])}</Kbd> : null}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem
            onSelect={() => {
              chosen.current = () => setHelping(true);
            }}
          >
            Atajos de teclado
          </MenuItem>
        </MenuContent>
      </Menu>
      <ShortcutsHelp open={helping} onOpenChange={setHelping} />
    </>
  );
}

export const commandOptionId = (listId: string, { name }: ChatCommand) => `${listId}-${name}`;

/** The list over the box. The keyboard stays in the box, which says which one is active. */
export function ChatCommandList({
  id,
  commands,
  active,
  onChoose,
}: {
  id: string;
  commands: readonly ChatCommand[];
  active: ChatCommand | undefined;
  onChoose: (command: ChatCommand) => void;
}) {
  const list = useRef<HTMLUListElement | null>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <ul
      ref={list}
      id={id}
      role="listbox"
      aria-label="Comandos"
      className="absolute bottom-full left-0 z-(--layer-popover) m-0 mb-1 max-h-[calc(var(--visible-height,100svh)*0.4)] w-80 max-w-full list-none overflow-y-auto rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10"
    >
      {commands.map((command) => (
        <li
          key={command.name}
          id={commandOptionId(id, command)}
          role="option"
          aria-selected={command === active}
          className={cn(
            "flex min-h-9 cursor-pointer items-center rounded-md px-2 py-1 hover:bg-accent pointer-coarse:min-h-11",
            command === active && "bg-accent",
          )}
          // the box keeps the focus, and with it the keyboard of the phone
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => onChoose(command)}
        >
          <CommandText command={command} />
        </li>
      ))}
    </ul>
  );
}
