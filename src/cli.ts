import { parseArgs } from "node:util";
import { resolveConfig } from "./config.js";
import { Docset } from "./docsets/docset.js";
import { scanDocsets } from "./docsets/registry.js";
import { SearchIndex } from "./search/index.js";
import { DocsSearch } from "./search/search.js";

export const VERSION = "0.1.0";

const USAGE = `zealous ${VERSION} - MCP server for your local Zeal documentation library

Usage:
  zealous [serve]              Start the MCP server on stdio (default)
  zealous list                 List installed docsets
  zealous search <query...>    Search the library from the terminal
  zealous index                Build or refresh the full-text index

Options:
  --docsets-path <dir>   Docset library directory (repeatable)
  --index-path <file>    Full-text index database
  --docset <name>        Restrict search to one docset
  --limit <n>            Maximum search results (default 10)
  --force                Reindex even when docsets are unchanged
  --json                 Machine readable output
  -h, --help             Show this help
  -v, --version          Show the version

Environment:
  ZEAL_DOCSETS_PATH      Docset library directory (${":"} separated on Unix)
  ZEALOUS_INDEX_PATH     Full-text index database path
`;

interface CliOptions {
  docsetPaths?: string[];
  indexFile?: string;
  docset?: string;
  limit?: number;
  force?: boolean;
  json?: boolean;
}

async function listCommand(options: CliOptions): Promise<void> {
  const config = resolveConfig(options);
  const docsets = scanDocsets(config.docsetPaths).map((info) => new Docset(info));
  if (docsets.length === 0) {
    console.error(`No docsets found. Searched: ${config.docsetPaths.join(", ") || "(none)"}`);
    console.error("Use --docsets-path or ZEAL_DOCSETS_PATH to point at your Zeal library.");
    process.exitCode = 1;
    return;
  }
  const rows = docsets.map((docset) => {
    try {
      return {
        name: docset.name,
        title: docset.title,
        format: docset.format,
        symbols: docset.symbolCount(),
        path: docset.path,
      };
    } catch {
      return { name: docset.name, title: docset.title, format: "invalid", symbols: 0, path: docset.path };
    }
  });
  if (options.json) {
    console.log(JSON.stringify(rows, null, 2));
    return;
  }
  for (const row of rows) {
    console.log(`${row.title} - ${row.symbols} symbols - ${row.format} - ${row.path}`);
  }
}

async function searchCommand(query: string, options: CliOptions): Promise<void> {
  const config = resolveConfig(options);
  const docsets = scanDocsets(config.docsetPaths).map((info) => new Docset(info));
  if (docsets.length === 0) {
    console.error("No docsets found. Use --docsets-path or ZEAL_DOCSETS_PATH.");
    process.exitCode = 1;
    return;
  }
  const index = new SearchIndex(config.indexFile);
  const search = new DocsSearch(docsets, index);
  const target = options.docset ? search.findDocset(options.docset) : undefined;
  if (options.docset && !target) {
    console.error(`Docset "${options.docset}" not found.`);
    process.exitCode = 1;
    return;
  }
  const hits = search.search(query, { docset: target, limit: options.limit ?? 10 });
  if (options.json) {
    console.log(JSON.stringify(hits, null, 2));
    return;
  }
  if (hits.length === 0) {
    console.log(`No matches for "${query}".`);
    return;
  }
  hits.forEach((hit, position) => {
    const type = hit.type ? ` (${hit.type})` : "";
    const fragment = hit.fragment ? `#${hit.fragment}` : "";
    console.log(`${position + 1}. ${hit.name}${type} - ${hit.docset}`);
    console.log(`   ${hit.path}${fragment}`);
    if (hit.snippet) console.log(`   ${hit.snippet.replace(/\s+/g, " ").trim()}`);
  });
}

async function indexCommand(options: CliOptions): Promise<void> {
  const config = resolveConfig(options);
  const docsets = scanDocsets(config.docsetPaths).map((info) => new Docset(info));
  if (docsets.length === 0) {
    console.error("No docsets found. Use --docsets-path or ZEAL_DOCSETS_PATH.");
    process.exitCode = 1;
    return;
  }
  const index = new SearchIndex(config.indexFile);
  console.error(`Indexing ${docsets.length} docsets into ${config.indexFile}`);
  let pages = 0;
  let refreshed = 0;
  for (const docset of docsets) {
    try {
      const result = index.indexDocset(docset, { force: options.force });
      if (result.indexed) {
        refreshed += 1;
        pages += result.pages;
        console.error(`  ${docset.title}: ${result.pages} pages`);
      }
    } catch (error) {
      console.error(`  ${docset.title}: failed - ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const pruned = index.prune();
  if (pruned > 0) console.error(`Removed ${pruned} stale docset(s) from the index`);
  console.error(`Done. ${refreshed} docset(s) indexed, ${pages} pages total.`);
}

export async function runCli(argv: string[]): Promise<void> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        "docsets-path": { type: "string", multiple: true },
        "index-path": { type: "string" },
        docset: { type: "string" },
        limit: { type: "string" },
        force: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const values = parsed.values;
  if (values.help) {
    console.log(USAGE);
    return;
  }
  if (values.version) {
    console.log(VERSION);
    return;
  }

  const options: CliOptions = {
    docsetPaths: values["docsets-path"],
    indexFile: values["index-path"],
    docset: values.docset,
    limit: values.limit ? Number.parseInt(values.limit, 10) : undefined,
    force: values.force,
    json: values.json,
  };

  const [command = "serve", ...rest] = parsed.positionals;
  switch (command) {
    case "serve": {
      const { startServer } = await import("./server.js");
      await startServer({ docsetPaths: options.docsetPaths, indexFile: options.indexFile });
      return;
    }
    case "list":
      await listCommand(options);
      return;
    case "search": {
      const query = rest.join(" ").trim();
      if (!query) {
        console.error("Missing search query. Usage: zealous search <query...>");
        process.exitCode = 1;
        return;
      }
      await searchCommand(query, options);
      return;
    }
    case "index":
      await indexCommand(options);
      return;
    default:
      console.error(`Unknown command: ${command}`);
      console.error(USAGE);
      process.exitCode = 1;
  }
}
