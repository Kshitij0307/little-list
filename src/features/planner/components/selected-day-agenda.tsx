import Link from "next/link";
import type { ReactNode, Ref } from "react";
import { Button } from "@/components/ui/button";
import styles from "./planner.module.css";

type AgendaEntry = { id: string };

export function SelectedDayAgenda<T extends AgendaEntry>({
  dateLabel,
  href,
  entries,
  renderEntry,
  previewRef,
  emptyMessage = "Nothing planned for this day.",
}: {
  dateLabel: string;
  href: string;
  entries: T[];
  renderEntry(entry: T): ReactNode;
  previewRef?: Ref<HTMLElement>;
  emptyMessage?: string;
}) {
  return (
    <section className={styles.selectedAgenda} ref={previewRef}>
      <div className={styles.selectedAgendaHeader}>
        <h2 aria-live="polite">{dateLabel}</h2>
        <Button variant="outline" asChild>
          <Link href={href}>Open day</Link>
        </Button>
      </div>
      {entries.length ? (
        <ul>{entries.map((entry) => renderEntry(entry))}</ul>
      ) : (
        <p className={styles.empty}>{emptyMessage}</p>
      )}
    </section>
  );
}
