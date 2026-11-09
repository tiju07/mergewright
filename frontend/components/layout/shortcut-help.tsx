"use client";

import { useEffect, useState } from "react";

import { OPEN_SHORTCUTS } from "@/components/layout/command-palette";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { useHotkeys } from "@/lib/hooks/use-hotkeys";

const SHORTCUTS: [string[], string][] = [
  [["⌘", "K"], "Open the command palette (Ctrl+K on Windows and Linux)"],
  [["j"], "Next step in a run timeline"],
  [["k"], "Previous step in a run timeline"],
  [["Enter"], "Open the selected step"],
  [["Space"], "Play or pause a replay"],
  [["?"], "Show this help"],
];

export function ShortcutHelp() {
  const [open, setOpen] = useState(false);
  useHotkeys({ "?": () => setOpen(true) });
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_SHORTCUTS, onOpen);
    return () => window.removeEventListener(OPEN_SHORTCUTS, onOpen);
  }, []);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Shortcuts are off while you're typing in a field.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-3 text-sm">
          {SHORTCUTS.map(([keys, label]) => (
            <div key={label} className="contents">
              <dt className="flex gap-1">
                {keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </dt>
              <dd className="text-muted-foreground">{label}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
