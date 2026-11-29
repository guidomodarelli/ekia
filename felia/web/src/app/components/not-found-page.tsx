/** What the app shows for an address it does not have: the same as the old `404.html`. */
import { Link } from "@tanstack/solid-router";
import type { JSX } from "@solidjs/web";
import styles from "./not-found-page.module.css";

/**
 * The not-found page. «Ir a la biblioteca» goes with the router (the library is in the app).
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
      <Link to="/" class={`btn-ink ${styles.action}`}>
        Ir a la biblioteca
      </Link>
    </section>
  );
}
