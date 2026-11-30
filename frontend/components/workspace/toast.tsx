"use client";

import { useSyncExternalStore } from "react";

import { Dot, type Tone } from "@/design-system";

/** A small toast queue: one live region, newest last, each message gone after a few seconds. */
type Toast = { id: number; text: string; tone: Tone };

let toasts: Toast[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(text: string, tone: Tone = "success") {
  const id = ++seq;
  toasts = [...toasts.slice(-2), { id, text, tone }];
  emit();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emit();
  }, 4500);
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function Toaster() {
  const list = useSyncExternalStore(
    subscribe,
    () => toasts,
    () => toasts,
  );
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 grid justify-items-end gap-2 sm:left-auto sm:w-96"
    >
      {list.map((t) => (
        <p
          key={t.id}
          className="pointer-events-auto flex w-full items-start gap-2.5 rounded-lg border border-line bg-surface px-4 py-3 text-sm text-fg shadow-pop"
        >
          <Dot tone={t.tone} className="mt-2" />
          {t.text}
        </p>
      ))}
    </div>
  );
}
