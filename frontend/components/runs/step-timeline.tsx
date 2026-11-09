"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { StepRow } from "@/components/runs/step-row";
import { Button } from "@/components/ui/button";
import type { Step } from "@/lib/api/client";
import { useHotkeys } from "@/lib/hooks/use-hotkeys";

interface Props {
  steps: Step[];
  selectedIdx: number | null;
  onSelect: (idx: number) => void;
  onOpen: (idx: number) => void;
  live: boolean;
  /** Scroll container height; the list virtualises inside it. */
  className?: string;
}

const FOLLOW_SLACK_PX = 80;

export function StepTimeline({ steps, selectedIdx, onSelect, onOpen, live, className }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  const virtualizer = useVirtualizer({
    count: steps.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 56,
    overscan: 8,
    getItemKey: (i) => steps[i]?.idx ?? i,
  });

  // Auto-follow new steps while the reader is at the bottom; pause when they scroll up.
  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_SLACK_PX);
  }, []);
  useEffect(() => {
    if (live && following && steps.length > 0) virtualizer.scrollToIndex(steps.length - 1, { align: "end" });
  }, [steps.length, live, following, virtualizer]);

  const position = steps.findIndex((s) => s.idx === selectedIdx);
  const move = (delta: number) => {
    if (steps.length === 0) return;
    const next = Math.max(
      0,
      Math.min(steps.length - 1, (position === -1 ? (delta > 0 ? -1 : steps.length) : position) + delta),
    );
    const step = steps[next];
    if (!step) return;
    onSelect(step.idx);
    virtualizer.scrollToIndex(next, { align: "auto" });
    requestAnimationFrame(() => {
      scrollRef.current?.querySelector<HTMLButtonElement>(`[data-step-idx="${step.idx}"]`)?.focus();
    });
  };
  useHotkeys({ j: () => move(1), k: () => move(-1) });

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} onScroll={onScroll} className={className ?? "min-h-0 flex-1 overflow-y-auto"}>
        <ol
          aria-label="Run steps"
          style={{ height: virtualizer.getTotalSize(), position: "relative" }}
          className="m-0 list-none p-0"
        >
          {virtualizer.getVirtualItems().map((item) => {
            const step = steps[item.index];
            if (!step) return null;
            return (
              <li
                key={item.key}
                data-index={item.index}
                ref={virtualizer.measureElement}
                className="absolute left-0 top-0 w-full px-1"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <StepRow
                  step={step}
                  data-step-idx={step.idx}
                  selected={step.idx === selectedIdx}
                  isLast={item.index === steps.length - 1}
                  onClick={() => onOpen(step.idx)}
                  onFocus={() => onSelect(step.idx)}
                />
              </li>
            );
          })}
        </ol>
      </div>
      {live && !following && (
        <Button
          size="sm"
          className="absolute bottom-3 left-1/2 h-9 -translate-x-1/2 rounded-full shadow-md"
          onClick={() => {
            setFollowing(true);
            virtualizer.scrollToIndex(steps.length - 1, { align: "end" });
          }}
        >
          <ArrowDown aria-hidden="true" /> Jump to latest
        </Button>
      )}
    </div>
  );
}
