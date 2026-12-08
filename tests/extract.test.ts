import { afterEach, describe, expect, it } from "vitest";
import { extractHtml, extractSection, summaryOf } from "../src/search/extract.js";

const PAGE = `<!doctype html>
<html><head><title>Gadget Guide</title><style>.x{color:red}</style></head>
<body>
  <nav>Navigation should be ignored</nav>
  <main>
    <h1 id="top">Gadget Guide</h1>
    <p>Intro paragraph about gadgets.</p>
    <h2 id="install">Installation</h2>
    <p>Run <code>npm i gadget</code> to install.</p>
    <pre><code>const g = gadget();
g.start();</code></pre>
    <h2 id="config">Configuration</h2>
    <ul><li>fast mode</li><li>slow mode</li></ul>
    <h3 id="nested">Nested detail</h3>
    <p>Nested content.</p>
  </main>
</body></html>`;

describe("extractHtml", () => {
  it("extracts title, text and headings with anchors", () => {
    const page = extractHtml(PAGE);
    expect(page.title).toBe("Gadget Guide");
    expect(page.text).toContain("Intro paragraph about gadgets.");
    expect(page.text).toContain("`npm i gadget`");
    expect(page.text).toContain("const g = gadget();");
    expect(page.text).not.toContain("Navigation should be ignored");
    expect(page.text).not.toContain("color:red");

    const anchors = page.headings.map((heading) => [heading.level, heading.text, heading.anchor]);
    expect(anchors).toEqual([
      [1, "Gadget Guide", "top"],
      [2, "Installation", "install"],
      [2, "Configuration", "config"],
      [3, "Nested detail", "nested"],
    ]);
  });

  it("extracts one section by anchor", () => {
    const page = extractHtml(PAGE);
    const section = extractSection(page, "install");
    expect(section).toContain("Run `npm i gadget` to install.");
    expect(section).toContain("g.start();");
    expect(section).not.toContain("fast mode");
  });

  it("returns undefined for unknown anchors", () => {
    const page = extractHtml(PAGE);
    expect(extractSection(page, "missing")).toBeUndefined();
  });

  it("computes stable section offsets within the full text", () => {
    const page = extractHtml(PAGE);
    const config = page.headings.find((heading) => heading.anchor === "config")!;
    expect(page.text.slice(config.start, config.end)).toContain("fast mode");
    expect(page.text.slice(config.start, config.end)).toContain("Nested content.");
  });
});

describe("summaryOf", () => {
  afterEach(() => {
    // Nothing to clean up; summaryOf is pure.
  });

  it("collapses whitespace and truncates", () => {
    expect(summaryOf("a   b\n\nc")).toBe("a b c");
    expect(summaryOf("x".repeat(300), 10)).toHaveLength(10);
  });
});
