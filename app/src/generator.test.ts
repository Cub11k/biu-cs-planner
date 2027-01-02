import {
  CURRENT_CATALOG_SCHEMA_VERSION,
  parseStateFile,
  type Catalog,
  type Group,
  type Meeting,
  type Offering,
  type Semester,
  type State,
} from "@biu-cs-planner/core";
import { describe, expect, it } from "vitest";
import { restoring, editStateFile, type EditHistory, type StateEdit } from "./edit.ts";
import { fillVariantWith, generateVariantOf, readCandidates, type Suggest } from "./generator.ts";
import { DEFAULT_STATE_FILE, type TimetableRef } from "./picks.ts";
import { memoryWorkspace, type MemoryWorkspace } from "./workspace.memory.ts";
import { WorkspaceRefusedError } from "./workspace.ts";

/**
 * The Generator through the Workspace port (#444): the candidates of the Tray a student sees, and a
 * Variant made of one in one save and one undo step. The search and the ranking are `core`'s and are
 * tested there.
 *
 * Fixture data is invented, the course numbers apart (ADR-0006).
 */
const FALL_2027 = { academicYear: 2027, semester: "fall" } as const;
const REF = { kind: "state", name: DEFAULT_STATE_FILE } as const;

const meeting = (day: Meeting["day"], start: string, end: string, semester: Semester = "fall"): Meeting => ({
  semester,
  day,
  start,
  end,
});
const group = (lessonType: string, number: string, ...meetings: Meeting[]): Group => ({
  number,
  lessonType,
  lecturers: [],
  meetings,
});
const offering = (courseNumber: string, semesters: Semester[], ...groups: Group[]): Offering => ({
  courseNumber,
  nameHebrew: courseNumber,
  credits: { known: true, total: 5 },
  semesters,
  groups,
  exams: { known: false, sittings: [] },
});

const YEAR_LONG = [meeting("monday", "10:00", "12:00"), meeting("tuesday", "10:00", "12:00", "spring")];
const CATALOG: Catalog = {
  schemaVersion: CURRENT_CATALOG_SCHEMA_VERSION,
  academicYear: 2027,
  sources: [],
  offerings: [
    offering(
      "89-110",
      ["fall"],
      group("lecture", "01", meeting("sunday", "10:00", "12:00")),
      group("lecture", "02", meeting("sunday", "14:00", "16:00")),
    ),
    offering("89-120", ["fall", "spring"], group("lecture", "01", ...YEAR_LONG)),
    offering("89-230", ["spring"], group("lecture", "01")),
    // one Course with two Offerings in Fall (#335), of which only the second has a tirgul 07
    offering("89-300", ["fall"], group("lecture", "01")),
    offering("89-300", ["fall", "spring"], group("lecture", "01"), group("tirgul", "07")),
  ],
};

const variant = (over: Record<string, unknown> = {}) => ({ name: "A", primary: true, picks: [], tray: [], ...over });

function ready(variants: unknown[], extra: Record<string, unknown> = {}): MemoryWorkspace {
  const workspace = memoryWorkspace({ created: true });
  workspace.seed({ kind: "catalog", academicYear: 2027 }, CATALOG);
  workspace.seed(REF, { schemaVersion: 1, timetables: [{ ...FALL_2027, variants, ...extra }] });
  return workspace;
}

const stored = async (workspace: MemoryWorkspace): Promise<State> =>
  parseStateFile((await workspace.readStateFile(REF))?.data).state!;

const now = async (workspace: MemoryWorkspace) => ({ basedOn: (await workspace.readStateFile(REF))?.version });

async function served(workspace: MemoryWorkspace, at: TimetableRef = FALL_2027, suggest?: Suggest) {
  const result = await readCandidates(workspace, at, { suggest });
  if (result.kind !== "served") throw new Error(result.reason);
  return result;
}

const lecture = (courseNumber: string, groupNumber = "01") => ({ courseNumber, lessonType: "lecture", groupNumber });

/** The Year-long Offering of 89-300, whole. */
const YEAR_LONG_300 = [
  { ...lecture("89-300"), semesters: ["fall", "spring"] as Semester[] },
  { courseNumber: "89-300", lessonType: "tirgul", groupNumber: "07", semesters: ["fall", "spring"] as Semester[] },
];

