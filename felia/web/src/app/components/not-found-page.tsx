/** What the app shows for an address it does not have: the same as the old `404.html`. */
import type { JSX } from "@solidjs/web";
import styles from "./not-found-page.module.css";

/**
 * The not-found page. «Ir a la biblioteca» is a plain link: the library is a page of its own until it is migrated.
 *
 * @returns the page.
 */
export function NotFoundPage(): JSX.Element {
  return (
    <section class={styles.page}>
      <img src="/icon.svg" alt="" class={styles.icon} />
      <h1 class={`font-serif ${styles.heading}`}>Esta página no existe</h1>
      <p class={styles.text}>
        La dirección no es de ninguna página de Felia. Puede que la hayan sacado o que el link esté mal escrito.
      </p>
      <a href="/" class={`btn-ink ${styles.action}`}>
        Ir a la biblioteca
      </a>
    </section>
  );
}
