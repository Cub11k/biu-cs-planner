import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Ran } from "../test-run/vitest.ts";

/**
 * Per-file test counts (#371), so a merge that lands short of its predicted count is diagnosed by
 * one command: lost tests, or a branch measured from a different base.
 *
 * The counts are what a run collects, read from Vitest's JSON report. A static count of the
 * source was the first choice, but on `dev` at 22ea4aa it read 2569
 * tests where the run collected 2604 — `app/src/workspace.contract.ts` is one suite two files
 * run — and `vitest list` read 2403. Only the run agrees with the run.
 */

export type Counts = Readonly<Record<string, number>>;

/** The counts as JSON with its keys sorted, so two measurements diff line for line. */
export const stable = (counts: Counts): string =>
  JSON.stringify(Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))), null, 2);

/** Each file whose count differs, as `[in a, in b]`; a file one side lacks counts 0 there. */
export function diffCounts(a: Counts, b: Counts): Record<string, [number, number]> {
  const files = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort((x, y) => x.localeCompare(y));
  const changed: Record<string, [number, number]> = {};
  for (const file of files) {
    const before = a[file] ?? 0;
    const after = b[file] ?? 0;
    if (before !== after) changed[file] = [before, after];
  }
  return changed;
}

/**
 * The counts of a run that `what` names, as it would be said after "in". A run that collected no
 * test is an error: an empty answer would read as a commit with no tests (#594).
 */
export function countsOf({ output, run }: Ran, what: string): Counts {
  if (run === undefined) throw new Error(`\`vitest run\` in ${what} wrote no report:\n${output}`);
  if (run.total === 0) throw new Error(`\`vitest run\` in ${what} counted no test:\n${output}`);
  return run.perFile;
}

const git = promisify(execFile);

/** Where `node_modules` links to this repository's own packages. */
const OWN_SCOPE = "@biu-cs-planner";

/**
 * Runs `measure` in a detached worktree of `commit`, with this checkout's dependencies linked in and
 * the repository's own packages its own, and removes the worktree afterwards whether `measure` returned
 * or threw.
 */
export async function inTemporaryWorktree<T>(
  root: string,
  commit: string,
  measure: (dir: string) => Promise<T>,
): Promise<T> {
  const dir = join(await mkdtemp(join(tmpdir(), "test-counts-")), "tree");
  try {
    await git("git", ["worktree", "add", "--detach", "--quiet", dir, commit], { cwd: root });
    await linkDependencies(root, dir);
    for (const modules of await workspaceModules(root)) {
      await symlink(join(root, modules), join(dir, modules));
    }
    return await measure(dir);
  } finally {
    // this worktree's record only, and only if `add` got as far as making one. Detached, because Ctrl+C
    // reaches every process of the terminal's group, and this one has to finish (#599)
    await once(spawn("git", ["worktree", "remove", "--force", dir], { cwd: root, detached: true, stdio: "ignore" }), "close").catch(() => {});
    await rm(join(dir, ".."), { recursive: true, force: true });
  }
}

/**
 * `node_modules` is linked entry by entry and not as a whole: its links to the repository's own
 * packages are relative, and through one link they lead back to `root`, so the commit's tests ran
 * the checkout's `core` and its end-to-end build failed on any name `core` had not yet (#594).
 */
async function linkDependencies(root: string, dir: string): Promise<void> {
  const from = join(root, "node_modules");
  const to = join(dir, "node_modules");
  await mkdir(to);
  for (const entry of await readdir(from)) {
    if (entry === OWN_SCOPE) await cp(join(from, entry), join(to, entry), { recursive: true, verbatimSymlinks: true });
    // Vite's cache holds the paths of the checkout that wrote it
    else if (entry !== ".vite") await symlink(join(from, entry), join(to, entry));
  }
}

/** The workspaces' own `node_modules` folders this checkout has, as `server/node_modules`. */
async function workspaceModules(root: string): Promise<string[]> {
  const found: string[] = [];
  const { workspaces = [] } = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as {
    workspaces?: string[];
  };
  for (const workspace of workspaces) {
    const path = join(workspace, "node_modules");
    try {
      await stat(join(root, path));
      found.push(path);
    } catch {
      // this workspace has none: its packages are all hoisted
    }
  }
  return found;
}
