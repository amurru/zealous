import fs from "node:fs";
import path from "node:path";
import type { Docset } from "./docset.js";
import { extractHtml, extractSection, type ExtractedPage, type Heading } from "../search/extract.js";

export interface PageContent {
  docset: Docset;
  relativePath: string;
  title: string;
  headings: Heading[];
  text: string;
  /** True when only a section (anchor) of the page is returned. */
  section?: string;
}

export interface LoadPageOptions {
  anchor?: string;
  maxChars?: number;
}

const DEFAULT_MAX_CHARS = 100_000;
const MAX_PAGE_BYTES = 16 * 1024 * 1024;

function candidatePaths(docset: Docset, relativePath: string): string[] {
  const base = docset.resolveDocumentPath(relativePath);
  if (!base) return [];
  const candidates = [base];
  if (!path.extname(base)) {
    candidates.push(base + ".html", base + ".htm", path.join(base, "index.html"));
  }
  return candidates;
}

/** Read and convert a docset document, optionally restricted to one section. */
export function loadPage(
  docset: Docset,
  relativePath: string,
  options: LoadPageOptions = {},
): PageContent | undefined {
  let filePath: string | undefined;
  for (const candidate of candidatePaths(docset, relativePath)) {
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile() && stat.size <= MAX_PAGE_BYTES) {
        filePath = candidate;
        break;
      }
    } catch {
      continue;
    }
  }
  if (!filePath) return undefined;

  const html = fs.readFileSync(filePath, "utf8");
  const page: ExtractedPage = extractHtml(html);
  const wantedSection = options.anchor ? extractSection(page, options.anchor) : undefined;
  const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
  let text = wantedSection ?? page.text;
  if (text.length > maxChars) {
    text = text.slice(0, maxChars) + "\n\n[truncated]";
  }

  return {
    docset,
    relativePath,
    title: page.title,
    headings: page.headings,
    text,
    section: wantedSection ? options.anchor : undefined,
  };
}
