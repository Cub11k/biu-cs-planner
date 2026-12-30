import { expect, it } from "vitest";
import { readCourse, readCourses } from "./courses.ts";
import { WorkspaceRefusedError, type Workspace, type WorkspaceRef } from "./workspace.ts";
import { memoryWorkspace, type MemoryWorkspace } from "./workspace.memory.ts";

/**
 * The Course names and credits the Plan screen draws on its cards (#292): from the Requirements
 * Files first — the chosen Programs' own before the rest — and a name the files do not give from
 * the most recent Catalog. Credits never come from a Catalog (ADR-0008). Course numbers, names and
 * files are invented (ADR-0006).
 */
const REF = { kind: "state", name: "me" } as const;

const file = (name: string, courses: unknown[]) => ({
  schemaVersion: 1,
  program: { id: name, name: { he: name } },
  courses,
  requirements: [],
});

/** A Catalog of one Academic Year holding one Offering per `[number, Hebrew, English?]`. */
const catalog = (academicYear: number, offerings: Array<[string, string, string?]>) => ({
  schemaVersion: 1,
  academicYear,
  offerings: offerings.map(([courseNumber, nameHebrew, nameEnglish]) => ({
    courseNumber,
    nameHebrew,
    ...(nameEnglish === undefined ? {} : { nameEnglish }),
    credits: { known: true, total: 99 },
    semesters: ["fall"],
    groups: [],
    exams: { known: false, sittings: [] },
  })),
  sources: [],
});

const seeded = (): MemoryWorkspace => memoryWorkspace({ created: true });

it("knows no Course in an empty Workspace, and writes nothing", async () => {
  const workspace = seeded();

  expect(await readCourses(workspace)).toEqual({ courses: [] });
  expect(workspace.written()).toEqual([]);
});

it("names a Course and gives its credits from a Requirements File", async () => {
  const workspace = seeded();
  workspace.seed(
    { kind: "requirements", name: "cs-2027" },
    file("cs", [{ number: "89-110", name: { he: "מבוא", en: "Introduction" }, credits: 6 }, { number: "89-111" }]),
  );

  expect(await readCourses(workspace)).toEqual({
    courses: [
      { courseNumber: "89-110", name: { he: "מבוא", en: "Introduction" }, credits: 6 },
      { courseNumber: "89-111" },
    ],
  });
});

it("takes a name the files do not give from the most recent Catalog, and never its credits", async () => {
  const workspace = seeded();
  workspace.seed({ kind: "requirements", name: "cs-2027" }, file("cs", [{ number: "89-110", credits: 6 }]));
  workspace.seed({ kind: "catalog", academicYear: 2026 }, catalog(2026, [["89-110", "ישן"], ["89-999", "ישן"]]));
  workspace.seed(
    { kind: "catalog", academicYear: 2027 },
    catalog(2027, [
      ["89-110", "מבוא", "Introduction"],
      ["89-220", "מבנים"],
    ]),
  );

  expect(await readCourses(workspace)).toEqual({
    courses: [
      { courseNumber: "89-110", name: { he: "מבוא", en: "Introduction" }, credits: 6 },
      { courseNumber: "89-220", name: { he: "מבנים" } },
    ],
  });
});

it("keeps a name the Requirements File gives over the Catalog's", async () => {
  const workspace = seeded();
  workspace.seed({ kind: "requirements", name: "cs-2027" }, file("cs", [{ number: "89-110", name: { he: "מהקובץ" } }]));
  workspace.seed({ kind: "catalog", academicYear: 2027 }, catalog(2027, [["89-110", "מהקטלוג", "From the Catalog"]]));

  expect(await readCourses(workspace)).toEqual({ courses: [{ courseNumber: "89-110", name: { he: "מהקובץ" } }] });
});

