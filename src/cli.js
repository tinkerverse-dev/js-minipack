#!/usr/bin/env node
/**
 * Command-Line Interface for Minimal Module Bundler.
 * Usage: node src/cli.js <entry-file> [output-file] [--stats]
 */

import fs from "node:fs";
import path from "node:path";
import { bundleEntry } from "./bundler.js";

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    console.log("Usage: node src/cli.js <entry-file> [output-file] [--stats]");
    process.exit(args.length === 0 ? 1 : 0);
  }

  const showStats = args.includes("--stats");
  const filteredArgs = args.filter((arg) => arg !== "--stats");
  const entryPath = filteredArgs[0];
  const outputPath = filteredArgs[1] || null;
  if (!entryPath) {
    console.error("[ERROR] Missing required <entry-file> argument.");
    process.exit(1);
  }

  try {
    const result = bundleEntry(entryPath, { stats: showStats });
    const bundleCode = showStats ? result.code : result;

    if (outputPath) {
      fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
      fs.writeFileSync(path.resolve(outputPath), bundleCode, "utf-8");
      console.log(`[PASS] Bundled successfully to: ${outputPath}`);
    } else {
      process.stdout.write(bundleCode);
    }

    if (showStats) {
      console.error("\n--- Bundle Statistics ---");
      console.error(`Total Modules : ${result.stats.moduleCount}`);
      console.error(`Bundle Size   : ${result.stats.bundleSize} bytes`);
      console.error(`Entry Point   : ${result.stats.entryPath}`);
    }
  } catch (err) {
    console.error(`[ERROR] Bundling failed: ${err.message}`);
    process.exit(1);
  }
}

main();

