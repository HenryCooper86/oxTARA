// Minimal markdown renderer (headings, lists, tables, code, inline styles).
// Deliberately avoids regex escapes and backtick literals for robustness.
import React from "react";
import { openExternalLink, safeLinkHref } from "./markdown-links";

const BT = String.fromCharCode(96); // backtick
const FENCE = BT + BT + BT;

type InlineNode =
  | { kind: "text"; text: string }
  | { kind: "b" | "i" | "c"; text: string }
  | { kind: "a"; text: string; href: string };

function renderInline(text: string): InlineNode[] {
  const out: InlineNode[] = [];
  let buf = "";
  let i = 0;
  const flush = () => {
    if (buf) { out.push({ kind: "text", text: buf }); buf = ""; }
  };
  while (i < text.length) {
    const ch = text[i];
    if (ch === "*" && text[i + 1] === "*") {
      const end = text.indexOf("**", i + 2);
      if (end > i) { flush(); out.push({ kind: "b", text: text.slice(i + 2, end) }); i = end + 2; continue; }
    }
    if (ch === "*") {
      const end = text.indexOf("*", i + 1);
      if (end > i) { flush(); out.push({ kind: "i", text: text.slice(i + 1, end) }); i = end + 1; continue; }
    }
    if (ch === BT) {
      const end = text.indexOf(BT, i + 1);
      if (end > i) { flush(); out.push({ kind: "c", text: text.slice(i + 1, end) }); i = end + 1; continue; }
    }
    if (ch === "[") {
      const close = text.indexOf("](", i + 1);
      const closeParen = close > i ? text.indexOf(")", close + 2) : -1;
      if (closeParen > close) {
        flush();
        out.push({ kind: "a", text: text.slice(i + 1, close), href: text.slice(close + 2, closeParen) });
        i = closeParen + 1;
        continue;
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

function Inline({ text }: { text: string }) {
  const nodes = renderInline(text);
  return (
    <>
      {nodes.map((n, i) => {
        if (n.kind === "text") return <React.Fragment key={i}>{n.text}</React.Fragment>;
        if (n.kind === "b") return <strong key={i}>{n.text}</strong>;
        if (n.kind === "i") return <em key={i}>{n.text}</em>;
        if (n.kind === "c") return <code key={i}>{n.text}</code>;
        if (n.kind === "a") {
          const href = safeLinkHref(n.href);
          if (href === undefined) return <span key={i}>{n.text}</span>;
          return (
            <a key={i} href={href} rel="noopener noreferrer" onClick={(e) => { e.preventDefault(); openExternalLink(href); }}>
              {n.text}
            </a>
          );
        }
        return null;
      })}
    </>
  );
}

interface Block {
  type: "h" | "p" | "ul" | "ol" | "table" | "code" | "quote" | "hr";
  level?: number;
  text?: string;
  items?: string[];
  rows?: string[][];
  code?: string;
}

function isHr(line: string): boolean {
  const t = line.trim();
  if (t.length < 3) return false;
  return t.split("").every((c) => c === "-" || c === "*" || c === "_");
}

function isOrderedList(line: string): boolean {
  const m = line.trim();
  let i = 0;
  while (i < m.length && m[i] >= "0" && m[i] <= "9") i++;
  return i > 0 && m[i] === "." && m[i + 1] === " ";
}

/** ATX heading: 1-6 "#" followed by a space or the end of the line ("#2 risk" is text). */
function isHeading(line: string): boolean {
  const t = line.trim();
  let level = 0;
  while (level < t.length && t[level] === "#") level++;
  return level >= 1 && level <= 6 && (level === t.length || t[level] === " " || t[level] === "\t");
}

/**
 * A line that opens a non-paragraph block, so it ends a running paragraph. As in
 * CommonMark, only an ordered list starting at 1 may interrupt: model prose such as
 * "published in" / "2021. It defines…" must stay one paragraph, not become a list
 * item that drops the year.
 */
function startsBlock(line: string): boolean {
  const t = line.trim();
  return t.startsWith(FENCE) || isHeading(line) || t.startsWith(">") || t.startsWith("|")
    || t.startsWith("- ") || t.startsWith("* ") || t.startsWith("1. ") || isHr(line);
}

function isTableSeparator(cells: string[]): boolean {
  return cells.every((c) => {
    const t = c.trim();
    if (t.length < 3) return false;
    return t.split("").every((x) => x === "-" || x === ":");
  });
}

function splitBlocks(src: string): Block[] {
  const lines = src.split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === "") { i++; continue; }

    if (trimmed.startsWith(FENCE)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(FENCE)) { code.push(lines[i]); i++; }
      i++; // closing fence
      blocks.push({ type: "code", code: code.join("\n") });
      continue;
    }

    if (isHeading(line)) {
      let level = 0;
      while (level < trimmed.length && trimmed[level] === "#") level++;
      const text = trimmed.slice(level).trim();
      blocks.push({ type: "h", level: Math.min(level, 4), text });
      i++;
      continue;
    }

    if (isHr(line)) { blocks.push({ type: "hr" }); i++; continue; }

    if (trimmed.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quote.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push({ type: "quote", text: quote.join(" ") });
      continue;
    }

    if (trimmed.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i].trim().slice(1).replace(/\|$/, "").split("|").map((c) => c.trim());
        if (!isTableSeparator(cells)) rows.push(cells);
        i++;
      }
      if (rows.length) blocks.push({ type: "table", rows });
      continue;
    }

    if (trimmed.startsWith("- ") || trimmed.startsWith("* ") || isOrderedList(line)) {
      const ordered = isOrderedList(line);
      const items: string[] = [];
      while (i < lines.length) {
        const t = lines[i].trim();
        if (ordered) {
          if (!isOrderedList(lines[i])) break;
          const dot = t.indexOf(". ");
          items.push(t.slice(dot + 2));
        } else {
          if (!t.startsWith("- ") && !t.startsWith("* ")) break;
          items.push(t.slice(2));
        }
        i++;
      }
      blocks.push({ type: ordered ? "ol" : "ul", items });
      continue;
    }

    // paragraph -- ends at a blank line or at a line that opens another block, as in
    // CommonMark. Swallowing following list items and headings made a line such as
    // "rated 1 to 5:" followed by "1. Elapsed time" render as one run-on paragraph.
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() !== "" && (para.length === 0 || !startsBlock(lines[i]))) {
      para.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: "p", text: para.join(" ") });
  }
  return blocks;
}

