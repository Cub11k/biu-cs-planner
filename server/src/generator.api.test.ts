import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { CURRENT_CATALOG_SCHEMA_VERSION, type Offering } from "@biu-cs-planner/core";
import { createApi } from "./api.ts";
import { fileSystemWorkspace } from "./workspace.fs.ts";

/**
 * The Generator over HTTP (#444), against a real temp-dir Workspace: the candidates read, the
 * Variant made of one and undone, and what each route refuses.
 *
 * Fixture data is invented, the course numbers apart (ADR-0006).
 */
const TOKEN = "test-launch-token-long-enough-to-look-like-a-real-one";
const bearer = { Authorization: `Bearer ${TOKEN}` };
const TIMETABLE = "/api/timetable/2027/fall";
const CANDIDATES = `${TIMETABLE}/candidates`;
const GENERATED = `${TIMETABLE}/variants/generated`;
const LECTURE = "הרצאה";
const DEFAULT = "order=blocked-time&order=free-days&order=gaps&order=start";

const offering = (courseNumber: string): Offering => ({
  courseNumber,
  nameHebrew: courseNumber,
  credits: { known: true, total: 5 },
  semesters: ["fall"],
  groups: [
    {
      number: "01",
      lessonType: LECTURE,
      lecturers: [],
      meetings: [{ semester: "fall", day: "tuesday", start: "10:00", end: "12:00" }],
    },
  ],
  exams: { known: false, sittings: [] },
});

let root: string;
let api: ReturnType<typeof createApi>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "biu-generator-"));
  const workspace = fileSystemWorkspace(root);
  api = createApi({ workspace, token: TOKEN, changes: { changeCount: () => 0 } });
  await post("/api/workspace", {});
  await workspace.write(
    { kind: "catalog", academicYear: 2027 },
    {
      schemaVersion: CURRENT_CATALOG_SCHEMA_VERSION,
      academicYear: 2027,
      sources: [],
      offerings: [offering("89-110")],
    },
  );
  await post(`${TIMETABLE}/tray`, { courseNumber: "89-110" });
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const get = (path: string) => api.request(path, { headers: bearer });
const post = (path: string, body: unknown) =>
  api.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...bearer },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

type View = { version: string; variants: Array<{ name: string }>; variantName: string; picks: unknown[] };
const week = async (): Promise<View> => (await (await get(TIMETABLE)).json()) as View;

const CHOICE = { courseNumber: "89-110", lessonType: LECTURE, groupNumber: "01" };
const candidate = async (over: Record<string, unknown> = {}) => ({
  variant: "A",
  position: 0,
  choices: [CHOICE],
  word: "generated",
  basedOn: (await week()).version,
  ...over,
});

it("serves the ranked candidates of the Variant asked for, and stores nothing", async () => {
  const before = await week();

  const answer = await get(`${CANDIDATES}?variant=A&position=0`);

  expect(answer.status).toBe(200);
  expect(await answer.json()).toEqual({
    variantName: "A",
    variantPosition: 0,
    trayCourses: 1,
    canFill: false,
    filling: false,
    candidates: [{ choices: [CHOICE], blockedMinutes: 0, freeDays: 5, gapMinutes: 0, earliestStart: "10:00" }],
    leftOut: [],
    stopped: null,
    version: before.version,
    warnings: [],
    catalogWarnings: [],
    catalogRefused: null,
  });
  expect(await week()).toEqual(before);
});

it("ranks by the order asked for (#582)", async () => {
  // a second lecture, on two days and with no gap, where the first has one day and a gap
  const at = (day: "sunday" | "monday", start: string, end: string) => ({ semester: "fall", day, start, end }) as const;
  const base = offering("89-110");
  await fileSystemWorkspace(root).write(
    { kind: "catalog", academicYear: 2027 },
    {
      schemaVersion: CURRENT_CATALOG_SCHEMA_VERSION,
      academicYear: 2027,
      sources: [],
      offerings: [
        {
          ...base,
          groups: [
            { ...base.groups[0]!, meetings: [at("sunday", "10:00", "11:00"), at("sunday", "13:00", "14:00")] },
            { ...base.groups[0]!, number: "02", meetings: [at("sunday", "10:00", "11:00"), at("monday", "10:00", "11:00")] },
          ],
        },
      ],
    },
  );
  const first = async (query: string) => {
    const { candidates } = (await (await get(`${CANDIDATES}${query}`)).json()) as { candidates: { choices: unknown[] }[] };
    return candidates[0]!.choices;
  };

  expect(await first("")).toEqual([CHOICE]);
  expect(await first(`?${DEFAULT}`)).toEqual([CHOICE]);
  expect(await first("?order=gaps&order=blocked-time&order=free-days&order=start")).toEqual([{ ...CHOICE, groupNumber: "02" }]);
});

