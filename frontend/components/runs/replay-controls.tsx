"use client";

import { Pause, Play, RotateCcw } from "lucide-react";
import type { Dispatch } from "react";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useHotkeys } from "@/lib/hooks/use-hotkeys";
import type { ReplayAction, ReplayState, Speed } from "@/lib/replay";

export function ReplayControls({
  state,
  dispatch,
}: {
  state: ReplayState;
  dispatch: Dispatch<ReplayAction>;
}) {
  useHotkeys({ " ": () => dispatch({ type: "toggle" }) });
  const playing = state.status === "playing";
  return (
    <div
      role="group"
      aria-label="Replay"
      className="flex flex-wrap items-center gap-3 rounded-md border px-3 py-2"
    >
      <Button
        size="icon"
        variant="outline"
        className="size-11 sm:size-9"
        aria-label={
          playing
            ? "Pause replay"
            : state.status === "ended" || state.position >= state.total
              ? "Replay from the start"
              : "Play replay"
        }
        onClick={() => dispatch({ type: "toggle" })}
      >
        {playing ? (
          <Pause aria-hidden="true" />
        ) : state.position >= state.total ? (
          <RotateCcw aria-hidden="true" />
        ) : (
          <Play aria-hidden="true" />
        )}
      </Button>
      <Slider
        className="min-w-32 flex-1"
        min={0}
        max={state.total}
        step={1}
        value={[state.position]}
        onValueChange={([v]) => dispatch({ type: "seek", position: v ?? 0 })}
        aria-label="Replay position"
        aria-valuetext={`Event ${state.position} of ${state.total}`}
      />
      <span className="w-24 text-right text-xs tabular-nums text-muted-foreground" aria-live="off">
        {state.position} / {state.total} events
      </span>
      <ToggleGroup
        type="single"
        size="sm"
        variant="outline"
        value={String(state.speed)}
        onValueChange={(v) => v && dispatch({ type: "speed", speed: Number(v) as Speed })}
        aria-label="Replay speed"
      >
        {([1, 2, 4] as const).map((s) => (
          <ToggleGroupItem
            key={s}
            value={String(s)}
            className="h-11 min-w-11 sm:h-8"
            aria-label={`${s} times speed`}
          >
            {s}×
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
