# js-minipack

[![CI](https://github.com/tinkerverse-dev/js-minipack/actions/workflows/ci.yml/badge.svg)](https://github.com/tinkerverse-dev/js-minipack/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A minimal JavaScript module bundler implemented in Node.js ES modules with zero third-party packages.

Starting from an entry file, the bundler resolves local imports (exact path, `.js`, and `index.js`) breadth-first into a cycle-safe dependency graph, strips comments using a string-and-template-literal-aware scanner, rewrites static ES `import`/`export`/`export *` declarations into CommonJS module factories, and emits a self-executing IIFE bundle with optional manifest metrics and sanitized `//# sourceURL` annotations.

## Architecture

```text
Entry Module (entry.js)
   |
   v
graph.js      --> BFS module resolver (./mod, ./mod.js, ./mod/index.js)
   |               deduplicates visited paths to break circular imports cleanly
   v
transform.js  --> quote-aware stripComments() -> extractDependencies()
   |               rewrites import, export default/named/function/class, export *
   v
bundler.js    --> assigns integer module IDs + local path->ID mapping tables
   |               emits self-executing IIFE runtime (Object.create(null) cache)
   `--> cli.js    (CLI writing bundle file or stdout + optional --stats summary)
```

```text
src/
|-- graph.js      # BFS dependency resolver, path normalization, circular import deduplication
|-- transform.js  # String-aware comment stripper, dependency extractor, ESM-to-CJS transformer
|-- bundler.js    # Module ID registry, IIFE runtime emitter, bundle manifest & stats
`-- cli.js        # CLI supporting entry/output paths, stdout piping, and --stats
tests/
|-- bundler.test.js # Unit & execution tests for transforms, cycles, re-exports, and sourceURL
`-- cli.test.js     # End-to-end CLI bundling, barrel export *, function/class exports, error exit
```

## Quick Start

Run the native Node.js test suite:

```bash
npm test
```

Bundle an entry file from the command line with statistics:

```bash
node src/cli.js path/to/entry.js dist/bundle.js --stats
```

Sample output:

```text
[PASS] Bundled successfully to: dist/bundle.js

--- Bundle Statistics ---
Total Modules : 2
Bundle Size   : 974 bytes
Entry Point   : /path/to/entry.js
```

## Design Trade-Offs and Scope

- **Deterministic pattern rewriter**: Rewrites standard ES `import`/`export` syntax (including `export function`, `export class`, `export default`, and multiple `export * from` barrels) using deterministic helper identifiers without embedding Babel or Acorn.
- **String-aware comment stripping**: `stripComments()` tracks single quotes, double quotes, template literals, and backslash escapes so comment-like sequences inside string literals (`"/* literal */"`, `"https://..."`) remain intact.
- **Scope boundaries**: Dynamic `import()`, tree-shaking dead-code elimination, TypeScript/JSX syntax, and VLQ source maps are intentionally outside scope.

## License

MIT License. See [LICENSE](LICENSE).
