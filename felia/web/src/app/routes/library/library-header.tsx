/** The library's top bar: the search (every folder), «Nuevo video» and the account button. */
import type { JSX } from "@solidjs/web";
import { SearchIcon } from "../../components/icons.tsx";
import { initials } from "./library-format.ts";
import styles from "./library.module.css";

/**
 * The bar's controls (the sidebar layout puts them next to its menu button).
 *
 * @param props the search text and what typing does, what «Nuevo video» does, the owner's name and the account menu.
 * @returns the controls.
 */
export function LibraryHeader(props: {
  query: string;
  onQuery: (text: string) => void;
  onNewVideo: () => void;
  ownerName: string | null;
  onAccount: (anchor: HTMLElement) => void;
}): JSX.Element {
  return (
    <>
      <label class={styles.search}>
        <SearchIcon />
        <input
          type="search"
          class={styles.searchInput}
          placeholder="Buscar en todas las carpetas"
          aria-label="Buscar en todas las carpetas"
          value={props.query}
          onInput={(event) => props.onQuery(event.currentTarget.value)}
        />
      </label>
      <div class={styles.headerActions}>
        <button type="button" class={`btn-rec ${styles.newVideo}`} onClick={() => props.onNewVideo()}>
          <span class={styles.recDot} aria-hidden="true" />
          Nuevo video
        </button>
        <button
          type="button"
          class={styles.account}
          title="Tu cuenta"
          aria-label="Tu cuenta"
          onClick={(event) => props.onAccount(event.currentTarget)}
        >
          {props.ownerName ? initials(props.ownerName) : "··"}
        </button>
      </div>
    </>
  );
}