export function Md({ text, className }: { text: string; className?: string }) {
  const blocks = splitBlocks(text);
  return (
    <div className={`md ${className ?? ""}`}>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "h": {
            const tag = "h" + Math.min(b.level ?? 2, 4);
            return React.createElement(tag, { key: i }, <Inline text={b.text ?? ""} />);
          }
          case "p":
            return <p key={i}><Inline text={b.text ?? ""} /></p>;
          case "ul":
            return <ul key={i}>{b.items!.map((it, j) => <li key={j}><Inline text={it} /></li>)}</ul>;
          case "ol":
            return <ol key={i}>{b.items!.map((it, j) => <li key={j}><Inline text={it} /></li>)}</ol>;
          case "quote":
            return <blockquote key={i}><Inline text={b.text ?? ""} /></blockquote>;
          case "code":
            return <pre key={i}><code>{b.code}</code></pre>;
          case "table":
            return (
              <table key={i}>
                <thead>
                  <tr>{b.rows![0].map((c, j) => <th key={j}><Inline text={c} /></th>)}</tr>
                </thead>
                <tbody>
                  {b.rows!.slice(1).map((r, j) => (
                    <tr key={j}>{r.map((c, k) => <td key={k}><Inline text={c} /></td>)}</tr>
                  ))}
                </tbody>
              </table>
            );
          case "hr":
            return <hr key={i} />;
          default:
            return null;
        }
      })}
    </div>
  );
}
