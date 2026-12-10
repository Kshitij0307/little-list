"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

type ButtonVariant = "default" | "secondary" | "outline" | "ghost" | "danger";

export function AuthSubmitButton({
  children,
  pendingLabel,
  small = false,
  variant,
}: {
  children: React.ReactNode;
  pendingLabel: string;
  small?: boolean;
  variant?: ButtonVariant;
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      size={small ? "sm" : "default"}
      variant={variant ?? (small ? "ghost" : "default")}
      disabled={pending}
    >
      {pending ? pendingLabel : children}
    </Button>
  );
}