it("makes a Variant of one, answering with it, and one undo removes it", async () => {
  const made = await post(GENERATED, await candidate());

  expect(made.status).toBe(200);
  const view = (await made.json()) as View;
  expect(view).toMatchObject({ variantName: "A (generated 1)", picks: [{ ...CHOICE, meetings: [{ day: "tuesday" }] }] });
  expect(view.variants.map((variant) => variant.name)).toEqual(["A", "A (generated 1)"]);

  const undone = await post("/api/history/undo", { basedOn: view.version });
  expect(undone.status).toBe(200);
  expect(await undone.json()).toMatchObject({ label: "generate-variant" });
  expect((await week()).variants.map((variant) => variant.name)).toEqual(["A"]);
});

it("names it with the page's own word (#517)", async () => {
  const made = await post(GENERATED, await candidate({ word: "מוצעת" }));

  expect(await made.json()).toMatchObject({ variantName: "A (מוצעת 1)" });
});

it("refuses a stale revision, a Group the Catalog does not hold and a Variant the file does not", async () => {
  const before = await week();
  const refusals = [
    [{ basedOn: "0".repeat(64) }, 409, "state-file-changed"],
    [{ choices: [{ ...CHOICE, groupNumber: "09" }] }, 409, "group-not-in-catalog"],
    // the Offering a choice names, as a candidate of a Course with several does
    [{ choices: [{ ...CHOICE, semesters: ["fall", "spring"] }] }, 409, "group-not-in-catalog"],
    [{ variant: "Z" }, 404, "variant-not-found"],
  ] as const;

  for (const [over, status, reason] of refusals) {
    const answer = await post(GENERATED, await candidate(over));
    expect(answer.status).toBe(status);
    expect(await answer.json()).toMatchObject({ reason, warnings: [] });
  }
  expect(await week()).toEqual(before);
});

it("refuses a request that is not the shape of one", async () => {
  const bodies = [
    ["{", "body-not-json"],
    ['{"__proto__":{}}', "unsafe-keys"],
    [await candidate({ choices: [] }), "not-a-candidate"],
    [await candidate({ variant: undefined }), "not-a-candidate"],
    ...(await Promise.all([undefined, 7, "", "  ", "x".repeat(41)].map(async (word) => [await candidate({ word }), "not-a-candidate"] as const))),
    [await candidate({ choices: [{ ...CHOICE, semesters: ["autumn"] }] }), "not-a-candidate"],
    [await candidate({ choices: [{ ...CHOICE, semesters: [] }] }), "not-a-candidate"],
    // the other Semester of a year may be the only one with a choice, and is then one (#584)
    [await candidate({ choices: [], other: [] }), "not-a-candidate"],
    [await candidate({ other: [CHOICE, CHOICE] }), "not-a-candidate"],
    // two Groups for one Lesson Type of one Course is not a set of Picks
    [await candidate({ choices: [CHOICE, { ...CHOICE, groupNumber: "02" }] }), "not-a-candidate"],
  ] as const;
  for (const [body, error] of bodies) {
    const answer = await post(GENERATED, body);
    expect([answer.status, await answer.json()]).toEqual([400, { error }]);
  }

  for (const [path, error] of [
    [`${CANDIDATES}?position=x`, "bad-variant"],
    [`${CANDIDATES}?variant=`, "bad-variant"],
    // a key twice, one left out, and one there is not (#582)
    [`${CANDIDATES}?order=gaps&order=blocked-time&order=gaps&order=start`, "bad-order"],
    [`${CANDIDATES}?order=gaps&order=blocked-time&order=start`, "bad-order"],
    [`${CANDIDATES}?order=gaps&order=blocked-time&order=exams&order=start`, "bad-order"],
    [`${CANDIDATES}?${DEFAULT}&order=gaps`, "bad-order"],
    [`${CANDIDATES}?order=`, "bad-order"],
    [`${CANDIDATES}?order=gaps`, "bad-order"],
    [`${CANDIDATES}?suggest=some`, "bad-suggest"],
    ["/api/timetable/20x7/fall/candidates", "bad-year"],
    ["/api/timetable/2027/autumn/candidates", "bad-semester"],
  ]) {
    const answer = await get(path!);
    expect([answer.status, await answer.json()]).toEqual([400, { error }]);
  }
});