it("falls back to an older Catalog when the most recent one cannot be read", async () => {
  const workspace = seeded();
  workspace.seed({ kind: "catalog", academicYear: 2026 }, catalog(2026, [["89-110", "מבוא"]]));
  workspace.seed({ kind: "catalog", academicYear: 2027 }, { notACatalog: true });

  expect(await readCourses(workspace)).toEqual({ courses: [{ courseNumber: "89-110", name: { he: "מבוא" } }] });
});

it("reads the chosen Programs' files before the others, as the credit-load check does", async () => {
  const workspace = seeded();
  // listed first by name, and not chosen
  workspace.seed({ kind: "requirements", name: "a-other" }, file("other", [{ number: "89-110", credits: 2 }]));
  workspace.seed({ kind: "requirements", name: "cs-2027" }, file("cs", [{ number: "89-110", credits: 6 }]));
  workspace.seed(REF, { schemaVersion: 1, programs: [{ requirementsFile: "cs-2027" }] });

  expect(await readCourses(workspace, { stateFile: "me" })).toEqual({
    courses: [{ courseNumber: "89-110", credits: 6 }],
  });

  // with no Program chosen, the files are read in the order the Workspace lists them
  expect(await readCourses(memoryWorkspaceWith(workspace, "a-other", "cs-2027"))).toEqual({
    courses: [{ courseNumber: "89-110", credits: 2 }],
  });
});

it("still knows the Courses when the State File cannot be read", async () => {
  const workspace = seeded();
  workspace.seed({ kind: "requirements", name: "cs-2027" }, file("cs", [{ number: "89-110", credits: 6 }]));
  workspace.seed(REF, { notAStateFile: true });

  expect(await readCourses(workspace, { stateFile: "me" })).toEqual({
    courses: [{ courseNumber: "89-110", credits: 6 }],
  });
});

it("answers with what it could read when the Workspace refuses a folder or a file, rather than failing", async () => {
  const inner = seeded();
  inner.seed({ kind: "requirements", name: "cs-2027" }, file("cs", [{ number: "89-110", credits: 6 }]));
  inner.seed({ kind: "catalog", academicYear: 2027 }, catalog(2027, [["89-220", "מבנים"]]));
  const refusing = (kind: WorkspaceRef["kind"]): Workspace => ({
    ...inner,
    list: async (listed) => {
      if (listed === kind) throw new WorkspaceRefusedError({ reason: "unreadable", subject: { kind: "folder", folder: "catalogs" } } as never, "no");
      return inner.list(listed);
    },
  });

  expect(await readCourses(refusing("catalog"))).toEqual({ courses: [{ courseNumber: "89-110", credits: 6 }] });
  expect(await readCourses(refusing("requirements"))).toEqual({
    courses: [{ courseNumber: "89-220", name: { he: "מבנים" } }],
  });

  const unreadableCatalog: Workspace = {
    ...inner,
    read: async (ref) => {
      if (ref.kind === "catalog") throw new WorkspaceRefusedError({ reason: "unreadable", subject: ref } as never, "no");
      return inner.read(ref);
    },
  };
  expect(await readCourses(unreadableCatalog)).toEqual({ courses: [{ courseNumber: "89-110", credits: 6 }] });
});

/** A fresh Workspace holding only the named Requirements Files of `from`, and no State File. */
function memoryWorkspaceWith(from: MemoryWorkspace, ...names: string[]): Workspace {
  return {
    ...from,
    readStateFile: async () => undefined,
    list: async (kind) => (kind === "requirements" ? names.map((name) => ({ kind: "requirements", name }) as const) : from.list(kind)),
  };
}

// --- One Course as the student's Programs know it (#563) ---

