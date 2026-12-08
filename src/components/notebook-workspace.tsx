"use client";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { TaskWorkspace } from "@/features/tasks/components/task-workspace";
import { NotebookHeader } from "./notebook-header";

export function NotebookWorkspace({
  children,
  account,
}: {
  children: ReactNode;
  account?: ReactNode;
}) {
  if (usePathname() === "/planner") {
    return (
      <>
        <NotebookHeader planner account={account} />
        {children}
      </>
    );
  }
  return <TaskWorkspace account={account}>{children}</TaskWorkspace>;
}
