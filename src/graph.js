/**
 * Dependency Graph Generator for the module bundler.
 * Traverses file dependencies starting from an entry point and constructs
 * an asset graph with unique IDs and resolved mapping tables.
 */

import fs from "node:fs";
import path from "node:path";
import { extractDependencies, transformCode } from "./transform.js";

/**
 * Resolves a module specifier relative to a base directory.
 * Supports exact path, automatic .js extension, and directory index.js.
 */
export function resolveModulePath(baseDir, specifier) {
  let resolved = path.resolve(baseDir, specifier);

  // 1. Direct file existence
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    return path.normalize(resolved);
  }

  // 2. Try with .js
  if (fs.existsSync(resolved + ".js") && fs.statSync(resolved + ".js").isFile()) {
    return path.normalize(resolved + ".js");
  }

  // 3. Try with /index.js
  const indexJs = path.join(resolved, "index.js");
  if (fs.existsSync(indexJs) && fs.statSync(indexJs).isFile()) {
    return path.normalize(indexJs);
  }

  throw new Error(`Module not found: cannot resolve '${specifier}' from '${baseDir}'`);
}

/**
 * Creates an asset object from a file path.
 */
export function createAsset(filePath, id) {
  const content = fs.readFileSync(filePath, "utf-8");
  const dependencies = extractDependencies(content);
  const code = transformCode(content);

  return {
    id,
    filePath: path.normalize(filePath),
    dependencies,
    code,
    mapping: {},
  };
}

/**
 * Builds the complete dependency graph starting from entryFilePath.
 * Uses Breadth-First Search (BFS) and prevents circular dependency infinite loops.
 */
export function buildGraph(entryFilePath) {
  const normalizedEntry = resolveModulePath(process.cwd(), entryFilePath);
  let nextId = 0;

  const entryAsset = createAsset(normalizedEntry, nextId++);
  const queue = [entryAsset];
  const visited = new Map([[normalizedEntry, entryAsset.id]]);
  const graph = [entryAsset];

  for (let i = 0; i < queue.length; i++) {
    const asset = queue[i];
    const dirname = path.dirname(asset.filePath);

    for (const relativePath of asset.dependencies) {
      const absolutePath = resolveModulePath(dirname, relativePath);

      if (visited.has(absolutePath)) {
        // Module already processed (reuse existing ID)
        asset.mapping[relativePath] = visited.get(absolutePath);
      } else {
        const childAsset = createAsset(absolutePath, nextId++);
        visited.set(absolutePath, childAsset.id);
        asset.mapping[relativePath] = childAsset.id;
        queue.push(childAsset);
        graph.push(childAsset);
      }
    }
  }

  return graph;
}

