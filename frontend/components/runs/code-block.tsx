"use client";

import { useEffect, useState, type CSSProperties } from "react";

import { parseAnsi, type AnsiColor } from "@/lib/ansi";
import { cn } from "@/lib/utils";

const ANSI_CLASS: Record<AnsiColor, string> = {
  red: "text-bad",
  green: "text-ok",
  yellow: "text-warn",
  blue: "text-live",
  magenta: "text-blocked",
  cyan: "text-live",
  dim: "text-muted-foreground",
};

const EXT_LANG: Record<string, string> = {
  py: "python",
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  json: "json",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  md: "markdown",
  sh: "bash",
  diff: "diff",
};

export function langForPath(path: string | undefined): string | undefined {
  const ext = path?.split(".").pop()?.toLowerCase();
  return ext ? EXT_LANG[ext] : undefined;
}

type Token = { content: string; style?: CSSProperties };

async function highlight(code: string, lang: string): Promise<Token[][]> {
  // Loaded on demand: Shiki and its grammars never ship in the initial bundle.
  const { codeToTokens } = await import("shiki");
  const { tokens } = await codeToTokens(code, {
    lang: lang as "python",
    themes: { light: "github-light", dark: "github-dark" },
  });
  return tokens.map((line) => line.map((t) => ({ content: t.content, style: t.htmlStyle as CSSProperties })));
}

interface Props {
  code: string;
  lang?: string;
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
        "shiki overflow-auto rounded-md border bg-muted/50 p-3 font-mono text-xs leading-relaxed",
        "focus-visible:ring-2 focus-visible:ring-ring",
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
