"use client";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { TaskWorkspace } from "@/features/tasks/components/task-workspace";
import { NotebookHeader } from "./notebook-header";
import styles from "./notebook-workspace.module.css";

export function NotebookWorkspace({
  children,
  account,
}: {
  children: ReactNode;
  account?: ReactNode;
}) {
  if (usePathname() === "/planner") {
    return (
      <div className={styles.plannerShell}>
        <NotebookHeader planner account={account} />
        {children}
      </div>
    );
  }
  return <TaskWorkspace account={account}>{children}</TaskWorkspace>;
}
