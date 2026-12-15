/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { renderMarkdownMessage } from "./markdown-render.js";

describe("renderMarkdownMessage (uniform AI Markdown rendering)", () => {
  it("renders headings, lists, bold/italic/code, blockquotes, tables, and clickable Target text / Line pills", async () => {
    const onHighlightText = vi.fn();
    const onHighlightLine = vi.fn();

    const md = [
      "### Overview",
      "Strong opening with **vivid** imagery and *clean* pacing.",
      "",
      "- Tighten filter verb on [Line 2]",
      "  Target text: \"watched the lighthouse\"",
      "- Check `tone` consistency",
      "",
      "> She pressed her palm against the cold window.",
      "",
      "| Area | Status |",
      "| --- | --- |",
      "| Pacing | Strong |",
    ].join("\n");

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        renderMarkdownMessage(md, {
          highlightedText: null,
          highlightedLine: null,
          onHighlightText,
          onHighlightLine,
        }),
      );
    });

    expect(container.querySelector(".ps-ai-md-h3")?.textContent).toBe("Overview");
    expect(container.querySelector("strong")?.textContent).toBe("vivid");
    expect(container.querySelector("em")?.textContent).toBe("clean");
    expect(container.querySelector("code.ps-ai-md-code")?.textContent).toBe("tone");
    expect(container.querySelector("blockquote.ps-ai-md-quote")?.textContent).toContain(
      "cold window",
    );
    expect(container.querySelector("table.ps-ai-md-table")).not.toBeNull();
    expect(container.querySelectorAll("ul.ps-ai-md-list li")).toHaveLength(2);

    const pills = Array.from(container.querySelectorAll<HTMLButtonElement>("button.ps-ai-line-pill"));
    expect(pills).toHaveLength(2);
    pills[0]!.click();
    pills[1]!.click();
    expect(onHighlightLine).toHaveBeenCalledWith(2);
    expect(onHighlightText).toHaveBeenCalledWith("watched the lighthouse");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
