/** The player's icons (the same drawings as the old page). */
import { Match, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";

/** The icons' names. */
export type PlayerIconName =
  "play" | "pause" | "volume" | "muted" | "fullscreen" | "fullscreenExit" | "fillWindow" | "fillWindowExit" | "gauge";

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "2",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
} as const;

/**
 * One icon, 24×24, in the color of the text.
 *
 * @param props the icon's name.
 * @returns the SVG.
 */
export function PlayerIcon(props: { name: PlayerIconName }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <Switch>
        <Match when={props.name === "play"}>
          <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
        </Match>
        <Match when={props.name === "pause"}>
          <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" />
        </Match>
        <Match when={props.name === "volume"}>
          <g {...STROKE}>
            <path d="M11 5 6 9H3v6h3l5 4z" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
          </g>
        </Match>
        <Match when={props.name === "muted"}>
          <g {...STROKE}>
            <path d="M11 5 6 9H3v6h3l5 4z" />
            <path d="m16 9 5 6M21 9l-5 6" />
          </g>
        </Match>
        <Match when={props.name === "fullscreen"}>
          <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" />
        </Match>
        <Match when={props.name === "fullscreenExit"}>
          <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none" stroke="currentColor" stroke-width="2" />
        </Match>
        <Match when={props.name === "fillWindow"}>
          <g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
            <rect x="2.5" y="4.5" width="19" height="15" rx="2" />
            <path d="M7 11V8.5h3M17 11V8.5h-3M7 13v2.5h3M17 13v2.5h-3" />
          </g>
        </Match>
        <Match when={props.name === "fillWindowExit"}>
          <g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
            <rect x="2.5" y="4.5" width="19" height="15" rx="2" />
            <path d="M10 8.5V11H7M14 8.5V11h3M10 15.5V13H7M14 15.5V13h3" />
          </g>
        </Match>
        <Match when={props.name === "gauge"}>
          <g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M4.5 17a8.5 8.5 0 1 1 15 0" />
            <path d="m12 13.5 4-4.5" />
          </g>
        </Match>
      </Switch>
    </svg>
  );
}
