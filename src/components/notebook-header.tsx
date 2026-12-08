import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "./brand";
import { ThemeMenu } from "./theme-menu";
import styles from "./notebook-header.module.css";

export function NotebookHeader({
  account,
  planner = false,
}: {
  account?: ReactNode;
  planner?: boolean;
}) {
  return (
    <header className={styles.header}>
      <Link href="/" aria-label="Little list home">
        <Brand />
      </Link>
      <nav className={styles.navigation} aria-label="Notebook">
        <Link href="/" aria-current={planner ? undefined : "page"}>
          Tasks
        </Link>
        <Link href="/planner" aria-current={planner ? "page" : undefined}>
          Planner
        </Link>
      </nav>
      <div className={styles.actions}>
        <ThemeMenu />
        {account}
      </div>
    </header>
  );
}
