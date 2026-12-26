import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createApi } from "./api.ts";
import { fileSystemWorkspace } from "./workspace.fs.ts";

/**
 * What the Progress screen draws its credits bar from, over HTTP against a real temp-dir Workspace.
 * The Program is invented (ADR-0006).
 */
const TOKEN = "test-launch-token-long-enough-to-look-like-a-real-one";
const headers = { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" };

let root: string;
let api: ReturnType<typeof createApi>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "biu-progress-api-"));
  api = createApi({ workspace: fileSystemWorkspace(root), token: TOKEN, changes: { changeCount: () => 0 } });
  expect((await api.request("/api/workspace", { method: "POST", headers, body: "{}" })).status).toBe(200);
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it("serves the degree's credits from the Pool its total names, with the Pool's name (#489)", async () => {
  const name = { he: "קורסי המחלקה", en: "Department courses" };
  const file = {
    schemaVersion: 1,
    program: { id: "cs", name: { he: "תוכנית" } },
    courses: [
      { number: "89-110", credits: 5 },
      { number: "89-111", credits: 4 },
      { number: "10-001", credits: 2 },
    ],
    pools: [{ id: "department", kind: "prefix", prefix: "89-", name }],
    requirements: [{ id: "degree", kind: "total", min: 129, pool: "department" }],
  };
  await writeFile(join(root, "requirements", "cs-2027.json"), JSON.stringify(file), "utf8");
  const attempt = (courseNumber: string, status: string) => ({ courseNumber, academicYear: 2027, semester: "fall", status });
  const attempts = [attempt("89-110", "passed"), attempt("89-111", "planned"), attempt("10-001", "passed")];
  await writeFile(
    join(root, "me.state.json"),
    JSON.stringify({ schemaVersion: 1, programs: [{ requirementsFile: "cs-2027" }], attempts }),
    "utf8",
  );

  const served = await api.request("/api/progress", { headers });

  expect(served.status).toBe(200);
  expect(await served.json()).toMatchObject({
    programs: [
      {
        progress: {
          degreeCredits: 129,
          degreePool: { id: "department", name, credits: { completed: 5, projected: 9 } },
          totalCredits: { completed: 7, projected: 11 },
        },
      },
    ],
  });
});
