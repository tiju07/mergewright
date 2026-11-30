"use client";

import { ArrowDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { StepRow } from "@/components/runs/step-row";
import { Button } from "@/design-system";
import type { Step } from "@/lib/api/types";
import { useHotkeys } from "@/lib/hooks/use-hotkeys";

interface Props {
  steps: Step[];
  selectedIdx: number | null;
  onSelect: (idx: number) => void;
  onOpen: (idx: number) => void;
  live: boolean;
  /** Classes for the scroll container. */
  className?: string;
}

const FOLLOW_SLACK_PX = 80;

/** The run's steps as a rail. Follows new steps while the reader is at the bottom; j and k move. */
export function StepTimeline({ steps, selectedIdx, onSelect, onOpen, live, className }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_SLACK_PX);
  }, []);
  const toEnd = useCallback(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);
  useEffect(() => {
    if (live && following && steps.length > 0) toEnd();
  }, [steps.length, live, following, toEnd]);

  const position = steps.findIndex((s) => s.idx === selectedIdx);
  const move = (delta: number) => {
    if (steps.length === 0) return;
    const from = position === -1 ? (delta > 0 ? -1 : steps.length) : position;
    const step = steps[Math.max(0, Math.min(steps.length - 1, from + delta))];
    if (!step) return;
    onSelect(step.idx);
    const btn = scrollRef.current?.querySelector<HTMLButtonElement>(`[data-step-idx="${step.idx}"]`);
    btn?.focus();
    btn?.scrollIntoView({ block: "nearest" });
  };
  useHotkeys({ j: () => move(1), k: () => move(-1) });

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} onScroll={onScroll} className={className ?? "min-h-0 flex-1 overflow-y-auto"}>
        <ol aria-label="Run steps" className="m-0 grid list-none gap-0.5 p-0">
          {steps.map((step, i) => (
            <li key={step.idx} className="px-1">
              <StepRow
                step={step}
                data-step-idx={step.idx}
                selected={step.idx === selectedIdx}
                isLast={i === steps.length - 1}
                onClick={() => onOpen(step.idx)}
                onFocus={() => onSelect(step.idx)}
              />
            </li>
          ))}
        </ol>
      </div>
      {live && !following && (
        <Button
          size="sm"
          variant="secondary"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-pop"
          leading={<ArrowDown className="size-4" aria-hidden />}
          onClick={() => {
            setFollowing(true);
            toEnd();
          }}
        >
          Jump to latest
        </Button>
      )}
    </div>
  );
}
