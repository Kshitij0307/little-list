"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import fields from "@/components/ui/fields.module.css";
import { useUnsavedChangesGuard } from "@/components/unsaved-changes-provider";
import styles from "./planner.module.css";

export function PlannerDialog({
  title,
  submitLabel,
  cancelLabel = "Cancel",
  submitVariant = "default",
  hasChanges = false,
  footer,
  hideCloseButton = false,
  children,
  error,
  busy,
  paused,
  close,
  submit,
}: {
  title: string;
  submitLabel: string;
  cancelLabel?: string;
  submitVariant?: "default" | "danger";
  hasChanges?: boolean;
  footer?: ReactNode;
  hideCloseButton?: boolean;
  children: ReactNode;
  error: string;
  busy: boolean;
  paused: boolean;
  close(): void;
  submit(event: FormEvent<HTMLFormElement>): void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [dirty, setDirty] = useState(false);
  useUnsavedChangesGuard(dirty || hasChanges);

  useEffect(() => {
    if (paused) return;
    const element = dialog.current;
    element?.showModal();
    heading.current?.focus();
    return () => element?.close();
  }, [paused]);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        className={styles.editor}
        onSubmit={(event) => {
          if (busy || paused) event.preventDefault();
          else submit(event);
        }}
        onChange={() => setDirty(true)}
        data-overlay-boundary
      >
        <header className={styles.editorHeader}>
          <div>
            <p className={styles.overline}>Your plan</p>
            <h2 id={id} ref={heading} tabIndex={-1}>
              {title}
            </h2>
          </div>
          {!hideCloseButton && (
            <Button
              aria-label="Close"
              type="button"
              size="icon"
              variant="ghost"
              disabled={busy}
              onClick={close}
            >
              <X size={18} />
            </Button>
          )}
        </header>
        <div className={styles.editorBody}>
          {children}
          {error && (
            <p className={fields["form-error"]} role="alert">
              {error}
            </p>
          )}
        </div>
        <footer className={styles.editorFooter}>
          {footer ?? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={close}
              >
                {cancelLabel}
              </Button>
              <Button type="submit" variant={submitVariant} disabled={busy}>
                {busy ? "Saving…" : submitLabel}
              </Button>
            </>
          )}
        </footer>
      </form>
    </dialog>
  );
}
