import { describe, expect, it } from "vitest";

import { formatCost, formatDuration, formatRelative, formatTokens, percent } from "@/lib/format";

describe("format", () => {
  it("formats costs, keeping precision for cheap runs", () => {
    expect(formatCost("1.5")).toBe("$1.50");
    expect(formatCost(0.042)).toBe("$0.042");
    expect(formatCost(0)).toBe("$0.00");
    expect(formatCost("nope")).toBe("–");
  });

  it("formats durations", () => {
    expect(formatDuration(0.25)).toBe("250 ms");
    expect(formatDuration(4.24)).toBe("4.2 s");
    expect(formatDuration(185)).toBe("3m 05s");
    expect(formatDuration(3720)).toBe("1h 02m");
    expect(formatDuration(null)).toBe("–");
  });

  it("formats tokens, percentages and relative times", () => {
    expect(formatTokens(12_400)).toBe("12.4K");
    expect(percent(0.4667, 1)).toBe("46.7%");
    const now = Date.parse("2026-11-08T12:00:00Z");
    expect(formatRelative("2026-11-08T11:59:50Z", now)).toBe("just now");
    expect(formatRelative("2026-11-08T11:00:00Z", now)).toBe("1 hour ago");
  });
});
