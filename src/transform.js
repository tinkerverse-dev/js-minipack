/**
 * Code transformer and dependency extractor for the module bundler.
 * Converts ES module syntax (import/export/re-export) to CommonJS function wrapper syntax
 * without requiring external AST parser packages.
 */

export function stripComments(code) {
  let out = "";
  let i = 0;
  const n = code.length;
  let quote = null;

  while (i < n) {
    const ch = code[i];
    const next = i + 1 < n ? code[i + 1] : "";

    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < n) {
        out += code[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      let hasNewline = false;
      while (i < n && !(code[i] === "*" && i + 1 < n && code[i + 1] === "/")) {
        if (code[i] === "\n" || code[i] === "\r") {
          hasNewline = true;
        }
        i += 1;
      }
      i = i < n ? i + 2 : n;
      out += hasNewline ? "\n" : " ";
      continue;
    }

    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && code[i] !== "\n" && code[i] !== "\r") {
        i += 1;
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

export function extractDependencies(code) {
  const dependencies = new Set();
  const cleanCode = stripComments(code);

  const importPatterns = [
    /(?:^|[;\s])import\s+['"]([^'"]+)['"]/g,
    /(?:^|[;\s])import\s+\*\s+as\s+[\w$]+\s+from\s+['"]([^'"]+)['"]/g,
    /(?:^|[;\s])import\s+\{[^}]*\}\s+from\s+['"]([^'"]+)['"]/g,
    /(?:^|[;\s])import\s+[\w$]+\s+from\s+['"]([^'"]+)['"]/g,
    /(?:^|[;\s])import\s+[\w$]+\s*,\s*\{[^}]*\}\s+from\s+['"]([^'"]+)['"]/g,
    /(?:^|[;\s])import\s+[\w$]+\s*,\s*\*\s+as\s+[\w$]+\s+from\s+['"]([^'"]+)['"]/g,
  ];
  const reExportPatterns = [
    /(?:^|[;\s])export\s+\*\s+from\s+['"]([^'"]+)['"]/g,
    /(?:^|[;\s])export\s+\*\s+as\s+[\w$]+\s+from\s+['"]([^'"]+)['"]/g,
    /(?:^|[;\s])export\s+\{[^}]*\}\s+from\s+['"]([^'"]+)['"]/g,
  ];
  let match;
  for (const pattern of [...importPatterns, ...reExportPatterns]) {
    while ((match = pattern.exec(cleanCode)) !== null) {
      dependencies.add(match[1]);
    }
  }

  const requireRegex = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((match = requireRegex.exec(cleanCode)) !== null) {
    dependencies.add(match[1]);
  }

  return Array.from(dependencies);
}

