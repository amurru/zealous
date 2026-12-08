import fs from "node:fs";
import path from "node:path";
import { createDocsetInfo, type DocsetInfo } from "./docset.js";

/** Scan docset roots for `.docset` bundles with an index and Documents dir. */
export function scanDocsets(roots: string[]): DocsetInfo[] {
  const docsets: DocsetInfo[] = [];
  for (const root of roots) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.endsWith(".docset")) continue;
      const docsetDir = path.join(root, entry.name);
      const info = createDocsetInfo(root, docsetDir);
      if (!fs.existsSync(info.dsidxPath) || !fs.existsSync(info.documentsDir)) continue;
      docsets.push(info);
    }
  }
  return docsets.sort((a, b) => a.title.localeCompare(b.title));
}