it("fills in a Variant with what it misses, and one undo takes that back (#583)", async () => {
  await fileSystemWorkspace(root).write(
    { kind: "catalog", academicYear: 2027 },
    {
      schemaVersion: CURRENT_CATALOG_SCHEMA_VERSION,
      academicYear: 2027,
      sources: [],
      offerings: [offering("89-110"), { ...offering("89-120"), groups: [{ ...offering("89-120").groups[0]!, meetings: [] }] }],
    },
  );
  await post(`${TIMETABLE}/tray`, { courseNumber: "89-120", basedOn: (await week()).version });
  const PICK = { ...CHOICE, meetings: [{ semester: "fall", day: "tuesday", start: "10:00", end: "12:00" }] };
  expect((await post(`${TIMETABLE}/picks`, { ...PICK, basedOn: (await week()).version })).status).toBe(200);
  const read = async (query: string) => (await (await get(`${CANDIDATES}${query}`)).json()) as { candidates: unknown[] };
  const missing = { ...CHOICE, courseNumber: "89-120" };
  expect(await read("")).toMatchObject({ canFill: true, filling: true, candidates: [{ choices: [missing] }] });
  expect(await read("?suggest=new")).toMatchObject({ filling: false, candidates: [{ choices: [CHOICE, missing] }] });

  const { word: _word, ...fill } = await candidate({ choices: [missing] });
  const FILLED = `${TIMETABLE}/variants/filled`;
  const filled = await post(FILLED, fill);

  expect(filled.status).toBe(200);
  const view = (await filled.json()) as View;
  expect(view).toMatchObject({ variantName: "A", variants: [{ name: "A" }], picks: [CHOICE, missing] });
  // nothing is missing any more
  expect((await post(FILLED, { ...fill, basedOn: view.version })).status).toBe(409);
  expect((await post(FILLED, { ...fill, choices: [] })).status).toBe(400);
  const undone = await post("/api/history/undo", { basedOn: view.version });
  expect(await undone.json()).toMatchObject({ label: "fill-variant" });
  expect((await week()).picks).toMatchObject([CHOICE]);
});

it("suggests Fall and Spring together, makes a Variant in each, and one undo names both (#584)", async () => {
  const inSpring = { ...offering("89-220"), semesters: ["spring" as const], groups: [{ ...offering("89-220").groups[0]!, meetings: [] }] };
  await fileSystemWorkspace(root).write(
    { kind: "catalog", academicYear: 2027 },
    { schemaVersion: CURRENT_CATALOG_SCHEMA_VERSION, academicYear: 2027, sources: [], offerings: [offering("89-110"), inSpring] },
  );
  const SPRING = "/api/timetable/2027/spring";
  await post(`${SPRING}/tray`, { courseNumber: "89-220", basedOn: (await week()).version });
  const there = { ...CHOICE, courseNumber: "89-220" };

  const read = await (await get(`${CANDIDATES}?suggest=year`)).json();
  expect(read).toMatchObject({
    other: { semester: "spring", variantName: "A", trayCourses: 1, offerings: [{ courseNumber: "89-220" }] },
    candidates: [{ choices: [CHOICE], other: [there], freeDays: 11 }],
  });

  const made = await post(GENERATED, await candidate({ other: [there] }));
  expect(made.status).toBe(200);
  const names = async () => ((await (await get(SPRING)).json()) as View).variants.map(({ name }) => name);
  expect(await names()).toEqual(["A", "A (generated 1)"]);

  const undone = await post("/api/history/undo", { basedOn: ((await made.json()) as View).version });
  expect(await undone.json()).toMatchObject({
    label: "generate-variant",
    semesters: [{ semester: "fall" }, { semester: "spring" }],
  });
  expect([(await week()).variants.length, await names()]).toEqual([1, ["A"]]);

  // Summer is in no such year
  const summer = await post("/api/timetable/2027/summer/variants/generated", await candidate({ other: [there] }));
  expect([summer.status, await summer.json()]).toEqual([400, { error: "not-a-candidate" }]);
});
