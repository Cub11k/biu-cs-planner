import { mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createApi } from "./api.ts";
import { fileSystemWorkspace } from "./workspace.fs.ts";

/**
 * `GET /api/courses` over a real temporary folder (#292): the Course names and credits the Plan
 * screen's cards draw, from a Requirements File first and the most recent Catalog after. Kept
 * beside `./api.test.ts` rather than in it, with the same harness, so the route this ticket adds is
 * tested without editing a file another lane holds. Course numbers and names are invented
 * (ADR-0006), except the one Raw Crawl row `./api.test.ts` imports too.
 */
let root: string;
let api: ReturnType<typeof createApi>;
const TOKEN = "test-launch-token-long-enough-to-look-like-a-real-one";
const bearer = { Authorization: `Bearer ${TOKEN}` };

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "biu-courses-"));
  api = createApi({ workspace: fileSystemWorkspace(root), token: TOKEN, changes: { changeCount: () => 0 } });
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const get = (path: string) => api.request(path, { headers: bearer });
const post = (path: string, body: unknown) =>
  api.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...bearer },
    body: JSON.stringify(body),
  });

const CRAWL = {
  rows: [
    {
      code: "89110",
      name: "מבוא למדעי המחשב",
      group: "01",
      teachers: "פרופ' אלמונית בדויה",
      kind: "הרצאה",
      semester: "סמסטר א'",
      day: "ג'",
      hours: "15:00 - 18:00",
      lid: "900101",
    },
  ],
  details: {},
};

const CS = {
  schemaVersion: 1,
  program: { id: "cs", name: { he: "מדעי המחשב" } },
  courses: [
    { number: "89-110", credits: 6 },
    { number: "89-220", name: { he: "מבני נתונים", en: "Data Structures" }, credits: 5 },
  ],
  requirements: [],
};

it("knows no Course before there is a Workspace, and writes nothing", async () => {
  const answer = await get("/api/courses");

  expect(answer.status).toBe(200);
  await expect(answer.json()).resolves.toEqual({ courses: [] });
  expect(await readdir(root)).toEqual([]);
});

it("serves names and credits from a Requirements File, and a name it lacks from the Catalog", async () => {
  await post("/api/workspace", {});
  expect((await post("/api/requirements/import", { name: "cs-2027", file: CS })).status).toBe(200);
  expect((await post("/api/catalog/2027/import", CRAWL)).status).toBe(200);

  const answer = await get("/api/courses");

  expect(answer.status).toBe(200);
  await expect(answer.json()).resolves.toEqual({
    courses: [
      { courseNumber: "89-110", name: { he: "מבוא למדעי המחשב" }, credits: 6 },
      { courseNumber: "89-220", name: { he: "מבני נתונים", en: "Data Structures" }, credits: 5 },
    ],
  });
});

it("is refused without the launch token, and names no path", async () => {
  expect((await api.request("/api/courses")).status).toBe(401);

  await post("/api/workspace", {});
  await post("/api/requirements/import", { name: "cs-2027", file: CS });
  const text = await (await get("/api/courses")).text();
  expect(text).not.toContain(root);
  expect(text).not.toContain(await realpath(root));
  expect(text).not.toContain(".json");
});

it("serves what the student's Programs say of one Course, and of one no file knows (#563)", async () => {
  await post("/api/workspace", {});
  const file = {
    ...CS,
    courses: [CS.courses[0], { ...CS.courses[1], prerequisites: { kind: "passed", course: "89-110", minGrade: 70 } }],
    requirements: [{ id: "structures", kind: "course", course: "89-220" }],
  };
  await post("/api/requirements/import", { name: "cs-2027", file });
  const chosen = await api.request("/api/programs", {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...bearer },
    body: JSON.stringify({ programs: [{ requirementsFile: "cs-2027" }] }),
  });
  expect(chosen.status).toBe(200);

  const answer = await get("/api/courses/89-220");
  expect(answer.status).toBe(200);
  const program = { requirementsFile: "cs-2027", status: "read", program: CS.program };
  await expect(answer.json()).resolves.toEqual({
    programs: [
      {
        ...program,
        listed: true,
        credits: 5,
        prerequisites: { kind: "passed", course: "89-110", minGrade: 70 },
        requirements: [{ id: "structures", course: "89-220" }],
      },
    ],
    courses: [
      { courseNumber: "89-110", credits: 6 },
      { courseNumber: "89-220", name: { he: "מבני נתונים", en: "Data Structures" }, credits: 5 },
    ],
    warnings: [],
  });

  const unknown = await get("/api/courses/10-001");
  expect(unknown.status).toBe(200);
  await expect(unknown.json()).resolves.toEqual({ programs: [{ ...program, listed: false, requirements: [] }], courses: [], warnings: [] });
  expect(await (await get("/api/courses/89-220")).text()).not.toContain(root);
});

it.each(["89110", "89-", "algebra", "8-110", "89-1 10", "..%2F..%2Fetc"])("refuses %s, which is not a course number (#563)", async (given) => {
  const answer = await get(`/api/courses/${encodeURI(given)}`);
  expect(answer.status).toBe(400);
  await expect(answer.json()).resolves.toEqual({ error: "bad-course-number" });
});
