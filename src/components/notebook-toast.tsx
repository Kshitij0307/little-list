import type { ReactNode } from "react";
import { Check, X } from "lucide-react";
import styles from "./notebook-toast.module.css";

export function NotebookToast({
  children,
  actionLabel,
  onAction,
  actionDisabled = false,
  onDismiss,
}: {
  children: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  onDismiss: () => void;
}) {
  return (
    <div className={styles.toast} role="status">
      <Check size={16} aria-hidden="true" />
      <span>{children}</span>
      {actionLabel && onAction && (
        <button type="button" disabled={actionDisabled} onClick={onAction}>
          {actionLabel}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={onDismiss}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
