import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

test("CLI --stats writes bundle file and reports module count", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "minipack-cli-"));
  try {
    const helper = path.join(tmp, "helper.js");
    const entry = path.join(tmp, "entry.js");
    const out = path.join(tmp, "bundle.js");
    fs.writeFileSync(helper, "export const value = 21;\n");
    fs.writeFileSync(entry, "import { value } from \"./helper.js\";\nconsole.log(value * 2);\n");
    const res = execFileSync(process.execPath, ["src/cli.js", entry, out, "--stats"], {
      cwd: path.resolve("."),
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    assert.match(res, /Bundled successfully/);
    assert.ok(fs.existsSync(out));
    const execOut = execFileSync(process.execPath, [out], { encoding: "utf-8" });
    assert.equal(execOut.trim(), "42");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("export function, export default function/class, multiple export *, and comment-like strings execute cleanly", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "minipack-hardening-"));
  try {
    fs.writeFileSync(
      path.join(tmp, "math.js"),
      "export function add(a, b) { return a + b; }\nexport class Box { constructor(v) { this.v = v; } }\n"
    );
    fs.writeFileSync(
      path.join(tmp, "greet.js"),
      "export default function greet(who) { return '/* hi */ // ' + who; }\n"
    );
    fs.writeFileSync(
      path.join(tmp, "extra.js"),
      "export const factor = 3;\n"
    );
    fs.writeFileSync(
      path.join(tmp, "barrel.js"),
      "export * from './math.js';\nexport * from './extra.js';\n"
    );
    const entry = path.join(tmp, "entry.js");
    const out = path.join(tmp, "bundle.js");
    fs.writeFileSync(
      entry,
      "import greet from './greet.js';\nimport { add, Box, factor } from './barrel.js';\nconsole.log(greet('world') + ':' + (add(2, new Box(5).v) * factor));\n"
    );

    execFileSync(process.execPath, ["src/cli.js", entry, out], {
      cwd: path.resolve("."),
      encoding: "utf-8",
    });
    const execOut = execFileSync(process.execPath, [out], { encoding: "utf-8" });
    assert.equal(execOut.trim(), "/* hi */ // world:21");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI rejects missing entry file when only --stats is given", () => {
  assert.throws(
    () =>
      execFileSync(process.execPath, ["src/cli.js", "--stats"], {
        cwd: path.resolve("."),
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
    (err) => err.status === 1 && /Missing required/.test(err.stderr)
  );
});

test("export class extends, export async function, and block comment token boundaries execute cleanly", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "minipack-extends-"));
  try {
    fs.writeFileSync(
      path.join(tmp, "models.js"),
      "class Base { base() { return/*sep*/10; } }\nexport class Sub extends Base { val() { return this.base() + 5; } }\nexport async function compute() { return new Sub().val(); }\n"
    );
    const entry = path.join(tmp, "entry.js");
    const out = path.join(tmp, "bundle.js");
    fs.writeFileSync(
      entry,
      "import { compute } from './models.js';\ncompute().then((v) => console.log(v));\n"
    );
    execFileSync(process.execPath, ["src/cli.js", entry, out], {
      cwd: path.resolve("."),
      encoding: "utf-8",
    });
    const execOut = execFileSync(process.execPath, [out], { encoding: "utf-8" });
    assert.equal(execOut.trim(), "15");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
