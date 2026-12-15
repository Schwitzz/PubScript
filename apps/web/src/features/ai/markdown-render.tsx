/**
 * Safe, zero-dependency Markdown renderer for AI Studio chat replies and notes.
 *
 * Normalizes responses from any model family (Qwen, Gemma, Llama, Claude, GPT,
 * Gemini, DeepSeek) into uniform, scannable typography while preserving
 * PubScript's interactive `Target text: "..."` and `[Line N]` highlight pills
 * and safe external craft links.
 */
import type { ReactNode } from "react";
import { isSafeCraftUrl } from "@pubscript/ai";

export interface MarkdownRenderCallbacks {
  highlightedText: string | null;
  highlightedLine: number | null;
  onHighlightText: (phrase: string) => void;
  onHighlightLine: (lineNumber: number) => void;
}

/**
 * Render inline Markdown (`**bold**`, `*italic*`, `` `code` ``, `~~strike~~`,
 * `[label](url)`) plus PubScript interactive pills (`Target text: "..."` and `[Line N]`).
 */
function renderInline(
  text: string,
  cb: MarkdownRenderCallbacks,
  keyPrefix: string,
): ReactNode[] {
  const tokenRe =
    /(Target text:\s*"[^"]+"|\[Line\s+\d+\]|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*)/gi;

  const nodes: ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const raw = match[0]!;
    const k = `${keyPrefix}-${tokenIdx++}`;

    const mTarget = raw.match(/^Target text:\s*"([^"]+)"$/i);
    if (mTarget) {
      const phrase = mTarget[1]!;
      const isActive = cb.highlightedText === phrase;
      nodes.push(
        <span key={k}>
          Target text:{" "}
          <button
            type="button"
            className={`ps-ai-line-pill${isActive ? " is-active" : ""}`}
            title={`Click to highlight "${phrase}" in the writing editor`}
            onClick={() => cb.onHighlightText(phrase)}
          >
            ❝ {phrase.slice(0, 34)}
            {phrase.length > 34 ? "…" : ""} ❞
          </button>
        </span>,
      );
      lastIdx = match.index + raw.length;
      continue;
    }

    const mLine = raw.match(/^\[Line\s+(\d+)\]$/i);
    if (mLine) {
      const num = parseInt(mLine[1]!, 10);
      const isActive = cb.highlightedLine === num;
      nodes.push(
        <button
          key={k}
          type="button"
          className={`ps-ai-line-pill${isActive ? " is-active" : ""}`}
          title={`Click to highlight paragraph ${num} on the writing screen`}
          onClick={() => cb.onHighlightLine(num)}
        >
          ¶ {num}
        </button>,
      );
      lastIdx = match.index + raw.length;
      continue;
    }

    const mLink = raw.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/i);
    if (mLink) {
      const label = mLink[1]!;
      const url = mLink[2]!;
      if (isSafeCraftUrl(url)) {
        nodes.push(
          <a
            key={k}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="ps-ai-craft-link"
            title={`Open external link: ${url}`}
          >
            {label}
            <span aria-hidden="true"> ↗</span>
          </a>,
        );
      } else {
        nodes.push(label);
      }
      lastIdx = match.index + raw.length;
      continue;
    }

    if (raw.startsWith("`") && raw.endsWith("`") && raw.length >= 2) {
      nodes.push(
        <code key={k} className="ps-ai-md-code">
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (
      (raw.startsWith("**") && raw.endsWith("**")) ||
      (raw.startsWith("__") && raw.endsWith("__"))
    ) {
      nodes.push(
        <strong key={k}>{renderInline(raw.slice(2, -2), cb, `${k}-b`)}</strong>,
      );
    } else if (raw.startsWith("~~") && raw.endsWith("~~")) {
      nodes.push(<del key={k}>{renderInline(raw.slice(2, -2), cb, `${k}-d`)}</del>);
    } else if (raw.startsWith("*") && raw.endsWith("*") && raw.length >= 2) {
      nodes.push(<em key={k}>{renderInline(raw.slice(1, -1), cb, `${k}-i`)}</em>);
    } else {
      nodes.push(raw);
    }

    lastIdx = match.index + raw.length;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

/**
 * Render a full Markdown AI response into structured, themed React elements.
 */
export function renderMarkdownMessage(
  raw: string,
  cb: MarkdownRenderCallbacks,
): ReactNode {
  const normalized = raw.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: ReactNode[] = [];

  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1; // consume closing ```
      blocks.push(
        <pre key={`b-${blockIdx++}`} className="ps-ai-md-pre">
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    // 2. Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push(<hr key={`b-${blockIdx++}`} className="ps-ai-md-hr" />);
      i += 1;
      continue;
    }

    // 3. ATX Heading (# .. ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const content = renderInline(headingMatch[2]!, cb, `h-${blockIdx}`);
      const Tag = (level === 1 ? "h3" : level === 2 ? "h4" : "h5") as "h3" | "h4" | "h5";
      blocks.push(
        <Tag key={`b-${blockIdx++}`} className={`ps-ai-md-h ps-ai-md-h${level}`}>
          {content}
        </Tag>,
      );
      i += 1;
      continue;
    }

    // 4. Markdown Table (header + separator + rows)
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1]!)
    ) {
      const headerCells = splitTableCells(trimmed);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().includes("|")) {
        rows.push(splitTableCells(lines[i]!));
        i += 1;
      }
      const key = `b-${blockIdx++}`;
      blocks.push(
        <div key={key} className="ps-ai-md-table-wrap">
          <table className="ps-ai-md-table">
            <thead>
              <tr>
                {headerCells.map((cell, ci) => (
                  <th key={`${key}-th-${ci}`}>
                    {renderInline(cell, cb, `${key}-th-${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={`${key}-tr-${ri}`}>
                  {headerCells.map((_, ci) => (
                    <td key={`${key}-td-${ri}-${ci}`}>
                      {renderInline(row[ci] ?? "", cb, `${key}-td-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // 5. Blockquote (> ...)
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!.trim())) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ""));
        i += 1;
      }
      const key = `b-${blockIdx++}`;
      blocks.push(
        <blockquote key={key} className="ps-ai-md-quote">
          {quoteLines.map((ql, qi) => (
            <p key={`${key}-q-${qi}`}>{renderInline(ql, cb, `${key}-q-${qi}`)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }

    // 6. Unordered list (-, *, •)
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i]!)) {
        let itemText = lines[i]!.replace(/^\s*[-*•]\s+/, "");
        i += 1;
        // Continuation lines indented under a bullet (e.g. "  Target text: ...")
        while (
          i < lines.length &&
          /^\s{2,}\S/.test(lines[i]!) &&
          !/^\s*[-*•]\s+/.test(lines[i]!) &&
          !/^\s*\d+\.\s+/.test(lines[i]!)
        ) {
          itemText += `\n${lines[i]!.trim()}`;
          i += 1;
        }
        items.push(itemText);
      }
      const key = `b-${blockIdx++}`;
      blocks.push(
        <ul key={key} className="ps-ai-md-list">
          {items.map((it, ii) => (
            <li key={`${key}-li-${ii}`}>
              {it.split("\n").map((seg, si) => (
                <span key={`${key}-li-${ii}-${si}`}>
                  {si > 0 && <br />}
                  {renderInline(seg, cb, `${key}-li-${ii}-${si}`)}
                </span>
              ))}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // 7. Ordered list (1. 2. ...)
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!)) {
        let itemText = lines[i]!.replace(/^\s*\d+\.\s+/, "");
        i += 1;
        while (
          i < lines.length &&
          /^\s{2,}\S/.test(lines[i]!) &&
          !/^\s*\d+\.\s+/.test(lines[i]!) &&
          !/^\s*[-*•]\s+/.test(lines[i]!)
        ) {
          itemText += `\n${lines[i]!.trim()}`;
          i += 1;
        }
        items.push(itemText);
      }
      const key = `b-${blockIdx++}`;
      blocks.push(
        <ol key={key} className="ps-ai-md-list ps-ai-md-olist">
          {items.map((it, ii) => (
            <li key={`${key}-oli-${ii}`}>
              {it.split("\n").map((seg, si) => (
                <span key={`${key}-oli-${ii}-${si}`}>
                  {si > 0 && <br />}
                  {renderInline(seg, cb, `${key}-oli-${ii}-${si}`)}
                </span>
              ))}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // 8. Paragraph (collect contiguous plain lines until blank or next block token)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i]!;
      const curTrim = cur.trim();
      if (
        !curTrim ||
        curTrim.startsWith("```") ||
        /^(?:---+|\*\*\*+|___+)$/.test(curTrim) ||
        /^#{1,4}\s+/.test(curTrim) ||
        /^>\s?/.test(curTrim) ||
        /^\s*[-*•]\s+/.test(cur) ||
        /^\s*\d+\.\s+/.test(cur) ||
        (curTrim.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]!))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    const key = `b-${blockIdx++}`;
    blocks.push(
      <p key={key} className="ps-ai-md-p">
        {paraLines.map((pl, pi) => (
          <span key={`${key}-p-${pi}`}>
            {pi > 0 && <br />}
            {renderInline(pl, cb, `${key}-p-${pi}`)}
          </span>
        ))}
      </p>,
    );
  }

  return <div className="ps-ai-md">{blocks}</div>;
}
