import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { countsOf, diffCounts, inTemporaryWorktree, stable } from "./counts.ts";

const run = promisify(execFile);

describe("diffCounts", () => {
  it("lists exactly the files whose counts changed, a missing file counting 0", () => {
    expect(
      diffCounts(
        { "a.test.ts": 3, "same.test.ts": 5, "gone.test.ts": 2 },
        { "a.test.ts": 4, "same.test.ts": 5, "new.test.ts": 1 },
      ),
    ).toEqual({ "a.test.ts": [3, 4], "gone.test.ts": [2, 0], "new.test.ts": [0, 1] });
  });

  it("says nothing when no count moved", () => {
    expect(diffCounts({ "a.test.ts": 1 }, { "a.test.ts": 1 })).toEqual({});
  });
});

describe("stable", () => {
  it("prints the files sorted, whatever order they were measured in", () => {
    expect(stable({ "b.test.ts": 1, "a.test.ts": 2 })).toBe('{\n  "a.test.ts": 2,\n  "b.test.ts": 1\n}');
  });
});

describe("countsOf", () => {
  const ran = { total: 1, failed: [], perFile: { "a.test.ts": 1 }, brokenFiles: [] };

  it("is the count of each file the run collected", () => {
    expect(countsOf({ output: "", run: ran }, "HEAD")).toEqual({ "a.test.ts": 1 });
  });

  it("refuses a run that collected no test, and says what ran and what it printed", () => {
    const empty = { output: "No test files found", run: { ...ran, total: 0, perFile: {} } };
    expect(() => countsOf(empty, "e23b47e")).toThrow("`vitest run` in e23b47e counted no test:\nNo test files found");
  });
});

