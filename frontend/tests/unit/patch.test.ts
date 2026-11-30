import { parseDiff } from "react-diff-view";
import { describe, expect, it } from "vitest";

import { unifiedDiff } from "@/lib/demo/patch";

describe("unifiedDiff", () => {
  it("writes separate hunks for distant changes and parses back", () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join("\n") + "\n";
    const after = before.replace("line 2\n", "line 2\nadded\n").replace("line 18", "changed 18");
    const diff = unifiedDiff("a.py", before, after);
    expect(diff.match(/^@@/gm)).toHaveLength(2);
    expect(diff).toContain("@@ -1,5 +1,6 @@");
    expect(diff).toContain("-line 18\n+changed 18");
    const [file] = parseDiff(diff);
    expect(file?.hunks).toHaveLength(2);
  });

  it("writes new files and returns nothing for no change", () => {
    expect(unifiedDiff("t.py", null, "a\nb\n")).toContain(
      "new file mode 100644\n--- /dev/null\n+++ b/t.py\n@@ -0,0 +1,2 @@\n+a\n+b",
    );
    expect(unifiedDiff("t.py", "a\n", "a\n")).toBe("");
  });
});
