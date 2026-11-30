/**
 * Reloop's popovers and menus: ReUI's popover and dropdown menu (Radix) as they are, under Reloop's names. They float on
 * `--layer-popover`, above the bars, the sidebar and the dialogs; they move to stay on screen (12 px from the edges)
 * and, when they still do not fit, their body scrolls within the available height (`reui/popover.tsx`,
 * `reui/dropdown-menu.tsx`).
 *
 * - Popover: `<Popover open onOpenChange><PopoverTrigger asChild>…</PopoverTrigger><PopoverContent>…</PopoverContent>`.
 * - Menu: `<Menu><MenuTrigger asChild><IconButton …/></MenuTrigger><MenuContent><MenuItem onSelect>…` with the
 *   keyboard (arrows, Enter, Escape) and the `menu`/`menuitem` roles. `MenuItem variant="destructive"` for deleting.
 */
export {
  DropdownMenu as Menu,
  DropdownMenuCheckboxItem as MenuCheckboxItem,
  DropdownMenuContent as MenuContent,
  DropdownMenuGroup as MenuGroup,
  DropdownMenuItem as MenuItem,
  DropdownMenuLabel as MenuLabel,
  DropdownMenuRadioGroup as MenuRadioGroup,
  DropdownMenuRadioItem as MenuRadioItem,
  DropdownMenuSeparator as MenuSeparator,
  DropdownMenuSub as MenuSub,
  DropdownMenuSubContent as MenuSubContent,
  DropdownMenuSubTrigger as MenuSubTrigger,
  DropdownMenuTrigger as MenuTrigger,
} from "./reui/dropdown-menu.tsx";
export { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "./reui/popover.tsx";
