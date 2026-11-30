"use client";

import { useEffect, useState, type CSSProperties } from "react";

import { cn } from "@/design-system";
import { parseAnsi, type AnsiColor } from "@/lib/ansi";

const ANSI_CLASS: Record<AnsiColor, string> = {
  red: "text-danger",
  green: "text-success",
  yellow: "text-warning",
  blue: "text-info",
  magenta: "text-accent-ink",
  cyan: "text-info",
  dim: "text-fg-muted",
};

const EXT_LANG: Record<string, Lang> = {
  py: "python",
  json: "json",
  yml: "yaml",
  yaml: "yaml",
  diff: "diff",
};
type Lang = "python" | "json" | "yaml" | "diff";

export function langForPath(path: string | undefined): Lang | undefined {
  const ext = path?.split(".").pop()?.toLowerCase();
  return ext ? EXT_LANG[ext] : undefined;
}

type Token = { content: string; style?: CSSProperties };

let highlighter: Promise<import("shiki/core").HighlighterCore> | null = null;

/**
 * Loaded on demand with the JavaScript regex engine and four grammars: no WebAssembly (so the CSP
 * needs no wasm-unsafe-eval) and Shiki never ships in the initial bundle. The high-contrast GitHub
 * themes keep comments above 4.5:1 on both Foundry canvases.
 */
function getHighlighter() {
  highlighter ??= Promise.all([import("shiki/core"), import("shiki/engine/javascript")]).then(([core, js]) =>
    core.createHighlighterCore({
      engine: js.createJavaScriptRegexEngine(),
      themes: [
        import("shiki/dist/themes/github-light-high-contrast.mjs"),
        import("shiki/dist/themes/github-dark-high-contrast.mjs"),
      ],
      langs: [
        import("shiki/dist/langs/python.mjs"),
        import("shiki/dist/langs/json.mjs"),
        import("shiki/dist/langs/yaml.mjs"),
        import("shiki/dist/langs/diff.mjs"),
      ],
    }),
  );
  return highlighter;
}

async function highlight(code: string, lang: Lang): Promise<Token[][]> {
  const h = await getHighlighter();
  const { tokens } = h.codeToTokens(code, {
    lang,
    themes: { light: "github-light-high-contrast", dark: "github-dark-high-contrast" },
  });
  return tokens.map((line) => line.map((t) => ({ content: t.content, style: t.htmlStyle as CSSProperties })));
}

interface Props {
  code: string;
  lang?: Lang;
  className?: string;
  label: string;
  maxHeight?: string;
}

/**
 * Tool output and code. Everything renders as React text nodes (ANSI colours become classes,
 * Shiki colours become inline styles); nothing is ever injected as HTML. Long lines scroll inside
 * the block, not the page.
 */
export function CodeBlock({ code, lang, className, label, maxHeight = "32rem" }: Props) {
  const [result, setResult] = useState<{ key: string; tokens: Token[][] } | null>(null);
  const key = `${lang ?? ""}\u0000${code}`;
  useEffect(() => {
    let live = true;
    if (lang && code.length < 200_000) {
      highlight(code, lang)
        .then((tokens) => live && setResult({ key: `${lang}\u0000${code}`, tokens }))
        .catch(() => undefined); // unknown grammar: plain text is fine
    }
    return () => {
      live = false;
    };
  }, [code, lang]);
  // Highlighting from a previous input is discarded rather than shown against new text.
  const tokens = result?.key === key ? result.tokens : null;

  return (
    <pre
      tabIndex={0}
      aria-label={label}
      style={{ maxHeight }}
      className={cn(
        "shiki overflow-auto rounded-lg border border-line bg-bg-subtle p-3 font-mono text-xs leading-relaxed text-fg-2",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        className,
      )}
    >
      <code>
        {tokens
          ? tokens.map((line, i) => (
              <span key={i} className="block min-h-[1lh]">
                {line.map((t, j) => (
                  <span key={j} style={t.style}>
                    {t.content}
                  </span>
                ))}
              </span>
            ))
          : parseAnsi(code).map((seg, i) => (
              <span key={i} className={cn(seg.color && ANSI_CLASS[seg.color], seg.bold && "font-semibold")}>
                {seg.text}
              </span>
            ))}
      </code>
    </pre>
  );
}
