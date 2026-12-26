/**
 * Comprehensive Automated Test Suite for Minimal Module Bundler.
 * Tests dependency extraction, AST code transformation, graph construction,
 * circular dependency handling, and runtime evaluation via Node.js vm.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import vm from "node:vm";

import { extractDependencies, transformCode } from "../src/transform.js";
import { resolveModulePath, createAsset, buildGraph } from "../src/graph.js";
import { bundle, bundleEntry } from "../src/bundler.js";

// Helper to create a temporary test fixture directory
function createTempFixtureDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "minipack-bundler-test-"));
  return {
    dir,
    writeFile: (relativePath, content) => {
      const fullPath = path.join(dir, relativePath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, "utf-8");
      return fullPath;
    },
    cleanup: () => {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch (err) {
        // ignore cleanup error on Windows temp lock
      }
    },
  };
}

// 1. Dependency Extraction & Code Transformation
test("extractDependencies finds default, named, and require imports", () => {
  const code = `
    import defaultExport from './first.js';
    import { foo, bar as baz } from './second.js';
    import './side-effect.js';
    const cjs = require('./cjs-module.js');
  `;
  const deps = extractDependencies(code);
  assert.deepEqual(deps.sort(), [
    "./cjs-module.js",
    "./first.js",
    "./second.js",
    "./side-effect.js",
  ]);
});

test("transformCode transforms export default and named exports to CJS", () => {
  const code = `
    export const answer = 42;
    export default function add(a, b) {
      return a + b;
    }
  `;
  const transformed = transformCode(code);
  assert.ok(transformed.includes("module.exports.answer ="));
  assert.ok(transformed.includes("function add("));
});

test("transformCode transforms import statements to require bindings", () => {
  const code = `
    import msg from './message.js';
    import { add, sub as subtract } from './math.js';
  `;
  const transformed = transformCode(code);
  assert.ok(transformed.includes("require('./message.js')"));
  assert.ok(transformed.includes("require('./math.js')"));
  assert.ok(transformed.includes("subtract"));
});

// 2. Path Resolution & Asset Creation
test("resolveModulePath resolves exact path, omitted extension, and index.js", () => {
  const fixture = createTempFixtureDir();
  try {
    fixture.writeFile("foo.js", "export default 'foo';");
    fixture.writeFile("bar/index.js", "export default 'bar';");

    const resolvedFooExact = resolveModulePath(fixture.dir, "./foo.js");
    assert.equal(resolvedFooExact, path.normalize(path.join(fixture.dir, "foo.js")));

    const resolvedFooNoExt = resolveModulePath(fixture.dir, "./foo");
    assert.equal(resolvedFooNoExt, path.normalize(path.join(fixture.dir, "foo.js")));

    const resolvedBarDir = resolveModulePath(fixture.dir, "./bar");
    assert.equal(resolvedBarDir, path.normalize(path.join(fixture.dir, "bar/index.js")));
  } finally {
    fixture.cleanup();
  }
});

test("resolveModulePath throws clear error when target does not exist", () => {
  const fixture = createTempFixtureDir();
  try {
    assert.throws(() => {
      resolveModulePath(fixture.dir, "./nonexistent.js");
    }, /Module not found/);
  } finally {
    fixture.cleanup();
  }
});

test("createAsset correctly parses file dependencies and assigns ID", () => {
  const fixture = createTempFixtureDir();
  try {
    const entryPath = fixture.writeFile(
      "entry.js",
      "import helper from './helper.js'; export default helper * 2;"
    );
    const asset = createAsset(entryPath, 0);
    assert.equal(asset.id, 0);
    assert.deepEqual(asset.dependencies, ["./helper.js"]);
    assert.ok(asset.code.includes("require('./helper.js')"));
  } finally {
    fixture.cleanup();
  }
});

// 3. Graph Construction
test("buildGraph creates linear asset graph with mapping tables", () => {
  const fixture = createTempFixtureDir();
  try {
    fixture.writeFile("c.js", "export default 'end';");
    fixture.writeFile("b.js", "import c from './c.js'; export default 'b+' + c;");
    const entry = fixture.writeFile("a.js", "import b from './b.js'; export default 'a+' + b;");

    const graph = buildGraph(entry);
    assert.equal(graph.length, 3);
    assert.equal(graph[0].id, 0);
    assert.equal(graph[1].id, 1);
    assert.equal(graph[2].id, 2);
    assert.equal(graph[0].mapping["./b.js"], 1);
    assert.equal(graph[1].mapping["./c.js"], 2);
  } finally {
    fixture.cleanup();
  }
});

test("buildGraph handles diamond dependencies without duplicate assets", () => {
  const fixture = createTempFixtureDir();
  try {
    // A -> B -> D
    // A -> C -> D
    fixture.writeFile("d.js", "export const value = 100;");
    fixture.writeFile("b.js", "import { value } from './d.js'; export const bVal = value + 10;");
    fixture.writeFile("c.js", "import { value } from './d.js'; export const cVal = value + 20;");
    const entry = fixture.writeFile(
      "a.js",
      "import { bVal } from './b.js'; import { cVal } from './c.js'; export default bVal + cVal;"
    );

    const graph = buildGraph(entry);
    // Unique assets should be A(0), B(1), C(2), D(3)
    assert.equal(graph.length, 4);
    const bAsset = graph.find((m) => m.filePath.endsWith("b.js"));
    const cAsset = graph.find((m) => m.filePath.endsWith("c.js"));
    const dAsset = graph.find((m) => m.filePath.endsWith("d.js"));
    assert.equal(bAsset.mapping["./d.js"], dAsset.id);
    assert.equal(cAsset.mapping["./d.js"], dAsset.id);
  } finally {
    fixture.cleanup();
  }
});

test("buildGraph handles circular dependencies safely without infinite loop", () => {
  const fixture = createTempFixtureDir();
  try {
    // A -> B -> A
    fixture.writeFile("b.js", "import a from './a.js'; export default 'b';");
    const entry = fixture.writeFile("a.js", "import b from './b.js'; export default 'a';");

    const graph = buildGraph(entry);
    assert.equal(graph.length, 2);
    assert.equal(graph[0].mapping["./b.js"], 1);
    assert.equal(graph[1].mapping["./a.js"], 0);
  } finally {
    fixture.cleanup();
  }
});

// 4. Runtime Bundle Execution via Node.js vm
test("bundle executes standalone single module and returns export", () => {
  const fixture = createTempFixtureDir();
  try {
    const entry = fixture.writeFile("entry.js", "export default 123 * 2;");
    const bundleCode = bundleEntry(entry);

    const sandbox = {};
    const result = vm.runInNewContext(bundleCode, sandbox);
    assert.equal(result, 246);
  } finally {
    fixture.cleanup();
  }
});

test("bundle executes multi-module graph with default export chaining", () => {
  const fixture = createTempFixtureDir();
  try {
    fixture.writeFile("name.js", "export default 'World';");
    fixture.writeFile(
      "greet.js",
      "import name from './name.js'; export default 'Hello, ' + name + '!';"
    );
    const entry = fixture.writeFile(
      "main.js",
      "import msg from './greet.js'; export default msg.toUpperCase();"
    );

    const bundleCode = bundleEntry(entry);
    const result = vm.runInNewContext(bundleCode, {});
    assert.equal(result, "HELLO, WORLD!");
  } finally {
    fixture.cleanup();
  }
});

test("bundle supports named exports and arithmetic operations", () => {
  const fixture = createTempFixtureDir();
  try {
    fixture.writeFile("math.js", "export const PI = 3.14; export const square = (x) => x * x;");
    const entry = fixture.writeFile(
      "calc.js",
      "import { PI, square } from './math.js'; export default square(10) * PI;"
    );

    const bundleCode = bundleEntry(entry);
    const result = vm.runInNewContext(bundleCode, {});
    assert.equal(result, 314);
  } finally {
    fixture.cleanup();
  }
});

test("bundle caches modules so shared dependency evaluates only once", () => {
  const fixture = createTempFixtureDir();
  try {
    fixture.writeFile(
      "counter.js",
      "let count = 0; count++; export default count;"
    );
    fixture.writeFile(
      "m1.js",
      "import c from './counter.js'; export default c;"
    );
    fixture.writeFile(
      "m2.js",
      "import c from './counter.js'; export default c;"
    );
    const entry = fixture.writeFile(
      "main.js",
      "import c1 from './m1.js'; import c2 from './m2.js'; export default { c1, c2 };"
    );

    const bundleCode = bundleEntry(entry);
    const result = vm.runInNewContext(bundleCode, {});
    assert.equal(result.c1, 1);
    assert.equal(result.c2, 1);
  } finally {
    fixture.cleanup();
  }
});

test("bundle executes side-effect imports that mutate global environment", () => {
  const fixture = createTempFixtureDir();
  try {
    fixture.writeFile("init.js", "globalThis.__INITIALIZED__ = true;");
    const entry = fixture.writeFile(
      "app.js",
      "import './init.js'; export default globalThis.__INITIALIZED__;"
    );

    const bundleCode = bundleEntry(entry);
    const sandbox = { globalThis: {} };
    const result = vm.runInNewContext(bundleCode, sandbox);
    assert.equal(result, true);
  } finally {
    fixture.cleanup();
  }
});

test("bundle executes nested directory hierarchy modules", () => {
  const fixture = createTempFixtureDir();
  try {
    fixture.writeFile("src/utils/string.js", "export const trim = (s) => s.trim();");
    fixture.writeFile(
      "src/core/parser.js",
      "import { trim } from '../utils/string.js'; export const parse = (s) => s.split(',').map((x) => trim(x));"
    );
    const entry = fixture.writeFile(
      "index.js",
      "import { parse } from './src/core/parser.js'; export default parse(' a , b , c ');"
    );

    const bundleCode = bundleEntry(entry);
    const result = vm.runInNewContext(bundleCode, {});
    assert.deepEqual(Array.from(result), ["a", "b", "c"]);
  } finally {
    fixture.cleanup();
  }
});

test("bundle handles multiple named exports correctly without collisions", () => {
  const fixture = createTempFixtureDir();
  try {
    fixture.writeFile(
      "constants.js",
      "export const A = 10; export const B = 20; export const C = 30;"
    );
    const entry = fixture.writeFile(
      "index.js",
      "import { A, B, C } from './constants.js'; export default A + B + C;"
    );

    const bundleCode = bundleEntry(entry);
    const result = vm.runInNewContext(bundleCode, {});
    assert.equal(result, 60);
  } finally {
    fixture.cleanup();
  }
});

test("bundle runtime throws error if mapped child module is missing from registry", () => {
  const brokenBundle = `
    (function(modules) {
      function require(id) {
        var mod = modules[id];
        if (!mod) throw new Error("Cannot find module id " + id);
        var fn = mod[0];
        var mapping = mod[1];
        function localRequire(p) { return require(mapping[p]); }
        var module = { exports: {} };
        fn(localRequire, module, module.exports);
        return module.exports;
      }
      return require(0);
    })({
      0: [function(require, module, exports) { require('./missing.js'); }, { './missing.js': 999 }]
    });
  `;
  assert.throws(() => {
    vm.runInNewContext(brokenBundle, {});
  }, /Cannot find module id 999/);
});

test("extractDependencies ignores pseudo-imports inside line and block comments", () => {
  const code = `
    // import ignoredLine from './nonexistent_line.js';
    /* 
       import ignoredBlock from './nonexistent_block.js';
       const cjs = require('./nonexistent_cjs.js');
    */
    import realModule from './real.js';
  `;
  const deps = extractDependencies(code);
  assert.deepEqual(deps, ["./real.js"]);
});

test("bundle supports re-exporting syntax export from other module", () => {
  const fixture = createTempFixtureDir();
  try {
    fixture.writeFile("origin.js", "export const foo = 100; export const bar = 200;");
    fixture.writeFile("barrel.js", "export { foo, bar as baz } from './origin.js';");
    const entry = fixture.writeFile(
      "main.js",
      "import { foo, baz } from './barrel.js'; export default foo + baz;"
    );

    const bundleCode = bundleEntry(entry);
    const result = vm.runInNewContext(bundleCode, {});
    assert.equal(result, 300);
  } finally {
    fixture.cleanup();
  }
});

test("bundle with options.stats returns metrics and asset manifest", () => {
  const fixture = createTempFixtureDir();
  try {
    fixture.writeFile("sub.js", "export default 5;");
    const entry = fixture.writeFile("entry.js", "import sub from './sub.js'; export default sub * 10;");

    const result = bundleEntry(entry, { stats: true });
    assert.equal(typeof result.code, "string");
    assert.equal(result.stats.moduleCount, 2);
    assert.ok(result.stats.bundleSize > 0);
    assert.equal(result.manifest.length, 2);
    assert.equal(result.manifest[0].id, 0);
  } finally {
    fixture.cleanup();
  }
});

test("transformCode preserves string literals containing import statements", () => {
  const fixture = createTempFixtureDir();
  try {
    const entry = fixture.writeFile(
      "entry.js",
      "export default 'import foo from bar;';"
    );
    const bundleCode = bundleEntry(entry);
    const result = vm.runInNewContext(bundleCode, {});
    assert.equal(result, "import foo from bar;");
  } finally {
    fixture.cleanup();
  }
});

test("cli bundles entry file to output destination correctly", async () => {
  const fixture = createTempFixtureDir();
  try {
    fixture.writeFile("dep.js", "export default 42;");
    const entry = fixture.writeFile("main.js", "import d from './dep.js'; export default d + 8;");
    const outBundle = path.join(fixture.dir, "out.js");

    const { fileURLToPath } = await import("node:url");
    const cliPath = fileURLToPath(new URL("../src/cli.js", import.meta.url));
    const { execSync } = await import("node:child_process");
    execSync(`node "${cliPath}" "${entry}" "${outBundle}" --stats`, { stdio: "pipe" });

    assert.ok(fs.existsSync(outBundle));
    const content = fs.readFileSync(outBundle, "utf-8");
    const res = vm.runInNewContext(content, {});
    assert.equal(res, 50);
  } finally {
    fixture.cleanup();
  }
});



test("extractDependencies resists ReDoS inputs and handles compound imports", () => {
  const t0 = Date.now();
  assert.deepEqual(extractDependencies("import " + "$".repeat(5000)), []);
  assert.deepEqual(extractDependencies("import * as " + "$$* as ".repeat(500)), []);
  assert.deepEqual(extractDependencies("export *" + " *".repeat(5000)), []);
  const elapsedMs = Date.now() - t0;
  assert.ok(elapsedMs < 200, `Expected linear-time scan, took ${elapsedMs}ms`);

  const compound = [
    "import def, { a, b as c } from './compound.js';",
    "import d2, * as ns from './ns.js';",
    "export * as re from './re.js';",
    "export { x } from './x.js';",
  ].join("\n");
  const deps = extractDependencies(compound).sort();
  assert.deepEqual(deps, ["./compound.js", "./ns.js", "./re.js", "./x.js"]);
});
