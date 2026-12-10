"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { signOut } from "../server/actions";
import { AuthSubmitButton } from "./auth-submit-button";
import styles from "./auth.module.css";

export function AccountMenu({
  email,
  mode,
}: {
  email?: string;
  mode: "cloud" | "local";
}) {
  const [confirming, setConfirming] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const copyId = useId();
  const emailId = useId();

  useEffect(() => {
    if (!confirming) return;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, [confirming]);

  return (
    <div className={styles.account}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setConfirming(true)}
      >
        Sign out
      </Button>
      {confirming && (
        <dialog
          ref={dialog}
          className={styles.signOutDialog}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={`${copyId} ${emailId}`}
          onCancel={() => setConfirming(false)}
          onClose={() => setConfirming(false)}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            const isBackdrop =
              event.clientX < bounds.left ||
              event.clientX > bounds.right ||
              event.clientY < bounds.top ||
              event.clientY > bounds.bottom;
            if (isBackdrop) setConfirming(false);
          }}
        >
          <p className={styles.signOutEyebrow}>
            {mode === "local" ? "Local preview" : "Your account"}
          </p>
          <h2 id={titleId}>Sign out?</h2>
          <p id={copyId} className={styles.signOutCopy}>
            You’re signed in as
          </p>
          <p id={emailId} className={styles.accountAddress}>
            {email ?? "Your account"}
          </p>
          <div className={styles.signOutActions}>
            <Button
              type="button"
              variant="outline"
              autoFocus
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
            {mode === "local" ? (
              <Button
                type="button"
                variant="danger"
                onClick={() => setConfirming(false)}
              >
                Sign out
              </Button>
            ) : (
              <form action={signOut} data-navigation-form>
                <AuthSubmitButton variant="danger" pendingLabel="Signing out…">
                  Sign out
                </AuthSubmitButton>
              </form>
            )}
          </div>
        </dialog>
      )}
    </div>
  );
}
