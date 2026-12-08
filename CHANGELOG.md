# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-08

### Added

- MCP server (stdio) exposing a local Zeal documentation library with the
  tools `search_docs`, `get_page`, `get_toc`, `list_docsets`,
  `related_symbols` and `docset_stats`.
- Support for both docset index formats: classic Dash (`searchIndex` table)
  and ZDash (`searchIndex` view with fragments).
- Symbol search over `docSet.dsidx` merged with BM25-ranked full-text search
  (SQLite FTS5) over extracted documentation HTML.
- Lazy, incremental per-docset indexing with an on-disk cache.
- CLI: `serve`, `list`, `search`, `index`.
- Docset discovery via `--docsets-path`, `ZEAL_DOCSETS_PATH` or platform
  defaults, plus configurable index path via `--index-path` /
  `ZEALOUS_INDEX_PATH`.
- Synthetic Dash and ZDash docset test fixtures and Vitest suites.

### Security

- Document paths are confined to each docset's `Documents` directory, with
  symlink containment checks and safe handling of malformed percent-encoding.
- Docset indexes are opened read-only; page reads are size-capped.
- Prompt-injection risk documented in the server instructions and README.
