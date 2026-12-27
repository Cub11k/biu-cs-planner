import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { readCalls, type CallEdge, type CallTargets } from "./calls.ts";
import {
  readModule,
  resolveReExports,
  type ExportedNames,
  type ExportOrigin,
  type Module,
} from "./surface.ts";
import { readTestFile, type TestFile } from "./tests.ts";

/** What the source says, read out of it: what the PR review (`tools/pr-review`) judges. */
export type Report = {
  modules: Module[];
  tests: TestFile[];
  edges: CallEdge[];
};

/**
 * The four workspaces: the product code, and the whole of what the module graph and the call
 * graph describe. Exported because the review states what it walked.
 */
export const SOURCE_DIRS = ["core/src", "app/src", "server/src", "web/src"];

/**
 * Directories whose **test files** are read and whose modules are in neither graph.
 *
 * A module graph of the tools tells a reviewer of the app nothing, which is the scoping
 * `SOURCE_DIRS` exists for; their test files are here because the layering rule judges what a
 * `tools/` test imports (#255). `e2e/` drives the built app from outside, and holds no module of
 * it (#465).
 */
const TEST_ONLY_DIRS = ["tools", "e2e"];

const SKIP = new Set(["node_modules", "dist", "__fixtures__", "coverage"]);

function walk(dir: string): string[] {
  const out: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (SKIP.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

/**
 * The module a bare import of one of this repo's own packages reaches: `@biu-cs-planner/core`
 * to `core/src/index.ts`, read from `core/package.json`'s `exports` — the `"."` subpath, or the
 * whole field where it is written as the bare string that means the same thing.
 *
 * Read rather than assumed. Every workspace here happens to answer `./src/index.ts` today,
 * and hard-coding that would be a second statement of a fact the manifest already makes —
 * the kind that stops being true without anything failing. **`web` has no `exports` at all**,
 * because nothing imports `web`, and the honest consequence is that a call into
 * `@biu-cs-planner/web` cannot be placed in a module and is drawn unresolved.
 *
 * `JSON.parse` and nothing else: a manifest is data to interpret, never to execute, and each
 * field is checked for the shape it is used as. A workspace whose `exports` is missing, a
 * conditional object, or anything but a string simply has no entry, and a call across that
 * boundary is unresolved rather than guessed at.
 *
 * `tools/pr-report` resolving a package specifier to a module is deliberately narrower than
 * it sounds, and narrower than what #83 turned down for the *module* graph: there an arrow
 * could stop at the workspace's box, which is what the source says and all it says. A call
 * edge has no box to end at — a node is `module#function` — and stopping at the boundary
 * would cut every path through the code in two at each workspace edge, which is the one thing
 * a call graph is for. So this graph resolves the entry, exactly, from the manifest, and the
 * module graph still does not.
 */
function packageEntries(root: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const dir of SOURCE_DIRS) {
    const workspace = dir.split("/")[0];
    if (!workspace) continue;
    let manifest: unknown;
    try {
      manifest = JSON.parse(readFileSync(join(root, workspace, "package.json"), "utf8"));
    } catch {
      continue;
    }
    if (typeof manifest !== "object" || manifest === null) continue;
    const { name, exports } = manifest as { name?: unknown; exports?: unknown };
    if (typeof name !== "string") continue;
    const main =
      typeof exports === "string"
        ? exports
        : typeof exports === "object" && exports !== null
          ? (exports as Record<string, unknown>)["."]
          : undefined;
    if (typeof main !== "string") continue;
    entries.set(name, join(workspace, main));
  }
  return entries;
}

/**
 * What every module exports, and for a re-exported name where it comes from — the module or
 * package, and the name it is known by there.
 *
 * Keyed by module path, then by name. **The nesting is the fix**: the previous version of
 * this was one flat `Map<name, module>` for the whole repository, so a name exported twice
 * had one entry and the module read last owned it. Here two modules exporting `groupKey`
 * hold one entry each, and no reading order can make one of them answer for the other.
 *
 * **Everything that is not a type is kept, and the question is deliberately that one.** A
 * `type` or an `interface` cannot be called, and neither can a name a re-export clause spells
 * with the `type` keyword (#92) — and a value import can never reach one of those either, since
 * `verbatimModuleSyntax` makes a keywordless type re-export an error. So excluding the types is
 * exact. What is kept is *not* exactly the set of callees: a class is kept and calling one
 * throws. That is on purpose, because this map is what `declaringModule` walks a re-export
 * chain against as well as what a call resolves to, and a name missing from it is a chain that
 * stops rather than a call that is refused.
 *
 * **Written as "not a type" rather than as a list of the value kinds**, which matters since
 * `resolveReExports` started answering `kind` properly: a re-exported class reads `class` where
 * it used to read `const`, so a list of the value kinds that forgot `class` would have dropped
 * `WorkspaceRefusedError` and `StateFileUnwritableError` out of the barrels that re-export
 * them, and any chain through those names would end there. Only those names: the map is per
 * module and keyed by name, so one missing entry cannot affect another, and no reading order is
 * involved. Nothing in this repository is reached that way today — `readCalls` reads `Foo()` and
 * a class arrives with `new` — which is why no test fails if this line regresses, and why it is
 * written as the question it is rather than as the list it could have been.
 */
function exportedNames(modules: readonly Module[]): Map<string, ExportedNames> {
  const byModule = new Map<string, ExportedNames>();
  for (const m of modules) {
    const names = new Map<string, ExportOrigin | null>();
    for (const e of m.exports) {
      if (e.kind !== "type") names.set(e.name, e.from ?? null);
    }
    byModule.set(m.path, names);
  }
  return byModule;
}

/** Everything the review is derived from. It reads source and runs nothing. */
export function collect(root: string): Report {
  // `*.contract.ts` is a suite other test files run (`app/src/workspace.contract.ts`, #384), and
  // it is no production module.
  const isTest = (f: string): boolean => /\.(test|contract)\.tsx?$/.test(f);

  const files = SOURCE_DIRS.flatMap((d) => walk(join(root, d)));
  const sourceFiles = files.filter((f) => !isTest(f));

  // Test files from both lists, in one sorted list. `forbiddenEdges` judges what it is handed
  // here: a `tools/` test is held to `TOOLS` in `tools/pr-review/layering.ts`, which forbids it
  // the four workspaces' source (#255).
  //
  // Through a `Set`, because the two lists are independent constants and nothing stops an entry
  // of one lying inside the other. `tools` and `core/src` do not overlap today; if they ever did,
  // a file read twice would be two entries with the same path, and each of its findings named
  // twice.
  const testFiles = [
    ...new Set([
      ...files.filter(isTest),
      ...TEST_ONLY_DIRS.flatMap((d) => walk(join(root, d))).filter(isTest),
    ]),
  ];

  const entries = packageEntries(root);

  // Two passes, because the first cannot answer the second's question. `readModule` sees one
  // file, so a re-exported name comes out of it with a placeholder signature and `const` for a
  // kind; `resolveReExports` has every module and the package entries, follows each `from` to
  // the module that declares the name, and fills both in (#124). The call graph and the
  // review's own checks read the resolved modules, so there is one answer rather than one per
  // reader.
  const modules = resolveReExports(
    sourceFiles.map((f) => readModule(f, root)).sort((a, b) => a.path.localeCompare(b.path)),
    entries,
  );
  const tests = testFiles
    .map((f) => readTestFile(f, root))
    .sort((a, b) => a.path.localeCompare(b.path));

  // What a call is resolved against, keyed by module and by package rather than by name.
  const targets: CallTargets = {
    modules: exportedNames(modules),
    entries,
    workspaces: new Set(modules.map((m) => m.workspace)),
  };

  const edges: CallEdge[] = sourceFiles.flatMap((f) => readCalls(f, root, targets));

  return { modules, tests, edges };
}
