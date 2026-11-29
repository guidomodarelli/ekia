/** A section's heading in the library: its name, how many items it has and a thin line to the right. */
import type { JSX } from "@solidjs/web";
import styles from "./library.module.css";

/**
 * The heading.
 *
 * @param props the section's name and count.
 * @returns the heading.
 */
export function SectionHeading(props: { title: string; count: number }): JSX.Element {
  return (
    <div class={styles.sectionHeading}>
      <h2 class={`label ${styles.sectionTitle}`}>
        {props.title} <span class={styles.sectionCount}>{props.count}</span>
      </h2>
      <span class={styles.sectionRule} aria-hidden="true" />
    </div>
  );
}