/** Invented Programs over the same Courses, the first with every kind of Prerequisite. */
const CS = {
  ...file("cs", [
    { number: "89-110", name: { he: "מבוא", en: "Introduction" }, credits: 5, offeringPattern: "fall" },
    {
      number: "89-220",
      credits: 4,
      prerequisites: {
        kind: "allOf",
        of: [
          { kind: "passed", course: "89-110", minGrade: 70 },
          {
            kind: "anyOf",
            of: [
              { kind: "passed", course: "89-111", allowConcurrent: true },
              { kind: "set", set: "first-year", allowConcurrent: true },
              { kind: "set", set: "unnamed" },
            ],
          },
          { kind: "manual", text: { he: "באישור המרצה", en: "With the lecturer's approval" } },
        ],
      },
    },
  ]),
  courseSets: [
    { id: "first-year", name: { he: "שנה א", en: "First year" }, courses: ["89-110", "89-112"] },
    { id: "unnamed", courses: ["89-113"] },
  ],
  equivalences: [{ from: "89-200", to: "89-220" }],
  pools: [{ id: "all", kind: "prefix", prefix: "89-" }],
  requirements: [
    { id: "core", kind: "course", course: "89-220" },
    { id: "electives", kind: "credits", min: 4, pool: "all", name: { he: "בחירה", en: "Electives" } },
  ],
  tracks: [{ id: "ai", name: { he: "בינה" }, requirements: [{ id: "ai-core", kind: "course", course: "89-220" }] }],
};
const MATH = {
  ...file("math", [{ number: "89-220", credits: 3 }]),
  requirements: [{ id: "math-core", kind: "course", course: "88-101" }],
};

const student = (programs: unknown[], files: Record<string, unknown> = { "cs-2027": CS, "math-2027": MATH }): MemoryWorkspace => {
  const workspace = seeded();
  for (const [name, held] of Object.entries(files)) workspace.seed({ kind: "requirements", name }, held);
  workspace.seed(REF, { schemaVersion: 1, programs });
  return workspace;
};
const read = async (workspace: Workspace, courseNumber: string) => {
  const answer = await readCourse(workspace, courseNumber, { stateFile: "me" });
  if (answer.kind !== "served") throw new Error(answer.reason);
  return answer.view;
};

it("gives a Course's Prerequisites as the file has them, each set with its name and Courses", async () => {
  const workspace = student([{ requirementsFile: "cs-2027" }]);
  workspace.seed({ kind: "catalog", academicYear: 2027 }, catalog(2027, [["89-112", "מהקטלוג", "From the Catalog"], ["89-999", "אחר"]]));

  expect(await read(workspace, "89-220")).toEqual({
    programs: [
      {
        requirementsFile: "cs-2027",
        status: "read",
        program: { id: "cs", name: { he: "cs" } },
        listed: true,
        credits: 4,
        prerequisites: {
          kind: "allOf",
          of: [
            { kind: "passed", course: "89-110", minGrade: 70 },
            {
              kind: "anyOf",
              of: [
                { kind: "passed", course: "89-111", allowConcurrent: true },
                { kind: "set", set: "first-year", allowConcurrent: true, name: { he: "שנה א", en: "First year" }, courses: ["89-110", "89-112"] },
                { kind: "set", set: "unnamed", courses: ["89-113"] },
              ],
            },
            { kind: "manual", text: { he: "באישור המרצה", en: "With the lecturer's approval" } },
          ],
        },
        requirements: [
          { id: "core", course: "89-220" },
          { id: "electives", name: { he: "בחירה", en: "Electives" } },
        ],
      },
    ],
    // as far as each is known: nothing names 89-111 or 89-113, and 89-999 is not mentioned
    courses: [
      { courseNumber: "89-110", name: { he: "מבוא", en: "Introduction" }, credits: 5 },
      { courseNumber: "89-220", credits: 4 },
      { courseNumber: "89-112", name: { he: "מהקטלוג", en: "From the Catalog" } },
    ],
  });
  expect(workspace.written()).toEqual([]);
});

it("gives the Offering Pattern, and no Prerequisites where the file has none", async () => {
  const [program] = (await read(student([{ requirementsFile: "cs-2027" }]), "89-110")).programs;
  expect(program).toMatchObject({ listed: true, credits: 5, offeringPattern: "fall" });
  expect(program).not.toHaveProperty("prerequisites");
});

