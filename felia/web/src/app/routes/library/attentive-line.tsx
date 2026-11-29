/**
 * A video's state with «Claude atento» in the library: a light and a short text (pedido, trabajando, listo, no pudo),
 * with no box. When Claude finished a new version, a link to it. In the list it goes next to the name, cut to fit (the
 * full text is in its tooltip).
 */
import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { VIDEO_ATTENTIVE_TEXTS, type VideoAttentiveDescription } from "../../../comun/attentive-status.ts";
import styles from "./library.module.css";

/**
 * The line, or nothing when nothing was asked for the video.
 *
 * @param props the description, whether it goes in a list row, and what opening the new version does.
 * @returns the line.
 */
export function AttentiveLine(props: {
  description: VideoAttentiveDescription | null;
  compact?: boolean;
  onOpenNewVersion: (address: string) => void;
}): JSX.Element {
  return (
    <Show when={props.description}>
      {(description) => (
        <span
          class={styles.attentive}
          data-state={description().estado}
          data-compact={props.compact ? "" : undefined}
          title={description().detalle}
        >
          <i aria-hidden="true" />
          <span class={styles.attentiveText}>{description().chip}</span>
          <Show when={!props.compact && description().nueva}>
            {(address) => (
              <button
                type="button"
                class={styles.attentiveLink}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  props.onOpenNewVersion(address());
                }}
              >
                {VIDEO_ATTENTIVE_TEXTS.listo.verVersion}
              </button>
            )}
          </Show>
        </span>
      )}
    </Show>
  );
}
