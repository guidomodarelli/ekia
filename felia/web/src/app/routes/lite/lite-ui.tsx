/**
 * What every Lite screen shares and lives above them: the toasts (with «Deshacer» when it can be undone), the bottom
 * sheets like the iPhone's, and the download to Photos. `LiteShell` creates it once and renders its layers; the screens
 * reach it with `useContext(LiteUiContext)`.
 */
import { For, Show, createContext, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ApiError } from "../../api/api-client.ts";
import { messageForPerson } from "../../components/api-error-notice.tsx";
import { TOAST_MS, UNDO_TOAST_MS } from "./lite-constants.ts";
import { DownloadSheet, type DownloadItem } from "./download-sheet.tsx";
import styles from "./lite.module.css";

/** One option of a bottom sheet. */
export interface SheetOption {
  label: string;
  danger?: boolean;
}

/** What a bottom sheet shows: a title, a text, a field (to rename) and its options. «Cancelar» is always there. */
export interface SheetRequest {
  title?: string;
  text?: string;
  fieldValue?: string;
  options: SheetOption[];
}

/** What the person chose: the option's index and the field's text. `null` when they cancelled. */
export interface SheetAnswer {
  index: number;
  value: string | null;
}

/** Lite's shared layers. */
export interface LiteUi {
  /** A short message at the top. */
  toast(text: string, durationMs?: number): void;
  /** A message with a «Deshacer» button for 8 s. */
  toastWithUndo(text: string, undo: () => void | Promise<void>): void;
  /** Opens a bottom sheet and waits for the choice. */
  ask(request: SheetRequest): Promise<SheetAnswer | null>;
  /** Downloads the videos and offers to save them to Photos. `onSaved` runs when the person saved them. */
  download(items: DownloadItem[], onSaved?: () => void): void;
}

export const LiteUiContext = createContext<LiteUi>();

/**
 * The reason to put in a toast for a failed call: Felia's own words when it sent them (the 409 of a locked status says
 * why), the full message otherwise.
 *
 * @param error what the call threw.
 * @returns the text.
 */
export function reasonOf(error: unknown): string {
  if (error instanceof ApiError && error.serverMessage) return error.serverMessage;
  return messageForPerson(error);
}

interface ToastState {
  id: number;
  text: string;
  undo?: () => void | Promise<void>;
}

interface OpenSheet extends SheetRequest {
  id: number;
  resolve: (answer: SheetAnswer | null) => void;
}

interface OpenDownload {
  id: number;
  items: DownloadItem[];
  onSaved?: () => void;
}

/**
 * Creates the shared layers: the API the screens use and the element that draws them.
 *
 * @returns `ui` (for the context) and `Layers` (to render once, after the screen).
 */
export function createLiteUi(): { ui: LiteUi; Layers: () => JSX.Element } {
  const [toastState, setToastState] = createSignal<ToastState | null>(null);
  const [sheet, setSheet] = createSignal<OpenSheet | null>(null);
  const [downloadState, setDownloadState] = createSignal<OpenDownload | null>(null);
  let nextId = 1;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  const showToast = (state: Omit<ToastState, "id">, durationMs: number): void => {
    const id = nextId++;
    clearTimeout(toastTimer);
    setToastState({ id, ...state });
    toastTimer = setTimeout(() => setToastState((current) => (current?.id === id ? null : current)), durationMs);
  };

  const ui: LiteUi = {
    toast: (text, durationMs = TOAST_MS) => showToast({ text }, durationMs),
    toastWithUndo: (text, undo) => showToast({ text, undo }, UNDO_TOAST_MS),
    ask: (request) =>
      new Promise((resolve) => {
        sheet()?.resolve(null);
        setSheet({ ...request, id: nextId++, resolve });
      }),
    download: (items, onSaved) => {
      if (downloadState() || items.length === 0) return;
      setDownloadState({ id: nextId++, items, ...(onSaved ? { onSaved } : {}) });
    },
  };

  const finishSheet = (current: OpenSheet, answer: SheetAnswer | null): void => {
    setSheet(null);
    current.resolve(answer);
  };

  const Layers = (): JSX.Element => (
    <>
      <Show when={sheet()} keyed>
        {(current) => <BottomSheet sheet={current} onFinish={(answer) => finishSheet(current, answer)} />}
      </Show>
      <Show when={downloadState()} keyed>
        {(current) => (
          <DownloadSheet
            items={current.items}
            onToast={ui.toast}
            onClose={(saved) => {
              setDownloadState(null);
              if (saved) current.onSaved?.();
            }}
          />
        )}
      </Show>
      <Show when={toastState()} keyed>
        {(current) => (
          <div class={[styles.toast, !!current.undo && styles.toastWithAction]} role="status">
            <span>{current.text}</span>
            <Show when={current.undo}>
              {(undo) => (
                <button
                  type="button"
                  class={styles.toastAction}
                  onClick={() => {
                    setToastState(null);
                    void undo()();
                  }}
                >
                  Deshacer
                </button>
              )}
            </Show>
          </div>
        )}
      </Show>
    </>
  );

  return { ui, Layers };
}

/** How long the sheet's entrance animation takes before its field gets the focus. */
const SHEET_FOCUS_DELAY_MS = 280;

function BottomSheet(props: { sheet: OpenSheet; onFinish: (answer: SheetAnswer | null) => void }): JSX.Element {
  // the field (a rename starts with the current title); its text is read when choosing, as the person left it
  let field: HTMLInputElement | undefined;
  const hasField = () => props.sheet.fieldValue !== undefined;
  const choose = (index: number) => props.onFinish({ index, value: hasField() ? (field?.value ?? "") : null });
  const focusField = (element: HTMLInputElement): void => {
    field = element;
    setTimeout(() => {
      element.focus();
      element.select();
    }, SHEET_FOCUS_DELAY_MS);
  };
  return (
    <div class={styles.sheet} role="dialog" aria-modal="true" aria-label={props.sheet.title ?? props.sheet.text ?? ""}>
      <div class={styles.backdrop} onClick={() => props.onFinish(null)} />
      <div class={styles.sheetBody}>
        <div class={styles.sheetBlock}>
          <Show when={props.sheet.title || props.sheet.text}>
            <p class={styles.sheetTitle}>
              <Show when={props.sheet.title}>
                <b>{props.sheet.title}</b>
              </Show>
              {props.sheet.text ?? ""}
            </p>
          </Show>
          <Show when={hasField()}>
            <input
              ref={focusField}
              class={styles.sheetField}
              value={props.sheet.fieldValue}
              maxlength="200"
              enterkeyhint="done"
              aria-label={props.sheet.title ?? "Texto"}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  choose(0);
                }
              }}
            />
          </Show>
          <For each={props.sheet.options}>
            {(option, index) => (
              <button
                type="button"
                class={[styles.sheetOption, !!option.danger && styles.sheetDanger]}
                onClick={() => choose(index())}
              >
                {option.label}
              </button>
            )}
          </For>
        </div>
        <button type="button" class={styles.sheetCancel} onClick={() => props.onFinish(null)}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
