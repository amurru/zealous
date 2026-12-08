import type { Docset, SymbolEntry } from "../docsets/docset.js";
import { buildMatchQueries } from "./query.js";
import type { SearchIndex } from "./index.js";

export interface SearchResult {
  kind: "symbol" | "page";
  docset: string;
  docsetPath: string;
  name: string;
  type?: string;
  path: string;
  fragment?: string;
  external?: boolean;
  snippet?: string;
  score: number;
}

export interface SearchOptions {
  docset?: Docset;
  limit?: number;
  /** Index docsets on demand (bounded) when full-text coverage is missing. */
  autoIndex?: boolean;
}

function symbolScore(entry: SymbolEntry, query: string): number {
  const name = entry.name.toLowerCase();
  const needle = query.toLowerCase();
  let score = 0;
  if (name === needle) score = 1000;
  else if (name.startsWith(needle)) score = 600;
  else if (name.includes(needle)) score = 300;
  else return 0;
  // Prefer shorter names and documented symbol kinds.
  score -= Math.min(entry.name.length, 100);
  if (entry.type) score += 5;
  return score;
}

export class DocsSearch {
  constructor(
    private readonly docsets: Docset[],
    private readonly index: SearchIndex,
  ) {}

  findDocset(query: string): Docset | undefined {
    const needle = query.toLowerCase();
    return (
      this.docsets.find((docset) => docset.name.toLowerCase() === needle) ??
      this.docsets.find((docset) => docset.title.toLowerCase() === needle) ??
      this.docsets.find((docset) => docset.name.toLowerCase().includes(needle))
    );
  }

  private symbolHits(query: string, docset?: Docset): SearchResult[] {
    const targets = docset ? [docset] : this.docsets;
    const results: SearchResult[] = [];
    for (const target of targets) {
      let entries: SymbolEntry[];
      try {
        entries = target.findSymbols(query, 60);
      } catch {
        continue;
      }
      for (const entry of entries) {
        const score = symbolScore(entry, query);
        if (score <= 0) continue;
        results.push({
          kind: "symbol",
          docset: target.name,
          docsetPath: target.path,
          name: entry.name,
          type: entry.type,
          path: entry.path,
          fragment: entry.fragment,
          external: entry.external,
          score,
        });
      }
    }
    return results;
  }

  private ensureIndexedFor(candidates: Docset[], limit: number): void {
    let indexed = 0;
    for (const docset of candidates) {
      if (indexed >= limit) break;
      if (!this.index.needsIndexing(docset)) continue;
      try {
        this.index.indexDocset(docset);
        indexed += 1;
      } catch {
        // A broken docset must not fail the whole search.
      }
    }
  }

  search(query: string, options: SearchOptions = {}): SearchResult[] {
    const limit = options.limit ?? 10;
    const symbolResults = this.symbolHits(query, options.docset);

    // Prefer full-text search inside docsets hinted by symbol matches.
    if (options.autoIndex !== false) {
      const hinted = [...new Set(symbolResults.map((result) => result.docsetPath))]
        .map((docsetPath) => this.docsets.find((docset) => docset.path === docsetPath))
        .filter((docset): docset is Docset => Boolean(docset));
      const candidates = options.docset ? [options.docset, ...hinted] : hinted;
      this.ensureIndexedFor(candidates, 3);
    }

    const matches = buildMatchQueries(query);
    const pageResults: SearchResult[] = [];
    const seen = new Set<string>();
    for (const match of matches) {
      let hits;
      try {
        hits = this.index.search(match, {
          docsetPath: options.docset?.path,
          limit: limit * 2,
        });
      } catch {
        continue;
      }
      for (const hit of hits) {
        const key = `${hit.docsetPath}\u0000${hit.path}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const docset = this.docsets.find((candidate) => candidate.path === hit.docsetPath);
        pageResults.push({
          kind: "page",
          docset: docset?.name ?? hit.docsetPath,
          docsetPath: hit.docsetPath,
          name: hit.title || hit.path,
          path: hit.path,
          snippet: hit.snippet,
          // bm25 scores are negative; normalize into a small positive band.
          score: 100 + hit.score * 10,
        });
      }
      if (pageResults.length >= limit * 2) break;
    }

    // Merge symbol and page hits that point at the same document.
    const merged = new Map<string, SearchResult>();
    for (const result of [...symbolResults, ...pageResults]) {
      const key = `${result.docsetPath}\u0000${result.path}`;
      const existing = merged.get(key);
      if (!existing) {
        merged.set(key, result);
      } else if (existing.kind === result.kind) {
        existing.score = Math.max(existing.score, result.score);
      } else {
        const symbol = existing.kind === "symbol" ? existing : result;
        const page = existing.kind === "page" ? existing : result;
        merged.set(key, {
          ...symbol,
          snippet: page.snippet ?? symbol.snippet,
          score: symbol.score + (page.score - 100),
        });
      }
    }

    return [...merged.values()]
      .sort((a, b) => b.score - a.score || a.name.length - b.name.length)
      .slice(0, limit);
  }

  /** Symbols with an exact (case-insensitive) name across docsets. */
  related(name: string, docset?: Docset): SearchResult[] {
    const targets = docset ? [docset] : this.docsets;
    const needle = name.toLowerCase();
    const results: SearchResult[] = [];
    for (const target of targets) {
      let entries: SymbolEntry[];
      try {
        entries = target.findSymbols(name, 200);
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry.name.toLowerCase() !== needle) continue;
        results.push({
          kind: "symbol",
          docset: target.name,
          docsetPath: target.path,
          name: entry.name,
          type: entry.type,
          path: entry.path,
          fragment: entry.fragment,
          external: entry.external,
          score: 1000 - Math.min(entry.type?.length ?? 0, 50),
        });
      }
    }
    return results.sort((a, b) => a.docset.localeCompare(b.docset) || (a.type ?? "").localeCompare(b.type ?? ""));
  }
}