export function transformCode(code) {
  let transformed = stripComments(code);
  let reExportIdx = 0;
  const trailingExports = [];

  // 1. Transform: export ... from 'specifier'
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+\*\s+as\s+([\w$]+)\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, name, spec) => `\nconst __mod_${name} = require('${spec}');\nmodule.exports.${name} = __mod_${name};\n`
  );

  transformed = transformed.replace(
    /(?:^|[;\s])export\s+\*\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, spec) => {
      const varName = `__re_exp_${reExportIdx++}`;
      return `\nconst ${varName} = require('${spec}');\nObject.assign(module.exports, ${varName});\n`;
    }
  );

  transformed = transformed.replace(
    /(?:^|[;\s])export\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, named, spec) => {
      const varName = `__re_mod_${reExportIdx++}`;
      const assignments = named
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((part) => {
          const [orig, alias] = part.split(/\s+as\s+/);
          const exportName = alias ? alias.trim() : orig.trim();
          return `module.exports.${exportName} = ${varName}.${orig.trim()};`;
        })
        .join("\n");
      return `\nconst ${varName} = require('${spec}');\n${assignments}\n`;
    }
  );

  // 2. Transform: import declarations
  transformed = transformed.replace(
    /(?:^|[;\s])import\s+([\w$]+)\s*,\s*\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, defaultName, named, spec) => {
      const namedBindings = named
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((part) => {
          const [orig, alias] = part.split(/\s+as\s+/);
          return alias ? `${orig.trim()}: ${alias.trim()}` : orig.trim();
        })
        .join(", ");
      return `\nconst __mod_${defaultName} = require('${spec}');\nconst ${defaultName} = __mod_${defaultName} && __mod_${defaultName}.default !== undefined ? __mod_${defaultName}.default : __mod_${defaultName};\nconst { ${namedBindings} } = __mod_${defaultName};\n`;
    }
  );

  transformed = transformed.replace(
    /(?:^|[;\s])import\s+\*\s+as\s+([\w$]+)\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, name, spec) => `\nconst ${name} = require('${spec}');\n`
  );

  transformed = transformed.replace(
    /(?:^|[;\s])import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, named, spec) => {
      const namedBindings = named
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((part) => {
          const [orig, alias] = part.split(/\s+as\s+/);
          return alias ? `${orig.trim()}: ${alias.trim()}` : orig.trim();
        })
        .join(", ");
      return `\nconst { ${namedBindings} } = require('${spec}');\n`;
    }
  );

  transformed = transformed.replace(
    /(?:^|[;\s])import\s+([\w$]+)\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, defaultName, spec) => {
      return `\nconst __mod_${defaultName} = require('${spec}');\nconst ${defaultName} = __mod_${defaultName} && __mod_${defaultName}.default !== undefined ? __mod_${defaultName}.default : __mod_${defaultName};\n`;
    }
  );

  transformed = transformed.replace(
    /(?:^|[;\s])import\s+['"]([^'"]+)['"]\s*;?/g,
    (m, spec) => `\nrequire('${spec}');\n`
  );

  // 3. Transform: export default <declaration or expression>
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+default\s+(async\s+)?function\s+([\w$]+)\s*\(/g,
    (m, asyncKw, name) => {
      trailingExports.push(`module.exports.default = ${name};`);
      return `\n${asyncKw ? "async " : ""}function ${name}(`;
    }
  );

  transformed = transformed.replace(
    /(?:^|[;\s])export\s+default\s+(async\s+)?function\s*\(/g,
    (m, asyncKw) => `\nmodule.exports.default = ${asyncKw ? "async " : ""}function(`
  );

  transformed = transformed.replace(
    /(?:^|[;\s])export\s+default\s+class\s+([\w$]+)\b/g,
    (m, name) => {
      trailingExports.push(`module.exports.default = ${name};`);
      return `\nclass ${name}`;
    }
  );

  transformed = transformed.replace(
    /(?:^|[;\s])export\s+default\s+([\s\S]+?)(?:;?\s*(?:\r?\n|$))/g,
    (m, expr) => {
      const trimmed = expr.trim();
      if (trimmed.startsWith("function") || trimmed.startsWith("async function") || trimmed.startsWith("class")) {
        return m;
      }
      return `\nmodule.exports.default = ${trimmed};\n`;
    }
  );

  // 4. Transform: export const/let/var x = ...
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+(const|let|var)\s+([\w$]+)\s*=/g,
    (m, decl, name) => `\n${decl} ${name} = module.exports.${name} =`
  );

  // 5. Transform: export [async] function foo(...) { ... }
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+(async\s+)?function\s+([\w$]+)\s*\(/g,
    (m, asyncKw, name) => {
      trailingExports.push(`module.exports.${name} = ${name};`);
      return `\n${asyncKw ? "async " : ""}function ${name}(`;
    }
  );

  // 6. Transform: export class Foo [extends Bar] { ... }
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+class\s+([\w$]+)\b/g,
    (m, name) => {
      trailingExports.push(`module.exports.${name} = ${name};`);
      return `\nclass ${name}`;
    }
  );

  // 7. Transform: export { a, b as c }
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+\{([^}]+)\}\s*;?/g,
    (m, named) => {
      const assignments = named
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((part) => {
          const [orig, alias] = part.split(/\s+as\s+/);
          const exportName = alias ? alias.trim() : orig.trim();
          return `module.exports.${exportName} = ${orig.trim()};`;
        })
        .join("\n");
      return `\n${assignments}\n`;
    }
  );

  if (trailingExports.length > 0) {
    transformed += "\n" + trailingExports.join("\n") + "\n";
  }

  return transformed;
}
