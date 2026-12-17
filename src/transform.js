/**
 * Code transformer and dependency extractor for the module bundler.
 * Converts ES module syntax (import/export/re-export) to CommonJS function wrapper syntax
 * without requiring external AST parser packages.
 */

export function stripComments(code) {
  // Strip block comments /* ... */ and line comments // ...
  // without stripping inside URLs or protocol strings
  return code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*/g, "$1");
}

export function extractDependencies(code) {
  const dependencies = new Set();
  const cleanCode = stripComments(code);

  // Match import declarations:
  // import ... from 'specifier'
  // import 'specifier'
  const importRegex = /(?:^|[;\s])import\s+(?:(?:(?:\*\s+as\s+[\w$]+|[\w$]+|(?:\{[^}]*\}))\s*,?\s*)*(?:from\s+)?)(?:['"])([^'"]+)(?:['"])/gm;
  let match;
  while ((match = importRegex.exec(cleanCode)) !== null) {
    dependencies.add(match[1]);
  }

  // Match re-export declarations:
  // export ... from 'specifier'
  const reExportRegex = /(?:^|[;\s])export\s+(?:(?:(?:\*\s+as\s+[\w$]+|\*|(?:\{[^}]*\}))\s*,?\s*)*(?:from\s+))(?:['"])([^'"]+)(?:['"])/gm;
  while ((match = reExportRegex.exec(cleanCode)) !== null) {
    dependencies.add(match[1]);
  }

  // Match dynamic or CJS require calls: require('specifier')
  const requireRegex = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((match = requireRegex.exec(cleanCode)) !== null) {
    dependencies.add(match[1]);
  }

  return Array.from(dependencies);
}

export function transformCode(code) {
  let transformed = stripComments(code);

  // 1. Transform: export { ... } from 'specifier'
  // Case A: export * as name from 'specifier'
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+\*\s+as\s+([\w$]+)\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, name, spec) => `\nconst __mod_${name} = require('${spec}');\nmodule.exports.${name} = __mod_${name};\n`
  );

  // Case B: export * from 'specifier'
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+\*\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, spec) => `\nconst __re_exp = require('${spec}');\nObject.assign(module.exports, __re_exp);\n`
  );

  // Case C: export { a, b as c } from 'specifier'
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, named, spec) => {
      const varName = `__re_mod_${Math.random().toString(36).substring(7)}`;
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
  // Case A: import defaultName, { a, b } from 'specifier'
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

  // Case B: import * as name from 'specifier'
  transformed = transformed.replace(
    /(?:^|[;\s])import\s+\*\s+as\s+([\w$]+)\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, name, spec) => `\nconst ${name} = require('${spec}');\n`
  );

  // Case C: import { a, b as c } from 'specifier'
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

  // Case D: import defaultName from 'specifier'
  transformed = transformed.replace(
    /(?:^|[;\s])import\s+([\w$]+)\s+from\s+['"]([^'"]+)['"]\s*;?/g,
    (m, defaultName, spec) => {
      return `\nconst __mod_${defaultName} = require('${spec}');\nconst ${defaultName} = __mod_${defaultName} && __mod_${defaultName}.default !== undefined ? __mod_${defaultName}.default : __mod_${defaultName};\n`;
    }
  );

  // Case E: import 'specifier' (side-effect import)
  transformed = transformed.replace(
    /(?:^|[;\s])import\s+['"]([^'"]+)['"]\s*;?/g,
    (m, spec) => `\nrequire('${spec}');\n`
  );

  // 3. Transform: export default <expression>
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+default\s+function\s+([\w$]+)\s*\(/g,
    (m, name) => `\nfunction ${name}(`
  );

  transformed = transformed.replace(
    /(?:^|[;\s])export\s+default\s+function\s*\(/g,
    (m) => `\nmodule.exports.default = function(`
  );

  transformed = transformed.replace(
    /(?:^|[;\s])export\s+default\s+class\s+([\w$]+)/g,
    (m, name) => `\nclass ${name}`
  );

  transformed = transformed.replace(
    /(?:^|[;\s])export\s+default\s+([\s\S]+?)(?:;?\s*(?:\r?\n|$))/g,
    (m, expr) => {
      const trimmed = expr.trim();
      if (trimmed.startsWith("function") || trimmed.startsWith("class")) {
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

  // 5. Transform: export function foo(...) { ... }
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+function\s+([\w$]+)\s*\(/g,
    (m, name) => `\nfunction ${name}(`
  );

  // 6. Transform: export class Foo { ... }
  transformed = transformed.replace(
    /(?:^|[;\s])export\s+class\s+([\w$]+)\s*\{/g,
    (m, name) => `\nclass ${name} {`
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

  return transformed;
}
