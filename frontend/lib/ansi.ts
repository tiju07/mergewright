/**
 * ANSI SGR colour codes -> plain text segments with a semantic colour name. The result is rendered
 * as React text nodes, never as HTML, so tool output can't inject markup.
 */

export type AnsiColor = "red" | "green" | "yellow" | "blue" | "magenta" | "cyan" | "dim";

export interface AnsiSegment {
  text: string;
  color?: AnsiColor;
  bold?: boolean;
}

const COLORS: Record<number, AnsiColor> = {
  31: "red",
  32: "green",
  33: "yellow",
  34: "blue",
  35: "magenta",
  36: "cyan",
  90: "dim",
  91: "red",
  92: "green",
  93: "yellow",
  94: "blue",
  95: "magenta",
  96: "cyan",
};

const ESC = /\x1b\[([0-9;?]*)([A-Za-z])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

export function stripAnsi(input: string): string {
  return input.replace(ESC, "").replace(CONTROL, "");
}

export function parseAnsi(input: string): AnsiSegment[] {
  const segments: AnsiSegment[] = [];
  let color: AnsiColor | undefined;
  let bold = false;
  let last = 0;
  const push = (text: string) => {
    const clean = text.replace(CONTROL, "");
    if (!clean) return;
    const prev = segments.at(-1);
    if (prev && prev.color === color && Boolean(prev.bold) === bold) prev.text += clean;
    else segments.push({ text: clean, ...(color && { color }), ...(bold && { bold }) });
  };
  for (const m of input.matchAll(ESC)) {
    push(input.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[2] !== "m") continue; // cursor moves etc. are dropped
    const codes = (m[1] || "0").split(";").map(Number);
    for (const code of codes) {
      if (code === 0) {
        color = undefined;
        bold = false;
      } else if (code === 1) bold = true;
      else if (code === 22) bold = false;
      else if (code === 39) color = undefined;
      else if (COLORS[code]) color = COLORS[code];
    }
  }
  push(input.slice(last));
  return segments;
}
