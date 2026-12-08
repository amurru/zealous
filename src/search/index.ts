import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Docset } from "../docsets/docset.js";
import { extractHtml, summaryOf } from "./extract.js";

export interface IndexOptions {
  force?: boolean;
  onProgress?: (message: string) => void;
}

export interface IndexResult {
  docset: string;
  indexed: boolean;
  pages: number;
}

export interface FtsHit {
  docsetPath: string;
  path: string;
  title: string;
  snippet: string;
  score: number;
}

const MAX_PAGE_BYTES = 8 * 1024 * 1024;

function fileStat(filePath: string): { mtime: number; size: number } {
  try {
    const stat = fs.statSync(filePath);
    return { mtime: Math.floor(stat.mtimeMs), size: stat.size };
  } catch {
    return { mtime: 0, size: 0 };
  }
}

/** SQLite FTS5 index over text extracted from docset HTML pages. */
export class SearchIndex {
  private db?: DatabaseSync;

  constructor(readonly file: string) {}

  open(): this {
    if (this.db) return this;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const db = new DatabaseSync(this.file);
    db.exec("PRAGMA journal_mode = WAL");
    db.exec(`
      CREATE TABLE IF NOT EXISTS docsets (
        path TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        title TEXT NOT NULL,
        dsidx_mtime INTEGER NOT NULL,
        dsidx_size INTEGER NOT NULL,
        documents_mtime INTEGER NOT NULL,
        page_count INTEGER NOT NULL,
        indexed_at INTEGER NOT NULL
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
        title,
        body,
        docset UNINDEXED,
        path UNINDEXED,
        tokenize = 'unicode61 remove_diacritics 2'
      );
    `);
    this.db = db;
    return this;
  }

  close(): void {
    this.db?.close();
    this.db = undefined;
  }

  private requireDb(): DatabaseSync {
    this.open();
    return this.db!;
  }

  indexedDocsetPaths(): Set<string> {
    const rows = this.requireDb().prepare("SELECT path FROM docsets").all() as Array<{ path: string }>;
    return new Set(rows.map((row) => row.path));
  }

  needsIndexing(docset: Docset): boolean {
    const row = this.requireDb()
      .prepare("SELECT dsidx_mtime, dsidx_size, documents_mtime FROM docsets WHERE path = ?")
      .get(docset.path) as
      | { dsidx_mtime: number; dsidx_size: number; documents_mtime: number }
      | undefined;
    if (!row) return true;
    const dsidx = fileStat(docset.info.dsidxPath);
    const documents = fileStat(docset.info.documentsDir);
    return (
      row.dsidx_mtime !== dsidx.mtime ||
      row.dsidx_size !== dsidx.size ||
      row.documents_mtime !== documents.mtime
    );
  }

  /** Build (or refresh) the full-text index for one docset. */
  indexDocset(docset: Docset, options: IndexOptions = {}): IndexResult {
    if (!options.force && !this.needsIndexing(docset)) {
      const row = this.requireDb()
        .prepare("SELECT page_count FROM docsets WHERE path = ?")
        .get(docset.path) as { page_count: number } | undefined;
      return { docset: docset.name, indexed: false, pages: row?.page_count ?? 0 };
    }

    const db = this.requireDb();
    const documentPaths = docset.documentPaths();
    const insertPage = db.prepare(
      "INSERT INTO pages_fts (title, body, docset, path) VALUES (?, ?, ?, ?)",
    );

    let pages = 0;
    db.exec("BEGIN");
    try {
      db.prepare("DELETE FROM pages_fts WHERE docset = ?").run(docset.path);
      for (const relativePath of documentPaths) {
        const filePath = docset.resolveDocumentPath(relativePath);
        if (!filePath) continue;
        let stat: fs.Stats;
        try {
          stat = fs.statSync(filePath);
        } catch {
          continue;
        }
        if (!stat.isFile() || stat.size > MAX_PAGE_BYTES) continue;
        let html: string;
        try {
          html = fs.readFileSync(filePath, "utf8");
        } catch {
          continue;
        }
        const page = extractHtml(html);
        if (!page.text) continue;
        insertPage.run(page.title || relativePath, page.text, docset.path, relativePath);
        pages += 1;
      }

      const dsidx = fileStat(docset.info.dsidxPath);
      const documents = fileStat(docset.info.documentsDir);
      db.prepare(
        `INSERT INTO docsets (path, name, title, dsidx_mtime, dsidx_size, documents_mtime, page_count, indexed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           name = excluded.name,
           title = excluded.title,
           dsidx_mtime = excluded.dsidx_mtime,
           dsidx_size = excluded.dsidx_size,
           documents_mtime = excluded.documents_mtime,
           page_count = excluded.page_count,
           indexed_at = excluded.indexed_at`,
      ).run(
        docset.path,
        docset.name,
        docset.title,
        dsidx.mtime,
        dsidx.size,
        documents.mtime,
        pages,
        Date.now(),
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    options.onProgress?.(`${docset.name}: indexed ${pages} pages`);
    return { docset: docset.name, indexed: true, pages };
  }

  /** Run a MATCH expression against indexed pages. */
  search(match: string, options: { docsetPath?: string; limit?: number } = {}): FtsHit[] {
    const db = this.requireDb();
    const limit = options.limit ?? 20;
    const sql = options.docsetPath
      ? `SELECT docset, path, title,
                snippet(pages_fts, 1, '[', ']', '…', 24) AS snippet,
                bm25(pages_fts, 5.0, 1.0) AS rank
         FROM pages_fts
         WHERE pages_fts MATCH ? AND docset = ?
         ORDER BY rank
         LIMIT ?`
      : `SELECT docset, path, title,
                snippet(pages_fts, 1, '[', ']', '…', 24) AS snippet,
                bm25(pages_fts, 5.0, 1.0) AS rank
         FROM pages_fts
         WHERE pages_fts MATCH ?
         ORDER BY rank
         LIMIT ?`;
    const params = options.docsetPath ? [match, options.docsetPath, limit] : [match, limit];
    const rows = db.prepare(sql).all(...params) as Array<{
      docset: string;
      path: string;
      title: string;
      snippet: string;
      rank: number;
    }>;
    return rows.map((row) => ({
      docsetPath: row.docset,
      path: row.path,
      title: row.title,
      snippet: row.snippet,
      score: -row.rank,
    }));
  }

  /** Remove index entries whose docset no longer exists on disk. */
  prune(): number {
    const db = this.requireDb();
    const rows = db.prepare("SELECT path FROM docsets").all() as Array<{ path: string }>;
    let removed = 0;
    for (const row of rows) {
      if (!fs.existsSync(row.path)) {
        db.prepare("DELETE FROM pages_fts WHERE docset = ?").run(row.path);
        db.prepare("DELETE FROM docsets WHERE path = ?").run(row.path);
        removed += 1;
      }
    }
    return removed;
  }

  stats(): Array<{ name: string; title: string; pages: number; indexedAt: number }> {
    return (
      this.requireDb()
        .prepare("SELECT name, title, page_count AS pages, indexed_at AS indexedAt FROM docsets ORDER BY title")
        .all() as Array<{ name: string; title: string; pages: number; indexedAt: number }>
    );
  }
}
