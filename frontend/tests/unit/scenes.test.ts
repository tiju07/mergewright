import { describe, expect, it } from "vitest";

import { SCENES, TOTAL_MS } from "@/components/walkthrough/scenes";

describe("walkthrough scenes", () => {
  it("has 7 scenes, 40 to 60 seconds in total, each 4 to 9 seconds", () => {
    expect(SCENES).toHaveLength(7);
    expect(TOTAL_MS).toBeGreaterThanOrEqual(40_000);
    expect(TOTAL_MS).toBeLessThanOrEqual(60_000);
    for (const s of SCENES) {
      expect(s.duration).toBeGreaterThanOrEqual(4000);
      expect(s.duration).toBeLessThanOrEqual(9000);
      expect(s.caption).not.toMatch(/\u2014|!/);
    }
  });

  it("renders every scene at the start and the end, on desktop and phone, without throwing", () => {
    for (const s of SCENES)
      for (const compact of [false, true])
        for (const t of [0, s.duration / 2, s.duration])
          expect(() =>
            s.render({ t, duration: s.duration, progress: t / s.duration, compact }),
          ).not.toThrow();
  });
});
