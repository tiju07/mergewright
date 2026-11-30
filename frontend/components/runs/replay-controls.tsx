"use client";

import { Pause, Play, RotateCcw } from "lucide-react";
import type { Dispatch } from "react";

import { IconButton, cn } from "@/design-system";
import { useHotkeys } from "@/lib/hooks/use-hotkeys";
import type { ReplayAction, ReplayState, Speed } from "@/lib/replay";

/** Play, pause, scrub and speed for a finished run. Native range input and a radio group. */
export function ReplayControls({
  state,
  dispatch,
}: {
  state: ReplayState;
  dispatch: Dispatch<ReplayAction>;
}) {
  useHotkeys({ " ": () => dispatch({ type: "toggle" }) });
  const playing = state.status === "playing";
  const atEnd = state.status === "ended" || state.position >= state.total;
  return (
    <div
      role="group"
      aria-label="Replay"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2"
    >
      <IconButton
        label={playing ? "Pause replay" : atEnd ? "Replay from the start" : "Play replay"}
        onClick={() => dispatch({ type: "toggle" })}
      >
        {playing ? (
          <Pause className="size-4" aria-hidden />
        ) : atEnd ? (
          <RotateCcw className="size-4" aria-hidden />
        ) : (
          <Play className="size-4" aria-hidden />
        )}
      </IconButton>
      <input
        type="range"
        min={0}
        max={state.total}
        step={1}
        value={state.position}
        onChange={(e) => dispatch({ type: "seek", position: Number(e.target.value) })}
        aria-label="Replay position"
        aria-valuetext={`Event ${state.position} of ${state.total}`}
        className="h-11 min-w-28 flex-1 accent-[var(--accent)] sm:h-8"
      />
      <span className="w-24 text-right text-xs tabular text-fg-muted">
        {state.position} / {state.total} events
      </span>
      <div
        role="radiogroup"
        aria-label="Replay speed"
        className="flex overflow-hidden rounded-md border border-line"
      >
        {([1, 2, 4] as const).map((s: Speed) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={state.speed === s}
            aria-label={`${s} times speed`}
            onClick={() => dispatch({ type: "speed", speed: s })}
            className={cn(
              "h-8 min-w-10 px-2 text-xs font-medium tabular transition-colors",
              state.speed === s ? "bg-surface-3 text-fg" : "text-fg-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            {s}x
          </button>
        ))}
      </div>
    </div>
  );
}
