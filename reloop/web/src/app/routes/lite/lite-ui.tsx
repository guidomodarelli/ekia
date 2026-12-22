/**
 * What every Lite screen shares and lives above them: the notices (the app's `notify`, at the top of the phone's
 * screen), the bottom sheets like the iPhone's, and the download to Photos. `LiteUiProvider` holds them once, in the
 * shell; the screens reach them with {@link useLiteUi}.
 */
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { notify } from "../../../ui/toaster.tsx";
import { ActionSheet, type SheetAnswer, type SheetRequest } from "./action-sheet.tsx";
import { DownloadSheet, type DownloadItem } from "./download-sheet.tsx";

export type { SheetAnswer, SheetOption, SheetRequest } from "./action-sheet.tsx";

/** Lite's shared layers. */
export interface LiteUi {
  /** A short message. */
  toast(text: string, durationMs?: number): void;
  /** A message with a «Deshacer» button for 8 s. */
  toastWithUndo(text: string, undo: () => void | Promise<void>): void;
  /** Something that failed: it stays until the person closes it. */
  fail(text: string): void;
  /** Opens a bottom sheet and waits for the choice. */
  ask(request: SheetRequest): Promise<SheetAnswer | null>;
  /** Downloads the videos and offers to save them to Photos. `onSaved` runs when the person saved them. */
  download(items: DownloadItem[], onSaved?: () => void): void;
}

const LiteUiContext = createContext<LiteUi | null>(null);

interface OpenSheet {
  id: number;
  request: SheetRequest;
}

interface OpenDownload {
  id: number;
  items: DownloadItem[];
  onSaved: (() => void) | undefined;
}

/**
 * Holds the shared layers and draws them after the screen.
 *
 * @param props the screen.
 * @returns the provider.
 */
export function LiteUiProvider({ children }: { children: ReactNode }) {
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const [downloadState, setDownloadState] = useState<OpenDownload | null>(null);
  // the open sheet and who waits for its answer (a new sheet answers the previous one with null)
  const pendingAnswer = useRef<{ id: number; resolve: (answer: SheetAnswer | null) => void } | null>(null);
  const nextId = useRef(1);

  /** Answers for the sheet `id`, only while it is the open one: its check may finish after it was cancelled. */
  const finishSheet = (id: number, answer: SheetAnswer | null): void => {
    const pending = pendingAnswer.current;
    if (pending?.id !== id) return;
    pendingAnswer.current = null;
    setSheet(null);
    pending.resolve(answer);
  };

  const ui: LiteUi = {
    toast: (text, durationMs) => notify.info(text, durationMs),
    toastWithUndo: (text, undo) => notify.undoable(text, undo),
    fail: (text) => notify.error(text),
    ask: (request) =>
      new Promise((resolve) => {
        const id = nextId.current++;
        pendingAnswer.current?.resolve(null);
        pendingAnswer.current = { id, resolve };
        setSheet({ id, request });
      }),
    download: (items, onSaved) => {
      if (items.length === 0) return;
      setDownloadState((current) => current ?? { id: nextId.current++, items, onSaved });
    },
  };

  return (
    <LiteUiContext value={ui}>
      {children}
      {sheet ? (
        <ActionSheet key={sheet.id} request={sheet.request} onFinish={(answer) => finishSheet(sheet.id, answer)} />
      ) : null}
      {downloadState ? (
        <DownloadSheet
          key={downloadState.id}
          items={downloadState.items}
          onToast={ui.toast}
          onClose={(saved) => {
            setDownloadState(null);
            if (saved) downloadState.onSaved?.();
          }}
        />
      ) : null}
    </LiteUiContext>
  );
}

/**
 * Lite's shared layers.
 *
 * @returns what the shell's provider holds.
 * @throws when used outside `LiteUiProvider` (every Lite screen is inside `LiteShell`).
 */
export function useLiteUi(): LiteUi {
  const ui = useContext(LiteUiContext);
  if (!ui) throw new Error("useLiteUi: falta <LiteUiProvider> (lo pone LiteShell)");
  return ui;
}

/**
 * Whether a sheet, a drawer or a dialog of Lite is open now (the pull to refresh waits for it to close).
 *
 * @returns true while one floats over the screen.
 */
export const isLayerOpen = (): boolean => !!document.querySelector("[data-modal-open]");