it("ranks the combinations of the Variant's Tray against the Semester's Blocked Times", async () => {
  const workspace = ready([variant({ tray: ["89-110", "89-120", "89-230"] })], {
    blockedTimes: [{ ...meeting("sunday", "15:00", "17:00"), label: "work" }],
  });

  expect(await served(workspace)).toMatchObject({
    variantName: "A",
    variantPosition: 0,
    trayCourses: 3,
    candidates: [
      {
        choices: [lecture("89-110"), lecture("89-120")],
        blockedMinutes: 0,
        freeDays: 4,
        gapMinutes: 0,
        earliestStart: "10:00",
      },
      { choices: [lecture("89-110", "02"), lecture("89-120")], blockedMinutes: 60 },
    ],
    // given in Spring only, so this Semester has no Offering of it
    leftOut: [{ courseNumber: "89-230", why: "no-offering" }],
    stopped: null,
    catalogWarnings: [],
    catalogRefused: null,
  });
});

it("ranks by the order asked for (#582)", async () => {
  const workspace = ready([variant({ tray: ["89-110"] })], {
    blockedTimes: [{ ...meeting("sunday", "15:00", "17:00"), label: "work" }],
  });

  const result = await readCandidates(workspace, FALL_2027, { order: ["start", "blocked-time", "free-days", "gaps"] });

  // the later Group, which the Blocked Time puts second otherwise
  expect(result).toMatchObject({ candidates: [{ choices: [lecture("89-110", "02")] }, { choices: [lecture("89-110")] }] });
});

it("is about the Variant named, and takes the Tray's planned Courses with the added ones", async () => {
  const workspace = ready([variant({ tray: ["89-110"] }), variant({ name: "B", primary: false, tray: ["89-120"] })]);
  const file = await stored(workspace);
  workspace.seed(REF, {
    ...file,
    attempts: [{ id: "a1", courseNumber: "89-300", ...FALL_2027, status: "planned" }],
  });

  const read = await served(workspace, { ...FALL_2027, variant: "B" });

  expect(read.variantName).toBe("B");
  expect(read.candidates.map((candidate) => candidate.choices)).toEqual([
    [lecture("89-120"), { ...lecture("89-300"), semesters: ["fall"] }],
    [lecture("89-120"), ...YEAR_LONG_300],
  ]);
});

it("searches every Offering of a Course, the one the Variant's Picks belong to first", async () => {
  const workspace = ready([
    variant({ picks: [{ courseNumber: "89-300", lessonType: "tirgul", groupNumber: "07", meetings: [] }] }),
  ]);

  expect((await served(workspace, FALL_2027, "new")).candidates.map((c) => c.choices)).toEqual([
    YEAR_LONG_300,
    [{ ...lecture("89-300"), semesters: ["fall"] }],
  ]);
});

/** Two Offerings of 89-400 in Fall, their lectures numbered alike, and 89-110 on the first one's hour. */
function twoAlike(): MemoryWorkspace {
  const workspace = ready([variant({ tray: ["89-110", "89-400"] })]);
  workspace.seed(
    { kind: "catalog", academicYear: 2027 },
    {
      ...CATALOG,
      offerings: [
        offering("89-110", ["fall"], group("lecture", "01", meeting("sunday", "10:00", "12:00"))),
        offering("89-400", ["fall", "spring"], group("lecture", "01", meeting("sunday", "10:00", "12:00"))),
        offering(
          "89-400",
          ["fall"],
          group("lecture", "01", meeting("monday", "10:00", "12:00")),
          group("tirgul", "01", meeting("tuesday", "10:00", "12:00")),
        ),
      ],
    },
  );
  return workspace;
}

