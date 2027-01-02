import { execFile } from "node:child_process";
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

  it("as a command, ends with an error and leaves nothing behind when the commit has no tests", async () => {
    await rm(join(repo, "node_modules"), { recursive: true });
    await symlink(resolve("node_modules"), join(repo, "node_modules"));
    const temporary = await mkdtemp(join(tmpdir(), "test-counts-tmp-"));
    try {
      await expect(
        run("node", [resolve("tools/test-counts/main.ts"), "HEAD"], {
          cwd: repo,
          env: { ...process.env, TMPDIR: temporary, TEMP: temporary, TMP: temporary },
        }),
      ).rejects.toMatchObject({ code: 1, stdout: "", stderr: expect.stringContaining("in HEAD counted no test") });
      expect((await readdir(temporary)).filter((name) => /^(test-counts|vitest-run)-/.test(name))).toEqual([]);
      expect(await worktrees()).toBe(1);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }, 60_000);
});
