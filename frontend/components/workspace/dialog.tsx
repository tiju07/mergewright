"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

import { IconButton, cn } from "@/design-system";

type Placement = "center" | "left" | "right" | "bottom";

const PLACEMENT: Record<Placement, string> = {
  center: "m-auto w-[min(92vw,32rem)] rounded-xl border",
  left: "my-0 ml-0 h-dvh max-h-dvh w-[85vw] max-w-80 border-r",
  right: "my-0 mr-0 ml-auto h-dvh max-h-dvh w-full max-w-xl border-l",
  bottom: "mx-0 mb-0 mt-auto max-h-[88dvh] w-full max-w-none rounded-t-xl border-t",
};

/**
 * Native modal <dialog>: focus trap, Escape and the backdrop come from the browser. Used for the
 * phone navigation drawer, the step drawer, confirmations, the command palette and shortcut help.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  placement = "center",
  role,
  hideTitle,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  placement?: Placement;
  role?: "alertdialog";
  hideTitle?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      role={role}
      aria-labelledby={`${id}-t`}
      aria-describedby={description ? `${id}-d` : undefined}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        "max-w-none border-line bg-surface p-0 text-fg-2 shadow-pop",
        PLACEMENT[placement],
        className,
      )}
    >
      {open ? (
        <div className="flex max-h-[inherit] flex-col">
          <div
            className={cn("flex items-start justify-between gap-3 px-5 pt-4", hideTitle ? "sr-only" : "pb-1")}
          >
            <div className="min-w-0">
              <h2 id={`${id}-t`} className="text-[15px] font-medium tracking-tight text-fg">
                {title}
              </h2>
              {description ? (
                <p id={`${id}-d`} className="mt-0.5 text-sm text-fg-muted">
                  {description}
                </p>
              ) : null}
            </div>
            <IconButton label="Close" onClick={onClose} className="shrink-0 border-transparent">
              <X className="size-4" aria-hidden />
            </IconButton>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </div>
      ) : null}
    </dialog>
  );
}
