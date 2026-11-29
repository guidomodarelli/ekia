/**
 * «Tus guiones»: one row per script (title, length, words, hooks, when Claude wrote it and whether it is recorded),
 * with a trash button and a check to select several. With a selection, a click (or Shift/⌘/Ctrl+click on a row)
 * selects instead of opening, and a bar at the bottom deletes them all or picks all or none.
 */
import { For, Show, createMemo, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { ScriptSummary } from "../../api/queries/scripts.ts";
import { CheckIcon, SelectIcon, TrashIcon } from "../../components/icons.tsx";
import { formatScriptDate, scriptHtml } from "./script-text.ts";
import styles from "./preproduction.module.css";

/** The selected scripts, with the last one touched as the anchor for Shift. */
export interface ScriptSelection {
  ids: () => string[];
  has: (id: string) => boolean;
  /** Toggles one, or with `range` selects from the anchor to it (`add` keeps what was selected). */
  pick: (id: string, order: readonly string[], options: { range: boolean; add: boolean }) => void;
  setAll: (ids: readonly string[]) => void;
  clear: () => void;
  /** Drops the ids that are no longer in the list. */
  keepOnly: (ids: readonly string[]) => void;
}

/** Creates an empty selection. */
export function createScriptSelection(): ScriptSelection {
  const [ids, setIds] = createSignal<string[]>([]);
  let anchor: string | null = null;
  return {
    ids,
    has: (id) => ids().includes(id),
    pick: (id, order, { range, add }) => {
      if (range) {
        const from = anchor && order.includes(anchor) ? anchor : id;
        const positions = [order.indexOf(from), order.indexOf(id)];
        const [start, end] = [Math.min(...positions), Math.max(...positions)];
        const inRange = order.slice(start, end + 1);
        setIds((current) => [...new Set([...(add ? current : []), ...inRange])]);
        anchor = from;
      } else {
        setIds((current) => (current.includes(id) ? current.filter((one) => one !== id) : [...current, id]));
        anchor = id;
      }
    },
    setAll: (all) => setIds([...all]),
    clear: () => {
      setIds([]);
      anchor = null;
    },
    keepOnly: (present) => setIds((current) => current.filter((id) => present.includes(id))),
  };
}

/** A row's second line: «30 s · 60 palabras · 2 ganchos · hoy 14:05». */
const metaOf = (script: ScriptSummary): string =>
  [
    `${script.segundos ?? "–"} s`,
    `${script.palabras ?? 0} palabras`,
    (script.ganchos ?? 1) > 1 ? `${script.ganchos} ganchos` : "",
    script.creado ? formatScriptDate(script.creado) : "",
  ]
    .filter(Boolean)
    .join(" · ");

/**
 * The list.
 *
 * @param props the scripts, the open one, the selection, how to open one and how to delete.
 * @returns the section, or nothing without scripts.
 */
export function ScriptList(props: {
  scripts: readonly ScriptSummary[];
  openId: string | null;
  selection: ScriptSelection;
  onOpen: (id: string) => void;
  onDelete: (ids: string[]) => void;
}): JSX.Element {
  const order = createMemo(() => props.scripts.map((script) => script.id));
  const toRecord = () => props.scripts.filter((script) => script.estado !== "grabado").length;
  function onRowClick(event: MouseEvent, id: string): void {
    const modifier = event.metaKey || event.ctrlKey;
    if (event.shiftKey || modifier || props.selection.ids().length) {
      event.preventDefault();
      props.selection.pick(id, order(), {
        range: event.shiftKey,
        add: modifier || props.selection.ids().length > 0,
      });
      return;
    }
    props.onOpen(id);
  }

  return (
    <Show when={props.scripts.length}>
      <section class={styles.listSection}>
        <div class={styles.listHead}>
          <h2 class={styles.listTitle}>Tus guiones</h2>
          <p class={styles.listCount}>{toRecord()} por grabar</p>
        </div>
        <ul class={styles.list} aria-label="Tus guiones">
          <For each={props.scripts} keyed={(script) => script.id}>
            {(script) => (
              <li
                class={[
                  styles.row,
                  props.openId === script().id && styles.rowOpen,
                  props.selection.has(script().id) && styles.rowSelected,
                ]}
                data-id={script().id}
                onMouseDown={(event) => {
                  if (event.shiftKey) event.preventDefault(); // so Shift does not select text
                }}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={props.selection.has(script().id) ? "true" : "false"}
                  class={styles.rowCheck}
                  title="Elegir (con Shift elegís varios seguidos)"
                  aria-label="Elegir este guion"
                  onClick={(event) => props.selection.pick(script().id, order(), { range: event.shiftKey, add: true })}
                >
                  <CheckIcon />
                </button>
                <button type="button" class={styles.rowOpenButton} onClick={(event) => onRowClick(event, script().id)}>
                  <span class={styles.rowText}>
                    <span class={styles.rowTitle} innerHTML={scriptHtml(script().titulo) || "Guion sin título"} />
                    <span class={styles.rowMeta}>{metaOf(script())}</span>
                  </span>
                  <span class={[styles.chip, script().estado === "grabado" ? styles.chipOk : styles.chipWarn]}>
                    {script().estado === "grabado" ? "Grabado" : "Por grabar"}
                  </span>
                </button>
                <button
                  type="button"
                  class={styles.rowTrash}
                  title="Borrar este guion"
                  aria-label="Borrar este guion"
                  onClick={() => props.onDelete([script().id])}
                >
                  <TrashIcon />
                </button>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

/**
 * The bar at the bottom while scripts are selected.
 *
 * @param props the selection, all the scripts' ids and how to delete.
 * @returns the toolbar.
 */
export function ScriptBulkBar(props: {
  selection: ScriptSelection;
  allIds: readonly string[];
  onDelete: (ids: string[]) => void;
}): JSX.Element {
  const count = () => props.selection.ids().length;
  const allChosen = () => count() > 0 && count() === props.allIds.length;
  return (
    <div class={styles.bulk} role="toolbar" aria-label="Guiones seleccionados">
      <span class={styles.bulkCount}>
        {count() === 1 ? "1 guion seleccionado" : `${count()} guiones seleccionados`}
      </span>
      <button
        type="button"
        onClick={() => (allChosen() ? props.selection.clear() : props.selection.setAll(props.allIds))}
      >
        <SelectIcon />
        {allChosen() ? "Ninguno" : "Elegir todos"}
      </button>
      <button type="button" class={styles.bulkDelete} onClick={() => props.onDelete(props.selection.ids())}>
        <TrashIcon />
        Borrar
      </button>
      <button type="button" class={styles.bulkCancel} onClick={() => props.selection.clear()}>
        Cancelar
      </button>
    </div>
  );
}
