import * as cheerio from "cheerio";

/** Minimal structural view of a parsed DOM node. */
interface DomNode {
  type: string;
  data?: string;
  name?: string;
  children?: DomNode[];
  attribs?: Record<string, string>;
}

export interface Heading {
  level: number;
  text: string;
  anchor?: string;
  /** Offset of the section body (right after the heading line) in `text`. */
  start: number;
  /** Offset where the section ends (next heading of equal or higher level). */
  end: number;
}

export interface ExtractedPage {
  title: string;
  headings: Heading[];
  text: string;
}

const SKIP_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "canvas",
  "iframe",
  "object",
  "embed",
  "head",
  "nav",
  "footer",
]);

const BLOCK_TAGS = new Set([
  "p",
  "div",
  "section",
  "article",
  "main",
  "header",
  "aside",
  "blockquote",
  "dl",
  "figure",
  "figcaption",
  "ul",
  "ol",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "details",
  "summary",
]);

function textOf(node: DomNode): string {
  if (node.type === "text") return node.data ?? "";
  if (!node.children) return "";
  return node.children.map(textOf).join(" ");
}

function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function findAnchor(node: DomNode): string | undefined {
  const id = node.attribs?.id ?? node.attribs?.name;
  if (id) return id;
  for (const child of node.children ?? []) {
    if (child.type === "tag" && child.name === "a") {
      const name = child.attribs?.name ?? child.attribs?.id;
      if (name) return name;
    }
    const nested = findAnchor(child);
    if (nested) return nested;
  }
  return undefined;
}

/** Accumulates text while keeping character offsets stable (no post-hoc reflow). */
class TextBuilder {
  private out = "";
  private pendingBreaks = 0;

  get length(): number {
    return this.out.length;
  }

  breaks(count: number): void {
    this.pendingBreaks = Math.max(this.pendingBreaks, Math.min(count, 2));
  }

  private flush(): void {
    if (this.pendingBreaks > 0 && this.out.length > 0) {
      const existing = /\n+$/.exec(this.out)?.[0].length ?? 0;
      const needed = Math.max(0, this.pendingBreaks - existing);
      this.out += "\n".repeat(needed);
    }
    this.pendingBreaks = 0;
  }

  inline(value: string): void {
    const normalized = collapse(value);
    if (!normalized) return;
    this.flush();
    const lastChar = this.out.at(-1);
    if (lastChar && !/[\s(]/.test(lastChar) && !/^[.,;:!?)\]]/.test(normalized)) {
      this.out += " ";
    }
    this.out += normalized;
  }

  raw(value: string): void {
    if (!value) return;
    this.flush();
    this.out += value;
  }

  block(value: string, breaks = 2): void {
    const normalized = value.trim();
    if (!normalized) return;
    this.breaks(breaks);
    this.flush();
    this.out += normalized;
    this.breaks(breaks);
  }

  value(): string {
    return this.out.trimEnd();
  }
}

interface RenderState {
  builder: TextBuilder;
  headings: Heading[];
  open: Heading[];
}

function closeHeadings(state: RenderState, position: number, level: number): void {
  while (state.open.length > 0 && state.open[state.open.length - 1].level >= level) {
    state.open.pop()!.end = position;
  }
}

function renderChildren(node: DomNode, state: RenderState): void {
  for (const child of node.children ?? []) renderNode(child, state);
}

function renderTableRow(node: DomNode, state: RenderState): void {
  const cells = (node.children ?? []).filter(
    (child) => child.type === "tag" && (child.name === "td" || child.name === "th"),
  );
  const values = cells.map((cell) => collapse(textOf(cell))).filter(Boolean);
  if (values.length > 0) {
    state.builder.breaks(1);
    state.builder.raw(values.join(" | "));
    state.builder.breaks(1);
  }
}

function renderNode(node: DomNode, state: RenderState): void {
  if (node.type === "text") {
    state.builder.inline(node.data ?? "");
    return;
  }
  if (node.type !== "tag") {
    renderChildren(node, state);
    return;
  }

  const tag = node.name ?? "";
  if (SKIP_TAGS.has(tag)) return;

  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const text = collapse(textOf(node));
    if (!text) return;
    closeHeadings(state, state.builder.length, level);
    state.builder.breaks(2);
    state.builder.raw(`${"#".repeat(level)} ${text}`);
    state.builder.breaks(2);
    const heading: Heading = {
      level,
      text,
      anchor: findAnchor(node),
      start: state.builder.length,
      end: -1,
    };
    state.headings.push(heading);
    state.open.push(heading);
    return;
  }

  switch (tag) {
    case "br":
      state.builder.breaks(1);
      return;
    case "pre": {
      const code = textOf(node).replace(/^\n+/, "").trimEnd();
      if (code) state.builder.block("```\n" + code + "\n```");
      return;
    }
    case "code": {
      const code = collapse(textOf(node));
      if (code) state.builder.inline("`" + code + "`");
      return;
    }
    case "li": {
      state.builder.breaks(1);
      state.builder.raw("- ");
      renderChildren(node, state);
      state.builder.breaks(1);
      return;
    }
    case "tr":
      renderTableRow(node, state);
      return;
    case "img": {
      const alt = node.attribs?.alt;
      if (alt) state.builder.inline(`[${alt}]`);
      return;
    }
    case "hr":
      state.builder.block("---");
      return;
    default:
      break;
  }

  if (BLOCK_TAGS.has(tag)) {
    state.builder.breaks(2);
    renderChildren(node, state);
    state.builder.breaks(2);
    return;
  }

  renderChildren(node, state);
}

/** Convert a docset HTML page into plain text with headings and their offsets. */
export function extractHtml(html: string): ExtractedPage {
  const $ = cheerio.load(html);
  $("script, style, noscript, template, svg, canvas, iframe, object, embed").remove();

  let rootNode: unknown = $("body").get(0);
  for (const selector of ["main", "article", "[role=main]", "#content", ".content", ".documentation"]) {
    const candidate = $(selector).get(0);
    if (candidate) {
      rootNode = candidate;
      break;
    }
  }

  const title = collapse($("title").first().text()) || collapse($("h1").first().text());
  const state: RenderState = { builder: new TextBuilder(), headings: [], open: [] };
  if (rootNode) renderChildren(rootNode as unknown as DomNode, state);
  closeHeadings(state, state.builder.length, 1);

  return {
    title,
    headings: state.headings.filter((heading) => heading.end > heading.start),
    text: state.builder.value(),
  };
}

function normalizeAnchor(anchor: string): string {
  try {
    return decodeURIComponent(anchor);
  } catch {
    return anchor;
  }
}

/** Extract the section belonging to a heading anchor (or heading text). */
export function extractSection(page: ExtractedPage, anchor: string): string | undefined {
  const wanted = normalizeAnchor(anchor);
  const heading =
    page.headings.find((candidate) => candidate.anchor && normalizeAnchor(candidate.anchor) === wanted) ??
    page.headings.find((candidate) => candidate.text === wanted);
  if (!heading) return undefined;
  return page.text.slice(heading.start, heading.end).trim();
}

export function summaryOf(text: string, length = 240): string {
  const flat = collapse(text);
  return flat.length <= length ? flat : flat.slice(0, length - 1).trimEnd() + "…";
}
