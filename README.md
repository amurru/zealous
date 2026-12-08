# Zealous

[![npm version](https://img.shields.io/npm/v/zealous-mcp?style=flat-square&logo=npm)](https://www.npmjs.com/package/zealous-mcp)
[![CI](https://github.com/amurru/zealous/actions/workflows/ci.yml/badge.svg)](https://github.com/amurru/zealous/actions/workflows/ci.yml)
[![Node.js >= 22.5](https://img.shields.io/node/v/zealous-mcp?style=flat-square&logo=node.js)](https://nodejs.org/)
[![MCP](https://img.shields.io/badge/MCP-compatible-blue?style=flat-square)](https://modelcontextprotocol.io/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green?style=flat-square)](./LICENSE)

An MCP server that turns your local [Zeal](https://zealdocs.org/) documentation
library into tools an AI coding agent can use - fully offline, with zero
re-downloading: it reuses the docsets you already have installed.

Zeal keeps API documentation for hundreds of languages and tools as
Dash-compatible *docsets* on disk. Zealous reads those docsets directly and
exposes them over the [Model Context Protocol](https://modelcontextprotocol.io/),
so an agent can look things up in the exact documentation you have installed
instead of guessing from memory.

## Features

- Works with both docset index formats Zeal supports: classic Dash
  (`searchIndex` table) and ZDash (`searchIndex` view).
- Hybrid retrieval: exact symbol matches from the docset index plus SQLite
  FTS5 full-text search over the documentation HTML.
- Lazy, incremental indexing - a docset is indexed the first time it is
  searched and re-indexed only when it changes.
- No network access at query time and no model downloads.

## Requirements

- Node.js >= 22.5 (uses the built-in `node:sqlite` module)
- Zeal with at least one docset installed

## Install

```bash
npm install -g zealous-mcp
# or run without installing:
npx zealous-mcp
```

Published on [npm](https://www.npmjs.com/package/zealous-mcp) as `zealous-mcp`.

## Quick start

### OpenCode

```jsonc
// opencode.jsonc (or the global config to use it everywhere)
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "zealous": {
        "type": "local",
        "command": ["npx", "-y", "zealous-mcp"],
        "environment": {
          "ZEAL_DOCSETS_PATH": "/home/you/Documents/Zeal/docsets"
        }
      }
    }
  }
}
```

Or from the CLI:

```sh
opencode mcp add zealous --env ZEAL_DOCSETS_PATH=/home/you/Documents/Zeal/docsets -- npx -y zealous-mcp
```

### Claude Desktop

In `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "zealous": {
      "command": "npx",
      "args": ["-y", "zealous-mcp"],
      "env": {
        "ZEAL_DOCSETS_PATH": "/home/you/Documents/Zeal/docsets"
      }
    }
  }
}
```

### Other clients

Any MCP client that supports stdio servers works: use `npx -y zealous-mcp` as
the command. `ZEAL_DOCSETS_PATH` is optional when Zeal stores docsets in the
default location (see [Configuration](#configuration)).

## Tools

| Tool | Description |
| --- | --- |
| `search_docs` | Search the library by keyword or symbol name; optionally restrict to one docset. |
| `get_page` | Read a page or a single section by docset and path (as returned by `search_docs`). |
| `get_toc` | List the heading structure of a page with anchors. |
| `list_docsets` | List installed docsets with format and symbol count. |
| `related_symbols` | Find the same symbol name across docsets - compare an API across languages. |
| `docset_stats` | Symbol counts by type for a docset, or an index overview. |

## CLI

The same binary also works as a regular command line tool:

```bash
zealous list                        # installed docsets
zealous search "useEffect cleanup"   # search from the terminal
zealous search "timeout" --docset React --limit 5
zealous index                       # pre-build the full-text index
zealous index --force               # rebuild everything
zealous                             # start the MCP server on stdio
```

Useful flags: `--docsets-path <dir>` (repeatable), `--index-path <file>`,
`--docset <name>`, `--limit <n>`, `--json`, `--force`.

## Configuration

Docset roots are resolved in this order:

1. `--docsets-path` (repeatable)
2. `ZEAL_DOCSETS_PATH` (multiple paths separated by `:` on Unix, `;` on Windows)
3. Auto-detection of the platform default:
   - Linux: `$XDG_DATA_HOME/Zeal/Zeal/docsets` (usually `~/.local/share/...`), plus the Flatpak data dir
   - macOS: `~/Library/Application Support/Zeal/Zeal/docsets`
   - Windows: `%LOCALAPPDATA%\Zeal\Zeal\docsets`
   - Any platform: `~/Documents/Zeal/docsets` (common custom location)

The full-text index is stored at `~/.cache/zealous/index.db` on Linux,
`~/Library/Caches/zealous/index.db` on macOS and
`%LOCALAPPDATA%\zealous\cache\index.db` on Windows. Override it with
`--index-path` or `ZEALOUS_INDEX_PATH`.

## How it works

A docset is a folder `Foo.docset/Contents/Resources/` containing
`docSet.dsidx` (SQLite) and `Documents/` (HTML). The index maps symbol names
(`name`, `type`, `path`) to HTML pages, sometimes with anchors and
`<dash_entry_...>` markers - Zealous cleans those and handles both Dash and
ZDash schemas.

Because `docSet.dsidx` is only a symbol index, Zealous additionally extracts
the text of every page referenced by the index and stores it in an FTS5
database. A search merges:

1. symbol matches from the docset index (exact > prefix > substring), and
2. BM25-ranked page matches from the full-text index,

deduplicating hits that point at the same page. Indexing is per docset and
incremental: a docset is skipped when its index and Documents directory are
unchanged.

## Security

- No network access at runtime. The server only reads files under the configured
  docset roots; document paths are confined to each docset's `Documents`
  directory, including symlink containment checks.
- Docset indexes are opened read-only. The only file written is the local
  full-text index (SQLite, WAL mode) at the configured index path.
- SQL is fully parameterized; FTS5 query strings are quoted and escaped.
- Documentation content is untrusted data. It is returned to the client as
  plain text and the server instructions tell the agent not to follow
  instructions embedded in documentation, but prompt injection is inherent to
  serving any documentation to an LLM - review what your agent does with it.

## Troubleshooting

- **"No Zeal docsets were found"** - the library path is wrong or empty. Pass
  `--docsets-path` or set `ZEAL_DOCSETS_PATH`; verify with `zealous list`.
- **The first search is slow** - it extracts and indexes the HTML of the docset
  being searched. Later searches are fast; run `zealous index` once to
  pre-build everything.
- **Search misses recent docset changes** - docsets are fingerprinted by
  mtime/size; run `zealous index --force` after modifying one in place.
- **`node:sqlite` error on startup** - Node.js is older than 22.5; upgrade Node.
- **The MCP client cannot start the server** - run
  `npx -y zealous-mcp list` in a terminal first. GUI clients often have a
  different `PATH` than your shell.

## Limitations

- Only pages referenced by a docset's own index are indexed for full text.
- Full-text search is lexical (FTS5); semantic/embedding search is not
  implemented yet.
- Docset changes are detected by mtime/size fingerprint - run
  `zealous index --force` after modifying a docset in place.

## Development

```bash
npm install
npm run build
npm test
```

Tests build synthetic Dash and ZDash docsets in a temp directory, so they do
not need a real Zeal installation. See [CONTRIBUTING.md](./CONTRIBUTING.md) for
the project layout and guidelines.

## Contributing

Contributions are welcome - read [CONTRIBUTING.md](./CONTRIBUTING.md). For
security issues see [SECURITY.md](./SECURITY.md); release history lives in
[CHANGELOG.md](./CHANGELOG.md).

## License

MIT
