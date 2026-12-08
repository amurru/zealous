# Contributing

Thanks for helping improve Zealous! This project is an MCP server that exposes
local Zeal docsets to AI agents.

## Development Setup

Requirements: Node.js >= 22.5 (the project uses the built-in `node:sqlite`
module) and npm.

```bash
npm install
npm run build       # compile to dist/
npm run typecheck   # tsc --noEmit
npm test            # vitest
```

Run the server from source during development:

```bash
npm run dev -- list --docsets-path ~/Documents/Zeal/docsets
npm run dev -- search "useEffect cleanup"
npm run dev -- serve            # MCP server on stdio
```

Tests build synthetic Dash and ZDash docsets in a temp directory
(`tests/fixture.ts`), so a real Zeal installation is not needed for the test
suite. A real library is useful for manual smoke tests.

## Project Layout

```
src/
  index.ts          CLI entrypoint
  cli.ts            serve | list | search | index commands
  config.ts         docset path and index path resolution
  server.ts         MCP server and tool registration
  docsets/
    docset.ts       Dash/ZDash index readers, path cleaning and containment
    registry.ts     scans library roots for .docset bundles
    pages.ts        page and section loading
  search/
    extract.ts      HTML -> text with heading anchors and offsets
    index.ts        incremental FTS5 index
    query.ts        FTS5 MATCH query cascade
    search.ts       symbol + full-text result merging
tests/              vitest suites and the synthetic docset fixture
```

## Guidelines

- TypeScript strict mode, ESM with `NodeNext` module resolution.
- Keep runtime dependencies minimal and avoid native modules - the package
  must run from `npx` on any platform.
- No network access at query time.
- Every behavior change needs a test. Prefer extending the synthetic fixture
  over committing binary docsets.
- Handle both docset formats (Dash `searchIndex` table and ZDash view) when
  touching index code.
- Update `README.md` and `CHANGELOG.md` for user-visible changes.

## Commits and Pull Requests

- Keep commits focused and use imperative messages
  (e.g. "Add section extraction to get_page").
- Before opening a PR: `npm run typecheck && npm test`.
- Describe the motivation, the change, and how you verified it.

## Releasing

1. Update `CHANGELOG.md` and the version in `package.json`.
2. Run the full check: `npm run typecheck && npm test`.
3. `npm pack --dry-run` to inspect the tarball.
4. `npm publish`.
