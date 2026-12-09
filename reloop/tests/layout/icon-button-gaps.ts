/**
 * The buttons and links of only an icon that still have no tooltip, by screen: the debt the rule «Íconos y tooltips»
 * (`AGENTS.md`, «Lo principal primero») found when its check was written. The check fails for a control that is NOT in
 * this list (a new icon button without tooltip) and for an entry that now HAS its tooltip (take it out): the list only
 * shrinks. Each name is the control's accessible name with the title between « » as «título» and each number as N.
 *
 * Fix one by using `IconButton` (`web/src/ui/button.tsx`) or wrapping it in `Tooltip` (`web/src/ui/tooltip.tsx`), then
 * delete its line here. Lite is touch: it has no hover, so a tooltip there only shows on keyboard focus.
 */

/** What every screen has around it: the logo link of the sidebar and the «Claude atento» dock (`web/src/attentive-dock`). */
export const CHROME_WITHOUT_TOOLTIP: readonly string[] = ["Reloop, ir a la biblioteca", "Claude atento: Apagado"];

/** Control names without tooltip, by the route of the screen they are on. */
export const ICON_BUTTONS_WITHOUT_TOOLTIP: Readonly<Record<string, readonly string[]>> = {
  "/": ["Fijar arriba «título»", "Copiar el link de «título»", "Más opciones de «título»"],
  "/preproduction": ["Más acciones"],
  "/scale": ["Opciones de Mate en N segundos"],
  "/v/$id": [
    "Abrir el menú",
    "Biblioteca",
    "Más opciones",
    "Reproducir",
    "Silenciar",
    "Llenar la ventana (V)",
    "Pantalla completa",
    "Dictar",
  ],
  "/lite/v/$id": [
    "Volver",
    "Comentarios",
    "Reproducir",
    "Reproducir o pausar",
    "Rectángulo",
    "Círculo",
    "Rojo",
    "Verde",
    "Dictar",
  ],
  "/lite/g/$id": ["Volver"],
  "/lite/h/$id": ["Volver"],
};

/**
 * A control's name as the list above writes it.
 *
 * @param accessibleName what the page calls the control.
 * @returns the name with its title and numbers replaced.
 */
export function gapNameOf(accessibleName: string): string {
  return accessibleName.replace(/«[^»]*»/g, "«título»").replace(/\d+/g, "N");
}
