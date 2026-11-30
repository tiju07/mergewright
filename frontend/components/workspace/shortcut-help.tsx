"use client";

import { Dialog } from "@/components/workspace/dialog";
import { Kbd } from "@/design-system";

const KEYS: [string[], string][] = [
  [["Ctrl", "K"], "Search runs and jump to a page"],
  [["J"], "Next step in a run"],
  [["K"], "Previous step in a run"],
  [["Space"], "Play or pause a replay"],
  [["?"], "Show this list"],
];

export function ShortcutHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Keyboard shortcuts"
      description="Shortcuts work when no text field has focus."
    >
      <dl className="grid gap-2 px-5 pt-3 pb-5 text-sm">
        {KEYS.map(([keys, what]) => (
          <div
            key={what}
            className="flex items-center justify-between gap-4 border-b border-line pb-2 last:border-0"
          >
            <dt className="text-fg-2">{what}</dt>
            <dd className="flex gap-1">
              {keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
