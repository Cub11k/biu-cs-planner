import { execFile, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { runVitest } from "../test-run/vitest.ts";
import { countsOf, diffCounts, inTemporaryWorktree, stable, type Counts } from "./counts.ts";

/**
 * `npm run test:counts [-- <commit>]`: per-file test counts of the working tree, or of a commit,
 * as stable JSON. `npm run test:counts -- --diff <a> <b>`: only the files whose counts differ, as
 * `{ "<file>": [<in a>, <in b>] }` (#371). A commit is measured in a temporary worktree, removed
 * afterwards; the working tree is measured where it stands, uncommitted changes included. Exits 1, with
 * the counts printed, when a file did not load: its 0 is not a count (#599).
 */
const git = promisify(execFile);
const root = (await git("git", ["rev-parse", "--show-toplevel"])).stdout.trim();

let interrupted = false;
let child: ChildProcess | undefined;
// Stops the run and does not exit: the run's end is what removes the worktree and the folders (#599).
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    interrupted = true;
    // Ctrl+C reached Vitest too, and a second signal at once would cut short its browser's own clean-up
    setTimeout(() => child?.kill("SIGTERM"), 2_000).unref();
  });
}

async function countsIn(dir: string, what: string): Promise<Counts> {
  const ran = await runVitest(dir, [], (running) => {
    child = running;
    if (interrupted) running?.kill("SIGTERM");
  });
  if (interrupted) throw new Error("interrupted");
  // a file that failed after its tests were collected is counted right
  const broken = ran.run?.brokenFiles.filter((file) => ran.run?.perFile[file] === 0) ?? [];
  if (broken.length > 0) {
    console.error(`did not load in ${what}, counted as 0: ${broken.join(", ")}`);
    process.exitCode = 1;
  }
  return countsOf(ran, what);
}
const countsAt = (commit: string | undefined): Promise<Counts> =>
  commit === undefined ? countsIn(root, root) : inTemporaryWorktree(root, commit, (dir) => countsIn(dir, commit));

const args = process.argv.slice(2);
try {
  if (args[0] === "--diff" && args.length === 3) {
    const [, a, b] = args as [string, string, string];
    // one file to a line, still JSON
    const lines = Object.entries(diffCounts(await countsAt(a), await countsAt(b))).map(
      ([file, [before, after]]) => `  ${JSON.stringify(file)}: [${before}, ${after}]`,
    );
    console.log(lines.length === 0 ? "{}" : `{\n${lines.join(",\n")}\n}`);
  } else if (args.length <= 1 && !args[0]?.startsWith("-")) {
    console.log(stable(await countsAt(args[0])));
  } else {
    console.error("usage: npm run test:counts [-- <commit>]  |  npm run test:counts -- --diff <a> <b>");
    process.exit(2);
  }
} catch (error) {
  if (!interrupted) throw error;
  console.error("interrupted");
  process.exitCode = 130;
}
