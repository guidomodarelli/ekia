/**
 * Felia's popovers and menus, on ReUI's popover and dropdown menu (Radix). They float on `--layer-popover`, above the
 * bars, the sidebar and the dialogs; they move to stay on screen (12 px from the edges) and, when they still do not
 * fit, their body scrolls within the available height (`reui/popover.tsx`, `reui/dropdown-menu.tsx`).
 *
 * - Popover: `<Popover open onOpenChange><PopoverTrigger asChild>…</PopoverTrigger><PopoverContent>…</PopoverContent>`.
 * - Menu: `<Menu><MenuTrigger asChild><IconButton …/></MenuTrigger><MenuContent><MenuItem onSelect>…` with the
 *   keyboard (arrows, Enter, Escape) and the `menu`/`menuitem` roles. `MenuItem variant="destructive"` for deleting.
 */
import type { ComponentProps } from "react";
import { cn } from "cn";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./reui/dropdown-menu.tsx";
import { Popover, PopoverAnchor, PopoverContent as ReuiPopoverContent, PopoverTrigger } from "./reui/popover.tsx";

/** The surface every floating panel shares: white, Felia's line and a soft shadow. */
const FLOATING = "rounded-xl bg-white text-ink shadow-[0_18px_44px_rgba(18,18,21,0.16)] ring-line";

/**
 * A popover's panel.
 *
 * @param props Radix's content props (`side`, `align`, `onOpenAutoFocus`…).
 * @returns the panel.
 */
export function PopoverContent({ className, ...props }: ComponentProps<typeof ReuiPopoverContent>) {
  return <ReuiPopoverContent {...props} className={cn(FLOATING, "p-3", className)} />;
}

/**
 * A menu's panel.
 *
 * @param props Radix's content props.
 * @returns the panel.
 */
export function MenuContent({ className, ...props }: ComponentProps<typeof DropdownMenuContent>) {
  return <DropdownMenuContent {...props} className={cn(FLOATING, "w-auto min-w-44 p-1", className)} />;
}

/**
 * One action of a menu.
 *
 * @param props Radix's item props (`onSelect`, `disabled`, `variant="destructive"`).
 * @returns the item.
 */
export function MenuItem({ className, ...props }: ComponentProps<typeof DropdownMenuItem>) {
  return <DropdownMenuItem {...props} className={cn("min-h-9 gap-2.5 rounded-lg px-2.5 text-sm", className)} />;
}

/**
 * A submenu's panel.
 *
 * @param props Radix's sub-content props.
 * @returns the panel.
 */
export function MenuSubContent({ className, ...props }: ComponentProps<typeof DropdownMenuSubContent>) {
  return <DropdownMenuSubContent {...props} className={cn(FLOATING, "p-1", className)} />;
}

export {
  DropdownMenu as Menu,
  DropdownMenuCheckboxItem as MenuCheckboxItem,
  DropdownMenuGroup as MenuGroup,
  DropdownMenuLabel as MenuLabel,
  DropdownMenuRadioGroup as MenuRadioGroup,
  DropdownMenuRadioItem as MenuRadioItem,
  DropdownMenuSeparator as MenuSeparator,
  DropdownMenuSub as MenuSub,
  DropdownMenuSubTrigger as MenuSubTrigger,
  DropdownMenuTrigger as MenuTrigger,
  Popover,
  PopoverAnchor,
  PopoverTrigger,
};