it("makes the Variant of the Offering the candidate is of, though another numbers its Groups alike", async () => {
  const workspace = twoAlike();
  const [candidate, ...others] = (await served(workspace)).candidates;
  expect(others).toEqual([]);

  const made = await generateVariantOf(workspace, FALL_2027, candidate!, "generated", await now(workspace));

  expect(made).toMatchObject({
    kind: "served",
    view: {
      clashes: [],
      tray: [
        { courseNumber: "89-110" },
        {
          courseNumber: "89-400",
          chips: [
            { lessonType: "lecture", groupNumber: "01" },
            { lessonType: "tirgul", groupNumber: "01" },
          ],
          complete: true,
        },
      ],
    },
  });
  // each Pick says which Offering it is of (#591)
  expect((await stored(workspace)).timetables[0]?.variants[1]?.picks).toEqual([
    { ...lecture("89-110"), semesters: ["fall"], meetings: [meeting("sunday", "10:00", "12:00")] },
    { ...lecture("89-400"), semesters: ["fall"], meetings: [meeting("monday", "10:00", "12:00")] },
    { courseNumber: "89-400", lessonType: "tirgul", groupNumber: "01", semesters: ["fall"], meetings: [meeting("tuesday", "10:00", "12:00")] },
  ]);
});

it("says that a limit stopped the search of a Tray too large to finish", async () => {
  const many = Array.from({ length: 12 }, (_, index) => group("lecture", String(index)));
  const courses = ["1", "2", "3", "4", "5", "6"];
  const workspace = ready([variant({ tray: courses })]);
  workspace.seed(
    { kind: "catalog", academicYear: 2027 },
    { ...CATALOG, offerings: courses.map((course) => offering(course, ["fall"], ...many)) },
  );

  const read = await served(workspace);

  expect(read.stopped).not.toBeNull();
  expect(read.candidates).toHaveLength(5);
});

it("answers with the Catalog's own account when there is no Catalog to choose from", async () => {
  const workspace = memoryWorkspace({ created: true });

  expect(await served(workspace)).toMatchObject({
    trayCourses: 0,
    candidates: [],
    catalogWarnings: [{ kind: "no-catalog-for-year", academicYear: 2027 }],
    catalogRefused: null,
  });

  workspace.read = () => Promise.reject(
    new WorkspaceRefusedError(
      { reason: "not-a-folder", subject: { kind: "folder", folder: "catalogs" } },
      "not this one",
    ),
  );
  expect(await served(workspace)).toMatchObject({ catalogWarnings: [], catalogRefused: { kind: "refused" } });
});

it("refuses only for the State File", async () => {
  const workspace = memoryWorkspace({ created: true });
  workspace.seed(REF, "not a State File");

  expect(await readCandidates(workspace, FALL_2027)).toMatchObject({ kind: "refused", reason: "state-file-unreadable" });
});

it("makes a Variant of a candidate, snapshots from the Catalog, in one undo step that removes it", async () => {
  const workspace = ready([variant({ tray: ["89-110", "89-120"], registered: true })]);
  const before = await stored(workspace);
  const edits: StateEdit[] = [];
  const history: EditHistory = { push: (edit) => edits.push(edit), wrote: () => {} };

  const result = await generateVariantOf(
    workspace,
    { ...FALL_2027, variant: "A" },
    { choices: [lecture("89-110", "02"), lecture("89-120")] },
    "generated",
    { ...(await now(workspace)), history },
  );

  expect(result).toMatchObject({
    kind: "served",
    view: {
      variantName: "A (generated 1)",
      variantPosition: 1,
      variants: [
        { name: "A", primary: true, registered: true },
        { name: "A (generated 1)", primary: false },
      ],
      variantWarnings: [],
      clashes: [],
    },
  });
  expect((await stored(workspace)).timetables[0]?.variants[1]).toEqual({
    name: "A (generated 1)",
    primary: false,
    tray: ["89-110", "89-120"],
    picks: [
      { ...lecture("89-110", "02"), semesters: ["fall"], meetings: [meeting("sunday", "14:00", "16:00")] },
      // a Year-long Group's snapshot is the whole year's, as a Pick on the week takes it
      { ...lecture("89-120"), semesters: ["fall", "spring"], meetings: YEAR_LONG },
    ],
  });

  expect(edits.map((edit) => edit.label)).toEqual(["generate-variant"]);
  await editStateFile(workspace, DEFAULT_STATE_FILE, restoring("undo", edits[0]!.previous), await now(workspace));
  expect(await stored(workspace)).toEqual(before);
});

