/** Replay state machine for finished runs: play/pause, 1x/2x/4x, scrub. Pure reducer. */

export type Speed = 1 | 2 | 4;

export interface ReplayState {
  status: "paused" | "playing" | "ended";
  /** Number of steps revealed (0..total). */
  position: number;
  total: number;
  speed: Speed;
}

export type ReplayAction =
  | { type: "play" }
  | { type: "pause" }
  | { type: "toggle" }
  | { type: "tick" }
  | { type: "seek"; position: number }
  | { type: "speed"; speed: Speed }
  | { type: "reset"; total: number };

export const BASE_INTERVAL_MS = 900;

export function initialReplay(total: number): ReplayState {
  return { status: "paused", position: total, total, speed: 1 };
}

export function replayReducer(state: ReplayState, action: ReplayAction): ReplayState {
  switch (action.type) {
    case "play":
      // Playing from the end restarts from the beginning.
      return {
        ...state,
        status: "playing",
        position: state.position >= state.total ? 0 : state.position,
      };
    case "pause":
      return state.status === "playing" ? { ...state, status: "paused" } : state;
    case "toggle":
      return replayReducer(state, { type: state.status === "playing" ? "pause" : "play" });
    case "tick": {
      if (state.status !== "playing") return state;
      const position = Math.min(state.position + 1, state.total);
      return { ...state, position, status: position >= state.total ? "ended" : "playing" };
    }
    case "seek": {
      const position = Math.max(0, Math.min(Math.round(action.position), state.total));
      const status = position >= state.total ? "ended" : state.status === "ended" ? "paused" : state.status;
      return { ...state, position, status };
    }
    case "speed":
      return { ...state, speed: action.speed };
    case "reset":
      return initialReplay(action.total);
  }
}

export function intervalFor(speed: Speed): number {
  return BASE_INTERVAL_MS / speed;
}
