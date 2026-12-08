import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type DocsetFormat = "dash" | "zdash";

export interface DocsetInfo {
  /** Directory containing the `.docset` bundle. */
  root: string;
  /** Absolute path to the `.docset` bundle. */
  path: string;
  /** Short name derived from the bundle directory name. */
  name: string;
  /** Human readable title from meta.json / Info.plist when available. */
  title: string;
  documentsDir: string;
  dsidxPath: string;
}

export interface SymbolEntry {
  name: string;
  type: string;
  /** Path relative to the Documents directory, with Dash markers removed. */
  path: string;
  fragment?: string;
  external?: boolean;
}

export interface CleanedPath {
  path: string;
  fragment?: string;
  external: boolean;
}

const DASH_MARKER = /<dash_entry_.*?>/g;

/**
 * Dash/Zeal index paths can embed `<dash_entry_...>` markers, `#fragments`
 * and even absolute URLs. Split them into a usable document path.
 */
export function cleanIndexPath(rawPath: string, rawFragment?: string): CleanedPath {
  const withoutMarkers = rawPath.replace(DASH_MARKER, "");
  const hashIndex = withoutMarkers.indexOf("#");
  const filePart = hashIndex === -1 ? withoutMarkers : withoutMarkers.slice(0, hashIndex);
  const inlineFragment = hashIndex === -1 ? undefined : withoutMarkers.slice(hashIndex + 1);
  const fragment = (rawFragment ?? "").replace(DASH_MARKER, "") || inlineFragment;
  const external = /^https?:\/\//i.test(filePart);
  return {
    path: filePart,
    fragment: fragment || undefined,
    external,
  };
}

function readMetaTitle(docsetDir: string): string | undefined {
  const metaPath = path.join(docsetDir, "meta.json");
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as { title?: string; name?: string };
    return meta.title ?? meta.name;
  } catch {
    return undefined;
  }
}

function readPlistTitle(docsetDir: string): string | undefined {
  const plistPath = path.join(docsetDir, "Contents", "Info.plist");
  try {
    const plist = fs.readFileSync(plistPath, "utf8");
    for (const key of ["CFBundleDisplayName", "CFBundleName"]) {
      const match = plist.match(
        new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`),
      );
      if (match) return match[1];
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function createDocsetInfo(root: string, docsetDir: string): DocsetInfo {
  const name = path.basename(docsetDir).replace(/\.docset$/, "");
  return {
    root,
    path: docsetDir,
    name,
    title: readMetaTitle(docsetDir) ?? readPlistTitle(docsetDir) ?? name,
    documentsDir: path.join(docsetDir, "Contents", "Resources", "Documents"),
    dsidxPath: path.join(docsetDir, "Contents", "Resources", "docSet.dsidx"),
  };
}

/** Open Datash/Zeal index databases lazily and expose typed queries. */
export class Docset {
  private db?: DatabaseSync;
  private formatValue?: DocsetFormat;
  private hasFragmentColumn = false;

  constructor(readonly info: DocsetInfo) {}

  get name(): string {
    return this.info.name;
  }

  get title(): string {
    return this.info.title;
  }

  get path(): string {
    return this.info.path;
  }

  open(): this {
    if (this.db) return this;
    const db = new DatabaseSync(this.info.dsidxPath, { readOnly: true });
    const indexKind = db
      .prepare("SELECT type FROM sqlite_master WHERE name = 'searchIndex'")
      .get() as { type?: string } | undefined;
    if (!indexKind?.type) {
      db.close();
      throw new Error(`No searchIndex in ${this.info.dsidxPath}`);
    }
    this.formatValue = indexKind.type === "view" ? "zdash" : "dash";
    const columns = db.prepare("PRAGMA table_info(searchIndex)").all() as Array<{ name: string }>;
    this.hasFragmentColumn = columns.some((column) => column.name === "fragment");
    this.db = db;
    return this;
  }

  close(): void {
    this.db?.close();
    this.db = undefined;
  }

  get format(): DocsetFormat {
    this.open();
    return this.formatValue!;
  }

  private requireDb(): DatabaseSync {
    this.open();
    return this.db!;
  }

  symbolCount(): number {
    const row = this.requireDb()
      .prepare("SELECT COUNT(*) AS count FROM searchIndex")
      .get() as { count: number };
    return Number(row.count);
  }

  typeCounts(): Array<{ type: string; count: number }> {
    return this.requireDb()
      .prepare("SELECT type, COUNT(*) AS count FROM searchIndex GROUP BY type ORDER BY count DESC")
      .all() as Array<{ type: string; count: number }>;
  }

  /** Case-insensitive substring search over symbol names. */
  findSymbols(query: string, limit = 100): SymbolEntry[] {
    const db = this.requireDb();
    const escaped = query.replace(/[\\%_]/g, (char) => `\\${char}`);
    const fragmentSelect = this.hasFragmentColumn ? "fragment" : "NULL AS fragment";
    const rows = db
      .prepare(
        `SELECT name, type, path, ${fragmentSelect}
         FROM searchIndex
         WHERE name LIKE ? ESCAPE '\\'
         ORDER BY length(name), name
         LIMIT ?`,
      )
      .all(`%${escaped}%`, limit) as Array<{
      name: string;
      type: string;
      path: string;
      fragment: string | null;
    }>;
    return rows.map((row) => {
      const cleaned = cleanIndexPath(row.path, row.fragment ?? undefined);
      return {
        name: row.name,
        type: row.type,
        path: cleaned.path,
        fragment: cleaned.fragment,
        external: cleaned.external,
      };
    });
  }

  /** All distinct document paths referenced by the index. */
  documentPaths(): string[] {
    const db = this.requireDb();
    const fragmentSelect = this.hasFragmentColumn ? "fragment" : "NULL AS fragment";
    const rows = db
      .prepare(`SELECT DISTINCT path, ${fragmentSelect} FROM searchIndex`)
      .all() as Array<{ path: string; fragment: string | null }>;
    const seen = new Set<string>();
    const result: string[] = [];
    for (const row of rows) {
      const cleaned = cleanIndexPath(row.path, row.fragment ?? undefined);
      if (cleaned.external || !cleaned.path) continue;
      if (seen.has(cleaned.path)) continue;
      seen.add(cleaned.path);
      result.push(cleaned.path);
    }
    return result;
  }

  /** Resolve a docset-relative document path, guarding against traversal and symlink escapes. */
  resolveDocumentPath(relativePath: string): string | undefined {
    const documentsRoot = path.resolve(this.info.documentsDir);
    const rawPath = relativePath.split("#")[0];
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawPath);
    } catch {
      // Malformed percent-encoding: fall back to the literal path.
      decoded = rawPath;
    }
    const resolved = path.resolve(documentsRoot, decoded);
    if (resolved !== documentsRoot && !resolved.startsWith(documentsRoot + path.sep)) {
      return undefined;
    }
    // Follow symlinks and re-check containment so a docset cannot point outside
    // its Documents directory. Non-existent candidates keep the lexical path.
    try {
      const realRoot = fs.realpathSync(documentsRoot);
      const realResolved = fs.realpathSync(resolved);
      if (realResolved !== realRoot && !realResolved.startsWith(realRoot + path.sep)) {
        return undefined;
      }
      return realResolved;
    } catch {
      return resolved;
    }
  }
}