it.each([
  ["a Group the Offering does not list", [lecture("89-110"), lecture("89-120", "09")]],
  ["a Course the Semester does not offer", [lecture("89-230")]],
  // the Fall-only Offering has a lecture 01 and no tirgul, and the Year-long one has both
  ["Groups of two Offerings of one Course", [{ ...lecture("89-300"), semesters: ["fall"] as Semester[] }, YEAR_LONG_300[1]!]],
  ["a Group gone from the Offering it was of", YEAR_LONG_300.map((choice) => ({ ...choice, semesters: ["fall"] as Semester[] }))],
  ["an Offering that is gone", [{ ...lecture("89-300"), semesters: ["fall", "summer"] as Semester[] }]],
])("records nothing for %s", async (_what, choices) => {
  const workspace = ready([variant({ tray: ["89-110"] })]);
  const before = await workspace.readStateFile(REF);

  const result = await generateVariantOf(workspace, { ...FALL_2027, variant: "A" }, { choices }, "generated", await now(workspace));

  expect(result).toMatchObject({ kind: "group-not-in-catalog", version: before?.version });
  expect(await workspace.readStateFile(REF)).toEqual(before);
});

it("makes none for a Variant the file does not hold", async () => {
  const workspace = ready([variant()]);
  const before = await workspace.readStateFile(REF);

  expect(
    await generateVariantOf(workspace, { ...FALL_2027, variant: "Z" }, { choices: [lecture("89-110")] }, "generated", await now(workspace)),
  ).toMatchObject({ kind: "variant-not-found" });
  expect(await workspace.readStateFile(REF)).toEqual(before);
});

it("refuses a stale revision as every edit does", async () => {
  const workspace = ready([variant()]);
  const before = await workspace.readStateFile(REF);

  expect(
    await generateVariantOf(workspace, { ...FALL_2027, variant: "A" }, { choices: [lecture("89-110")] }, "generated", { basedOn: undefined }),
  ).toMatchObject({ kind: "refused", reason: "state-file-changed" });
  expect(await workspace.readStateFile(REF)).toEqual(before);
});

describe("filling in a Variant (#583)", () => {
  const picked = (courseNumber: string, groupNumber: string, ...meetings: Meeting[]) => ({
    ...lecture(courseNumber, groupNumber),
    meetings,
  });
  const SUNDAY = meeting("sunday", "10:00", "12:00");
  const A = { ...FALL_2027, variant: "A" };

  it("is what is suggested while the Variant has a Pick and misses one, unless a new week is asked for", async () => {
    const workspace = ready([
      variant({ tray: ["89-110", "89-120"], picks: [picked("89-110", "01", SUNDAY)] }),
      variant({ name: "B", primary: false, tray: ["89-120"] }),
      variant({ name: "C", primary: false, picks: [picked("89-110", "01", SUNDAY)] }),
    ]);

    expect(await served(workspace)).toMatchObject({
      canFill: true,
      filling: true,
      trayCourses: 2,
      // what it adds, and the whole week it makes
      candidates: [{ choices: [lecture("89-120")], freeDays: 4 }],
    });
    const whole = await readCandidates(workspace, FALL_2027, { suggest: "new" });
    expect(whole).toMatchObject({ canFill: true, filling: false, candidates: [{}, {}] });
    // with no Pick, and with nothing missing, there is only the whole new week
    for (const name of ["B", "C"]) {
      const read = await readCandidates(workspace, { ...FALL_2027, variant: name }, { suggest: "fill" });
      expect(read).toMatchObject({ canFill: false, filling: false });
    }
  });

  it("records what is missing and replaces a Pick no longer offered, in one undo step that takes back only that", async () => {
    const other = { ...picked("89-300", "01"), lessonType: "lecture" };
    const workspace = ready([
      variant({ tray: ["89-120"], picks: [picked("89-110", "09", SUNDAY), other], registered: true }),
      variant({ name: "B", primary: false }),
    ]);
    const before = await stored(workspace);
    const edits: StateEdit[] = [];
    const history: EditHistory = { push: (edit) => edits.push(edit), wrote: () => {} };

    const result = await fillVariantWith(workspace, A, [lecture("89-110", "02"), lecture("89-120")], {
      ...(await now(workspace)),
      history,
    });

    expect(result).toMatchObject({ kind: "served", view: { variantName: "A", pickChanges: [] } });
    const { timetables } = await stored(workspace);
    expect(timetables[0]?.variants).toEqual([
      {
        ...before.timetables[0]!.variants[0],
        picks: [
          { ...picked("89-110", "02", meeting("sunday", "14:00", "16:00")), semesters: ["fall"] },
          other,
          { ...picked("89-120", "01", ...YEAR_LONG), semesters: ["fall", "spring"] },
        ],
      },
      before.timetables[0]!.variants[1],
    ]);
    expect(edits.map((edit) => edit.label)).toEqual(["fill-variant"]);
    await editStateFile(workspace, DEFAULT_STATE_FILE, restoring("undo", edits[0]!.previous), await now(workspace));
    expect(await stored(workspace)).toEqual(before);
  });

  it.each([
    ["a Group the Catalog does not hold", A, [lecture("89-120", "09")], "group-not-in-catalog"],
    ["a Lesson Type that has a Pick", A, [lecture("89-110", "02")], "group-not-in-catalog"],
    ["a Course the Tray does not hold", A, [lecture("89-300")], "group-not-in-catalog"],
    ["a Variant the file does not hold", { ...A, variant: "Z" }, [lecture("89-120")], "variant-not-found"],
  ])("records nothing for %s", async (_what, at, choices, kind) => {
    const workspace = ready([variant({ tray: ["89-120"], picks: [picked("89-110", "01", SUNDAY)] })]);
    const before = await workspace.readStateFile(REF);

    expect(await fillVariantWith(workspace, at, choices, await now(workspace))).toMatchObject({ kind });
    expect(await fillVariantWith(workspace, at, choices, { basedOn: undefined })).toMatchObject({
      kind: "refused",
      reason: "state-file-changed",
    });
    expect(await workspace.readStateFile(REF)).toEqual(before);
  });
});

