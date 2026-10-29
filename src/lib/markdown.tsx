// Minimal markdown renderer (headings, lists, tables, code, inline styles).
// Deliberately avoids regex escapes and backtick literals for robustness.
import React from "react";
import { isTauri } from "./store";

const BT = String.fromCharCode(96); // backtick
const FENCE = BT + BT + BT;

type InlineNode =
  | { kind: "text"; text: string }
  | { kind: "b" | "i" | "c"; text: string }
  | { kind: "a"; text: string; href: string };

/**
 * Markdown rendered here comes from a model, so a link href is untrusted input. Allow only
 * schemes that cannot execute: anything else returns undefined and the caller renders plain
 * text instead of a link. Control characters are stripped before matching because browsers
 * ignore them in schemes -- "java\tscript:" navigates just fine.
 */
const SAFE_LINK_SCHEME = /^(https?|mailto):/i;

export function safeLinkHref(href: string): string | undefined {
  // Strip whitespace and C0 controls before matching. Browsers ignore them inside a
  // scheme, so " javascript:" and "java\tscript:" both navigate; matching the raw string
  // would let either through. Write the range as an escape, never as a literal control
  // byte -- a raw NUL here turns this very file into binary and breaks grep on it.
  // eslint-disable-next-line no-control-regex -- stripping C0 controls here is the point
  const cleaned = href.replace(/[\u0000-\u0020]/g, "");
  // The href is validated after stripping characters browsers ignore inside a scheme, so it must
  // also be REJECTED if stripping changed anything -- otherwise we would validate one string and
  // navigate to another. Returning `cleaned` instead would silently rewrite the target (a raw
  // space inside a path would vanish), which is a different hazard, not a fix.
  if (cleaned !== href) return undefined;
  // Redundant with the anchored scheme test below on purpose: SAFE_LINK_SCHEME currently
  // requires http/https/mailto, which can never start with "//", so this line is dead today.
  // It is deliberate defence-in-depth that only becomes load-bearing if SAFE_LINK_SCHEME is
  // ever widened to a scheme that could collide with a scheme-relative URL -- do not delete
  // it as unreachable.
  if (cleaned.startsWith("//")) return undefined;
  return SAFE_LINK_SCHEME.test(cleaned) ? href : undefined;
}

/**
 * Opens an already-validated link in a new tab with the opener connection cut.
 *
 * `safeLinkHref` guarantees the *scheme* is http/https/mailto, but not the
 * destination: this markdown comes from a model, so the host on the other end
 * is effectively attacker-chosen. Without "noopener" in the feature string the
 * opened page keeps a live `window.opener` handle on the oxTARA window and can
 * navigate it somewhere else while the engineer is looking at the new tab
 * (reverse tabnabbing) -- a workbench whose output gets OEM sign-off is exactly
 * the window you do not want silently replaced. The anchor also carries
 * rel="noopener noreferrer", which covers the paths that never reach this
 * handler at all (middle-click, meta-click, "Open link in new tab").
 *
 * Exported so the feature string itself is assertable (markdown.test.tsx): the
 * third argument of `window.open` leaves no trace in rendered markup, so a test
 * that only reads the anchor back could not tell it was dropped.
 */
export function openExternalLink(href: string): void {
  // Desktop: no new-window handler is registered, so window.open is silently
  // cancelled by the webview — the opener plugin hands the URL to the system
  // browser instead. That crossing also ends the reverse-tabnabbing concern
  // the feature string below guards against: an external browser shares no
  // window.opener with this webview.
  if (isTauri()) {
    void import("@tauri-apps/plugin-opener").then(({ openUrl }) => openUrl(href));
    return;
  }
  window.open(href, "_blank", "noopener");
}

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

    if (trimmed.startsWith("#")) {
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

    // paragraph
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() !== "" && !lines[i].trim().startsWith(FENCE)) {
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
