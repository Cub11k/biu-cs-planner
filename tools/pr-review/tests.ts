import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import ts from "typescript";
import { importKind, mergeImports, type ImportRef } from "./surface.ts";

/** One test file, as the layering rule judges it: where it is, and what it imports. */
export type TestFile = {
  path: string;
  /**
   * Local modules this test file imports: what it is a test *of*. What each import
   * carries is recorded here for the same reason it is on a module — the layering rule
   * judges a test file too, and a test may legitimately reach for a type where it may not
   * reach for a value, and must spell that reach the erasable way where the rule says so.
   */
  targets: ImportRef[];
};

export function readTestFile(absPath: string, root: string): TestFile {
  const source = ts.createSourceFile(absPath, readFileSync(absPath, "utf8"), ts.ScriptTarget.Latest);

  const targets: ImportRef[] = [];
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const spec = node.moduleSpecifier.text;
    if (!spec.startsWith(".")) continue;
    targets.push({
      specifier: relative(root, resolve(dirname(absPath), spec)),
      ...importKind(node.importClause),
    });
  }
  return { path: relative(root, absPath), targets: mergeImports(targets) };
}