describe("Fall and Spring together (#584)", () => {
  const SPRING_2027 = { academicYear: 2027, semester: "spring" } as const;
  const A = { ...FALL_2027, variant: "A" };
  const YEAR = { suggest: "year" } as const;

  /** 89-120 is Year-long, 89-110 of Fall and 89-240 of Spring, where one Group is on the hour of 89-120's. */
  function twoSemesters(spring: unknown[], fall: unknown[] = [variant({ tray: ["89-110", "89-120"] })]): MemoryWorkspace {
    const workspace = ready([]);
    workspace.seed(
      { kind: "catalog", academicYear: 2027 },
      {
        ...CATALOG,
        offerings: [
          ...CATALOG.offerings,
          offering(
            "89-240",
            ["spring"],
            group("lecture", "01", meeting("tuesday", "11:00", "13:00", "spring")),
            group("lecture", "02", meeting("thursday", "10:00", "12:00", "spring")),
          ),
        ],
      },
    );
    workspace.seed(REF, {
      schemaVersion: 1,
      timetables: [
        { ...FALL_2027, variants: fall },
        { ...SPRING_2027, variants: spring, blockedTimes: [{ ...meeting("thursday", "11:00", "12:00", "spring"), label: "work" }] },
      ],
    });
    return workspace;
  }
  const SPRING = [variant({ name: "Z", primary: false }), variant({ name: "S", tray: ["89-240"] })];

  it("searches the other Semester's primary Variant too, with one Group of a Year-long Course in both weeks", async () => {
    const workspace = twoSemesters(SPRING);

    const read = await readCandidates(workspace, A, YEAR);

    expect(read).toMatchObject({
      variantName: "A",
      trayCourses: 2,
      filling: false,
      leftOut: [],
      other: {
        semester: "spring",
        variantName: "S",
        trayCourses: 1,
        leftOut: [],
        offerings: [{ courseNumber: "89-120" }, { courseNumber: "89-240" }],
      },
      candidates: [
        {
          choices: [lecture("89-120"), lecture("89-110")],
          // in Spring's week though only Fall's Tray has it, so 89-240 is not on its hour
          other: [lecture("89-120"), lecture("89-240", "02")],
          blockedMinutes: 60,
          freeDays: 8,
        },
        { choices: [lecture("89-120"), lecture("89-110", "02")], other: [lecture("89-120"), lecture("89-240", "02")] },
      ],
    });
    // the same asked from Spring, whose Blocked Times and Variant come with it
    expect(await readCandidates(workspace, SPRING_2027, YEAR)).toMatchObject({
      variantName: "S",
      other: { semester: "fall", variantName: "A" },
      candidates: [{ choices: [lecture("89-120"), lecture("89-240", "02")], blockedMinutes: 60 }, {}],
    });
  });

  it("suggests for the one Semester alone when the other has nothing to choose, and says what that one has", async () => {
    const empty = await readCandidates(twoSemesters([]), A, YEAR);
    expect(empty).toMatchObject({ other: { variantName: "A", trayCourses: 0, leftOut: [] }, candidates: [{ freeDays: 4 }, {}] });
    expect(empty).not.toHaveProperty("candidates.0.other");

    const unknown = await readCandidates(twoSemesters([variant({ tray: ["89-999"] })]), A, YEAR);
    expect(unknown).toMatchObject({
      other: { trayCourses: 1, leftOut: [{ courseNumber: "89-999", why: "no-offering" }] },
      candidates: [{ choices: [{}, {}] }, {}],
    });

    // Fall is the one shown, and the one with nothing
    const springAlone = await readCandidates(twoSemesters(SPRING, [variant()]), A, YEAR);
    expect(springAlone).toMatchObject({
      trayCourses: 0,
      candidates: [{ choices: [], other: [lecture("89-240")] }, { choices: [], other: [lecture("89-240", "02")] }],
    });

    expect(await readCandidates(twoSemesters([], [variant()]), A, YEAR)).toMatchObject({ candidates: [] });
  });

  it("is a week of its own in Summer", async () => {
    const read = await readCandidates(twoSemesters(SPRING), { academicYear: 2027, semester: "summer" }, YEAR);

    expect(read).toMatchObject({ kind: "served", candidates: [] });
    expect(read).not.toHaveProperty("other");
  });

  it("makes a Variant in each, in one save and one undo step that takes back both", async () => {
    const workspace = twoSemesters(SPRING);
    const before = await stored(workspace);
    const edits: StateEdit[] = [];
    const history: EditHistory = { push: (edit) => edits.push(edit), wrote: () => {} };
    const year = {
      choices: [lecture("89-120"), lecture("89-110")],
      other: [lecture("89-120"), lecture("89-240", "02")],
    };

    const result = await generateVariantOf(workspace, A, year, "generated", { ...(await now(workspace)), history });

    expect(result).toMatchObject({ kind: "served", view: { variantName: "A (generated 1)", clashes: [] } });
    const { timetables } = await stored(workspace);
    expect(timetables.map(({ variants }) => variants.map(({ name, primary, registered }) => [name, primary, registered]))).toEqual([
      [["A", true, undefined], ["A (generated 1)", false, undefined]],
      [["Z", false, undefined], ["S", true, undefined], ["S (generated 1)", false, undefined]],
    ]);
    expect(timetables[1]?.variants[2]?.picks).toEqual([
      { ...lecture("89-120"), semesters: ["fall", "spring"], meetings: YEAR_LONG },
      { ...lecture("89-240", "02"), semesters: ["spring"], meetings: [meeting("thursday", "10:00", "12:00", "spring")] },
    ]);
    expect(edits.map((edit) => edit.label)).toEqual(["generate-variant"]);
    await editStateFile(workspace, DEFAULT_STATE_FILE, restoring("undo", edits[0]!.previous), await now(workspace));
    expect(await stored(workspace)).toEqual(before);
  });

  it("makes one in the other Semester alone, and none at all when a Group of either is gone", async () => {
    const workspace = twoSemesters(SPRING);
    const before = await workspace.readStateFile(REF);
    const gone = { choices: [lecture("89-110")], other: [lecture("89-240", "09")] };
    expect(await generateVariantOf(workspace, A, gone, "generated", await now(workspace))).toMatchObject({
      kind: "group-not-in-catalog",
    });
    expect(await workspace.readStateFile(REF)).toEqual(before);

    const alone = { choices: [], other: [lecture("89-240")] };
    expect(await generateVariantOf(workspace, A, alone, "generated", await now(workspace))).toMatchObject({
      view: { variantName: "A", variants: [{ name: "A" }] },
    });
    expect((await stored(workspace)).timetables[1]?.variants).toHaveLength(3);
  });
});
