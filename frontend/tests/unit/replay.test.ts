import { describe, expect, it } from "vitest";

import { initialReplay, intervalFor, replayReducer, type ReplayState } from "@/lib/replay";

const run = (s: ReplayState, ...actions: Parameters<typeof replayReducer>[1][]) =>
  actions.reduce(replayReducer, s);

describe("replay state machine", () => {
  it("starts showing everything, and play restarts from zero", () => {
    const s = initialReplay(3);
    expect(s).toMatchObject({ status: "paused", position: 3 });
    expect(run(s, { type: "play" })).toMatchObject({ status: "playing", position: 0 });
  });

  it("ticks to the end and stops", () => {
    const s = run(initialReplay(2), { type: "play" }, { type: "tick" }, { type: "tick" }, { type: "tick" });
    expect(s).toMatchObject({ status: "ended", position: 2 });
  });

  it("ignores ticks while paused and clamps seeks", () => {
    const s = run(initialReplay(5), { type: "seek", position: 2 }, { type: "tick" });
    expect(s).toMatchObject({ status: "paused", position: 2 });
    expect(run(s, { type: "seek", position: 99 })).toMatchObject({ position: 5, status: "ended" });
    expect(run(s, { type: "seek", position: -3 }).position).toBe(0);
  });

  it("toggles, changes speed and resets", () => {
    const s = run(initialReplay(4), { type: "seek", position: 1 }, { type: "toggle" });
    expect(s.status).toBe("playing");
    expect(run(s, { type: "toggle" }).status).toBe("paused");
    expect(run(s, { type: "speed", speed: 4 }).speed).toBe(4);
    expect(intervalFor(4)).toBe(225);
    expect(run(s, { type: "reset", total: 7 })).toEqual(initialReplay(7));
  });
});