describe("inTemporaryWorktree", () => {
  let repo: string;
  const git = async (...args: string[]) => (await run("git", args, { cwd: repo })).stdout;
  const worktrees = async () => (await git("worktree", "list", "--porcelain")).match(/^worktree /gm)?.length;

  beforeEach(async () => {
    repo = await mkdtemp(join(tmpdir(), "test-counts-test-"));
    await writeFile(join(repo, "package.json"), '{ "workspaces": [] }\n');
    await mkdir(join(repo, "node_modules"));
    await git("init", "-q");
    await git("add", ".");
    await git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
  });

  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  it("measures the commit's tree and removes the worktree afterwards", async () => {
    let seen = "";
    await inTemporaryWorktree(repo, "HEAD", async (dir) => {
      seen = dir;
      await stat(join(dir, "package.json"));
    });
    expect(await worktrees()).toBe(1);
    await expect(stat(join(seen, ".."))).rejects.toThrow(); // the temporary folder around it too
  });

  it("removes the worktree when the measurement throws", async () => {
    let seen = "";
    await expect(
      inTemporaryWorktree(repo, "HEAD", async (dir) => {
        seen = dir;
        throw new Error("the run crashed");
      }),
    ).rejects.toThrow("the run crashed");
    expect(await worktrees()).toBe(1);
    await expect(stat(join(seen, ".."))).rejects.toThrow(); // the temporary folder around it too
  });

  it("leaves nothing behind when the commit does not exist", async () => {
    await expect(inTemporaryWorktree(repo, "no-such-commit", async () => {})).rejects.toThrow();
    expect(await worktrees()).toBe(1);
  });

  it("gives the commit its own packages, and the checkout's other dependencies", async () => {
    await writeFile(join(repo, ".gitignore"), "node_modules\n");
    await mkdir(join(repo, "core"));
    await writeFile(join(repo, "core/index.js"), "committed");
    await git("add", ".");
    await git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "core");
    await writeFile(join(repo, "core/index.js"), "edited since");
    await mkdir(join(repo, "node_modules/@biu-cs-planner"), { recursive: true });
    await symlink("../../core", join(repo, "node_modules/@biu-cs-planner/core"));
    await mkdir(join(repo, "node_modules/react"));
    await writeFile(join(repo, "node_modules/react/index.js"), "react");
    await inTemporaryWorktree(repo, "HEAD", async (dir) => {
      expect(await readFile(join(dir, "node_modules/@biu-cs-planner/core/index.js"), "utf8")).toBe("committed");
      expect(await readFile(join(dir, "node_modules/react/index.js"), "utf8")).toBe("react");
    });
    expect(await readFile(join(repo, "node_modules/react/index.js"), "utf8")).toBe("react");
  });

  describe("as a command", () => {
    let temporary: string;
    const main = resolve("tools/test-counts/main.ts");
    const options = () => ({ cwd: repo, env: { ...process.env, TMPDIR: temporary, TEMP: temporary, TMP: temporary } });

    const commitTests = async (files: Record<string, string>): Promise<void> => {
      await writeFile(join(repo, ".gitignore"), "node_modules\n");
      for (const [name, text] of Object.entries(files)) await writeFile(join(repo, name), text);
      await git("add", ".");
      await git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "tests");
    };

    beforeEach(async () => {
      await rm(join(repo, "node_modules"), { recursive: true });
      await symlink(resolve("node_modules"), join(repo, "node_modules"));
      temporary = await mkdtemp(join(tmpdir(), "test-counts-tmp-"));
    });

    afterEach(async () => {
      await rm(temporary, { recursive: true, force: true });
    });

    const expectNothingLeft = async (): Promise<void> => {
      expect((await readdir(temporary)).filter((name) => /^(test-counts|vitest-run)-/.test(name))).toEqual([]);
      expect(await worktrees()).toBe(1);
    };

    it("ends with an error and leaves nothing behind when the commit has no tests", async () => {
      await expect(run("node", [main, "HEAD"], options())).rejects.toMatchObject({
        code: 1,
        stdout: "",
        stderr: expect.stringContaining("in HEAD counted no test"),
      });
      await expectNothingLeft();
    }, 60_000);

    it("prints the counts, names the file that did not load and exits 1", async () => {
      const passes = 'import { it } from "vitest";\nit("passes", () => {});\n';
      await commitTests({ "good.test.ts": passes, "broken.test.ts": `import "./gone.ts";\n${passes}` });
      await expect(run("node", [main, "HEAD"], options())).rejects.toMatchObject({
        code: 1,
        stdout: '{\n  "broken.test.ts": 0,\n  "good.test.ts": 1\n}\n',
        stderr: "did not load in HEAD, counted as 0: broken.test.ts\n",
      });
    }, 60_000);

    it("exits 0 when a file failed after its tests were collected, whose count is right", async () => {
      const crashes = 'import { afterAll, it } from "vitest";\nafterAll(() => { throw new Error("late"); });\nit("passes", () => {});\n';
      await commitTests({ "late.test.ts": crashes });
      expect(await run("node", [main, "HEAD"], options())).toEqual({ stdout: '{\n  "late.test.ts": 1\n}\n', stderr: "" });
    }, 60_000);

    /** Runs the command on HEAD, signals it once a file named like `appears` is there, and answers its exit code. */
    const interruptedOnce = async (appears: string, signal: NodeJS.Signals, group: boolean): Promise<number | null> => {
      const child = spawn("node", [main, "HEAD"], { ...options(), detached: true, stdio: "ignore" });
      const exited = new Promise<number | null>((done) => child.on("close", done));
      while (!(await readdir(temporary)).some((name) => name.startsWith(appears))) {
        await new Promise((done) => setImmediate(done));
      }
      process.kill(group ? -child.pid! : child.pid!, signal);
      return exited;
    };

    // Ctrl+C reaches the whole process group of the terminal, git and Vitest included; a kill reaches the command alone
    it.each([
      ["Ctrl+C while the worktree is made", "test-counts-", "SIGINT", true],
      ["Ctrl+C during the run", "started", "SIGINT", true],
      ["a kill while the worktree is made", "test-counts-", "SIGTERM", false],
      ["a kill during the run", "started", "SIGTERM", false],
    ] as const)("leaves nothing behind on %s", async (_, appears, signal, group) => {
      await commitTests({
        "waits.test.ts": `import { writeFileSync } from "node:fs";\nimport { it } from "vitest";\nit("waits", () => {\n  writeFileSync(${JSON.stringify(join(temporary, "started"))}, "");\n  return new Promise(() => {});\n}, 120_000);\n`,
      });
      expect(await interruptedOnce(appears, signal, group)).toBe(130);
      await expectNothingLeft();
    }, 60_000);

    it("stops a run that starts after the interrupt's own stop has passed", async () => {
      await commitTests({
        "starts.test.ts": `import { writeFileSync } from "node:fs";\nimport { it } from "vitest";\nit("starts", () => writeFileSync(${JSON.stringify(join(temporary, "started"))}, ""));\n`,
      });
      await git("config", "core.hooksPath", join(repo, ".git/hooks")); // whatever the machine's own setting
      // git runs it while it makes the worktree; the stop comes 2 s after the interrupt
      await writeFile(join(repo, ".git/hooks/post-checkout"), `#!/bin/sh\n: > '${join(temporary, "making")}'\nsleep 2.5\n`, { mode: 0o755 });
      expect(await interruptedOnce("making", "SIGTERM", false)).toBe(130);
      expect(await readdir(temporary)).not.toContain("started");
      await expectNothingLeft();
    }, 60_000);
  });
});
