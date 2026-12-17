# js-minipack

A minimal JavaScript module bundler implemented in Node.js ES modules with zero third-party packages.

Starting from an entry file, the bundler traverses local imports breadth-first to build a dependency graph, detects circular imports explicitly, strips comments cleanly before rewriting static `import`/`export` statements into CommonJS-compatible module factories, and emits a self-executing IIFE bundle with `# sourceURL` annotations.

## Architecture

```text
src/
|-- graph.js      # BFS dependency resolver and circular import detection
|-- transform.js  # ES module import/export -> factory wrapper transformation
|-- bundler.js    # Module ID assignment and self-contained IIFE emitter
`-- cli.js        # CLI supporting output path and --stats reporting
```

## Quick Start

```bash
npm test
node src/cli.js <entry-file> dist/bundle.js --stats
```

## Scope Boundaries

Code transformation uses deterministic token/pattern rewriting tailored for standard ES `import`/`export` declarations rather than embedding a full Babel AST parser. Arbitrary dynamic `import()` expressions and JSX syntax are intentionally outside scope.

## License

MIT License. See [LICENSE](LICENSE).
