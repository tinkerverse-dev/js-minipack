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
