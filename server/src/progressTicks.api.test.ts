import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createApi } from "./api.ts";
import { fileSystemWorkspace } from "./workspace.fs.ts";

/**
 * The Courses a ticked Manual Requirement rests on, over HTTP against a real temp-dir Workspace
 * (#458). The Program is invented (ADR-0006).
 */
const TOKEN = "test-launch-token-long-enough-to-look-like-a-real-one";
const bearer = { Authorization: `Bearer ${TOKEN}` };
const ENGLISH = { requirementsFile: "cs-2027", requirementId: "english" };
const COURSES = "/api/progress/ticks/courses";

let root: string;
let api: ReturnType<typeof createApi>;

const send = (method: string, path: string, body?: unknown) =>
  api.request(path, {
    method,
    headers: body === undefined ? bearer : { "Content-Type": "application/json", ...bearer },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

type ProgressBody = { programs: { tickCourses: unknown[] }[]; version: string };
const progress = async () => (await (await send("GET", "/api/progress")).json()) as ProgressBody;
const tickCourses = async () => (await progress()).programs[0]?.tickCourses;
const version = async () => (await progress()).version;
const ticksInFile = async () => JSON.parse(await readFile(join(root, "me.state.json"), "utf8")).manualTicks;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "biu-progress-ticks-api-"));
  api = createApi({ workspace: fileSystemWorkspace(root), token: TOKEN, changes: { changeCount: () => 0 } });
  expect((await send("POST", "/api/workspace", {})).status).toBe(200);
  const imported = await send("POST", "/api/requirements/import", {
    name: "cs-2027",
    file: {
      schemaVersion: 1,
      program: { id: "cs", name: { he: "מדעי המחשב" } },
      requirements: [{ id: "english", kind: "manual", text: { he: "קורסים באנגלית" } }],
    },
  });
  expect(imported.status).toBe(200);
  // ticked by a build from before a tick could name Courses
  await writeFile(
    join(root, "me.state.json"),
    JSON.stringify({ schemaVersion: 1, programs: [{ requirementsFile: "cs-2027" }], manualTicks: [ENGLISH] }),
    "utf8",
  );
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it("names, changes and clears a tick's Courses, each one save and one undo step", async () => {
  expect(await tickCourses()).toEqual([]);

  const first = ["89-110", "89-1195"];
  const named = await send("PUT", COURSES, { ...ENGLISH, courseNumbers: first, basedOn: await version() });
  expect(named.status).toBe(200);
  expect(((await named.json()) as ProgressBody).programs[0]?.tickCourses).toEqual([
    { requirementId: "english", courseNumbers: first },
  ]);
  expect(await ticksInFile()).toEqual([{ ...ENGLISH, courseNumbers: first }]);

  await send("PUT", COURSES, { ...ENGLISH, courseNumbers: ["89-110"], basedOn: await version() });
  expect(await tickCourses()).toEqual([{ requirementId: "english", courseNumbers: ["89-110"] }]);
  await send("PUT", COURSES, { ...ENGLISH, courseNumbers: [], basedOn: await version() });
  expect(await ticksInFile()).toEqual([ENGLISH]);

  for (const before of [["89-110"], first, undefined]) {
    const undone = await send("POST", "/api/history/undo", { basedOn: await version() });
    expect(undone.status).toBe(200);
    expect(await undone.json()).toMatchObject({ label: "name-tick-courses" });
    expect(await ticksInFile()).toEqual([{ ...ENGLISH, ...(before && { courseNumbers: before }) }]);
  }
});

it("refuses Courses based on a stale revision, and a body that is not a tick's Courses", async () => {
  const stale = await version();
  await send("PUT", COURSES, { ...ENGLISH, courseNumbers: ["89-110"], basedOn: stale });

  const refused = await send("PUT", COURSES, { ...ENGLISH, courseNumbers: [], basedOn: stale });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ reason: "state-file-changed" });

  for (const courseNumbers of [undefined, "89-110", [""], [89]]) {
    const wrong = await send("PUT", COURSES, { ...ENGLISH, courseNumbers, basedOn: await version() });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ error: "not-tick-courses" });
  }
  expect(await tickCourses()).toEqual([{ requirementId: "english", courseNumbers: ["89-110"] }]);
});
