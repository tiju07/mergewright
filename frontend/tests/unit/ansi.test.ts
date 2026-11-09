import { describe, expect, it } from "vitest";

import { parseAnsi, stripAnsi } from "@/lib/ansi";

describe("ansi", () => {
  it("converts SGR colours to segments", () => {
    expect(parseAnsi("\x1b[32mPASSED\x1b[0m 3 tests \x1b[1;31mFAILED\x1b[0m")).toEqual([
      { text: "PASSED", color: "green" },
      { text: " 3 tests " },
      { text: "FAILED", color: "red", bold: true },
    ]);
  });

  it("drops cursor movement, OSC hyperlinks and control characters", () => {
    expect(stripAnsi("a\x1b[2K\x1b]8;;http://x\x07b\x1b]8;;\x07\x07c\x00")).toBe("abc");
    expect(parseAnsi("x\x1b[1Ay")).toEqual([{ text: "xy" }]);
  });

  it("keeps markup as inert text", () => {
    expect(parseAnsi("<img src=x onerror=alert(1)>")).toEqual([{ text: "<img src=x onerror=alert(1)>" }]);
  });
});