it("gives a double major an entry per Program, in the student's order, with the chosen Track's Requirements", async () => {
  const { programs } = await read(student([{ requirementsFile: "math-2027" }, { requirementsFile: "cs-2027", track: "ai" }]), "89-220");
  expect(programs).toMatchObject([
    { requirementsFile: "math-2027", credits: 3, requirements: [] },
    { requirementsFile: "cs-2027", track: "ai", credits: 4, requirements: [{ id: "core" }, { id: "electives" }, { id: "ai-core" }] },
  ]);
});

it("lists a Program whose file cannot be read as that, and still gives the other", async () => {
  const chosen = [{ requirementsFile: "gone" }, { requirementsFile: "broken" }, { requirementsFile: "locked" }, { requirementsFile: "cs-2027" }];
  const inner = student(chosen, { broken: { notRequirements: true }, locked: CS, "cs-2027": CS });
  const workspace: Workspace = {
    ...inner,
    read: async (ref) => {
      if ("name" in ref && ref.name === "locked") throw new WorkspaceRefusedError({ reason: "unreadable", subject: ref } as never, "no");
      return inner.read(ref);
    },
  };
  expect((await read(workspace, "89-220")).programs).toMatchObject([
    { requirementsFile: "gone", status: "missing" },
    { requirementsFile: "broken", status: "not-requirements" },
    { requirementsFile: "locked", status: "refused" },
    { requirementsFile: "cs-2027", status: "read", listed: true },
  ]);

  const unlisted: Workspace = {
    ...inner,
    list: async (kind) => {
      if (kind === "requirements") throw new WorkspaceRefusedError({ reason: "unreadable", subject: { kind: "folder", folder: "requirements" } } as never, "no");
      return inner.list(kind);
    },
  };
  // nothing is known of what is in the folder, so none of them is called missing
  expect((await read(unlisted, "89-220")).programs.map(({ status }) => status)).toEqual(["refused", "refused", "refused", "refused"]);
});

it("answers a Course under an old number through its Equivalence, and says which number it counts as", async () => {
  const { programs, courses } = await read(student([{ requirementsFile: "cs-2027" }, { requirementsFile: "math-2027" }]), "89-200");
  expect(programs).toMatchObject([
    { countsAs: "89-220", listed: true, credits: 4, prerequisites: { kind: "allOf" }, requirements: [{ id: "core" }, { id: "electives" }] },
    { listed: false, requirements: [] },
  ]);
  expect(programs[1]).not.toHaveProperty("countsAs");
  expect(courses.map(({ courseNumber }) => courseNumber)).toContain("89-220");
});

it("answers for a Course no file knows, and for a student with no Program", async () => {
  expect((await read(student([{ requirementsFile: "math-2027" }]), "10-001")).programs).toEqual([
    { requirementsFile: "math-2027", status: "read", program: { id: "math", name: { he: "math" } }, listed: false, requirements: [] },
  ]);
  expect(await read(student([]), "89-110")).toEqual({
    programs: [],
    courses: [{ courseNumber: "89-110", name: { he: "מבוא", en: "Introduction" }, credits: 5 }],
  });
});

it("refuses when the State File cannot be read, rather than claim that no Program is chosen", async () => {
  const workspace = student([]);
  workspace.seed(REF, { notAStateFile: true });
  expect(await readCourse(workspace, "89-110", { stateFile: "me" })).toMatchObject({ kind: "refused", reason: "state-file-unreadable" });
});

it("says when the reader left a part of a file out, which may be the Prerequisites asked for", async () => {
  const mistyped = { ...MATH, courses: [{ number: "89-110", prerequisites: { kind: "passed", course: 89100 } }] };
  const { programs } = await read(
    student([{ requirementsFile: "math-2027" }, { requirementsFile: "cs-2027" }], { "math-2027": mistyped, "cs-2027": CS }),
    "89-110",
  );
  expect(programs[0]).toMatchObject({ status: "read", incomplete: true });
  expect(programs[0]).not.toHaveProperty("prerequisites");
  expect(programs[1]).not.toHaveProperty("incomplete");
});
