import type { ReactNode } from "react";
import styles from "./notebook-footer.module.css";

export function NotebookFooter({
  status,
  note,
  bleed = false,
  alignEnd = false,
}: {
  status?: ReactNode;
  note: ReactNode;
  bleed?: boolean;
  alignEnd?: boolean;
}) {
  return (
    <footer
      className={`${styles.footer}${bleed ? ` ${styles.bleed}` : ""}${alignEnd ? ` ${styles.alignEnd}` : ""}`}
    >
      <span className={styles.status} role="status">
        {status}
      </span>
      <span className={styles.note}>{note}</span>
    </footer>
  );
}
