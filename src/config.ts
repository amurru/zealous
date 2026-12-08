import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface ConfigOptions {
  /** Explicit docset roots (CLI flag or environment). Overrides auto-detection. */
  docsetPaths?: string[];
  /** Explicit index database file. */
  indexFile?: string;
}

export interface ResolvedConfig {
  docsetPaths: string[];
  indexFile: string;
}

/** Candidate Zeal docset directories for the current platform. */
export function defaultDocsetCandidates(): string[] {
  const home = os.homedir();
  const candidates: string[] = [];

  if (process.platform === "darwin") {
    candidates.push(path.join(home, "Library", "Application Support", "Zeal", "Zeal", "docsets"));
  } else if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
    candidates.push(path.join(localAppData, "Zeal", "Zeal", "docsets"));
  } else {
    const dataHome = process.env.XDG_DATA_HOME ?? path.join(home, ".local", "share");
    candidates.push(path.join(dataHome, "Zeal", "Zeal", "docsets"));
    // Flatpak installation.
    candidates.push(path.join(home, ".var", "app", "org.zealdocs.Zeal", "data", "Zeal", "Zeal", "docsets"));
  }

  // Common custom location when the Zeal library was configured elsewhere.
  candidates.push(path.join(home, "Documents", "Zeal", "docsets"));
  return candidates;
}

function splitPathList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => entry.replace(/^~(?=$|\/|\\)/, os.homedir()));
}

function uniqueRealPaths(paths: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of paths) {
    const resolved = path.resolve(entry);
    let key = resolved;
    try {
      key = fs.realpathSync(resolved);
    } catch {
      // Path does not exist yet; keep the resolved form.
    }
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(resolved);
  }
  return result;
}

/** Resolve docset roots: explicit options > environment > auto-detection. */
export function resolveDocsetPaths(options: ConfigOptions = {}): string[] {
  const envPaths = splitPathList(process.env.ZEAL_DOCSETS_PATH);
  const explicit = options.docsetPaths?.length ? options.docsetPaths : envPaths;

  if (explicit.length > 0) {
    return uniqueRealPaths(explicit);
  }

  const existing = defaultDocsetCandidates().filter((candidate) => {
    try {
      return fs.statSync(candidate).isDirectory();
    } catch {
      return false;
    }
  });
  return uniqueRealPaths(existing);
}

export function defaultIndexFile(): string {
  const home = os.homedir();
  if (process.platform === "darwin") {
    return path.join(home, "Library", "Caches", "zealous", "index.db");
  }
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
    return path.join(localAppData, "zealous", "cache", "index.db");
  }
  const cacheHome = process.env.XDG_CACHE_HOME ?? path.join(home, ".cache");
  return path.join(cacheHome, "zealous", "index.db");
}

export function resolveConfig(options: ConfigOptions = {}): ResolvedConfig {
  const indexFile =
    options.indexFile ??
    (process.env.ZEALOUS_INDEX_PATH ? path.resolve(process.env.ZEALOUS_INDEX_PATH) : defaultIndexFile());
  return {
    docsetPaths: resolveDocsetPaths(options),
    indexFile,
  };
}
