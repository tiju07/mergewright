import { ImageResponse } from "next/og";

import { PRODUCT_NAME } from "@/lib/brand";

export const alt = `${PRODUCT_NAME}: label an issue, get a tested draft PR`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  const rows: [string, string][] = [
    ["create_file tests/test_bug.py", "#5b6270"],
    ["run_tests  FAILED: 1 failed", "#b42323"],
    ["edit src/module.py", "#5b6270"],
    ["run_tests  PASSED: 48 passed", "#17733f"],
    ["Draft PR opened", "#2e5bda"],
  ];
  return new ImageResponse(
    <div
      style={{ width: "100%", height: "100%", display: "flex", background: "#fcfcfd", padding: 72, gap: 64 }}
    >
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: 560 }}>
        <div style={{ fontSize: 30, color: "#2e5bda", fontWeight: 600 }}>{PRODUCT_NAME}</div>
        <div style={{ fontSize: 60, fontWeight: 700, color: "#16181d", lineHeight: 1.1, marginTop: 16 }}>
          Label an issue. Get a tested draft PR.
        </div>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 18,
          borderLeft: "2px solid #e2e5ea",
          paddingLeft: 40,
        }}
      >
        {rows.map(([text, color]) => (
          <div key={text} style={{ fontSize: 26, color, fontFamily: "monospace" }}>
            {text}
          </div>
        ))}
      </div>
    </div>,
    size,
  );
}
