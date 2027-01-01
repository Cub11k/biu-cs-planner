import { expect, it } from "vitest";
import { LANGUAGES, t } from "../i18n/strings.ts";
import type { CatalogChanges, CatalogImportWarning, RequirementsImportWarning, StoredCatalogWarning } from "./imports.ts";
import { catalogWarningSaid, changesCounted, courseChanges, importSaid, importWarningsSaid, nameSaid, requirementsWarningSaid, type Imported } from "./importSaid.ts";

const MEETING = { semester: "fall", day: "monday", start: "10:00", end: "12:00" } as const;
const GROUP = { courseNumber: "89-110", semesters: ["fall"], group: "01", lessonType: "הרצאה" } as const;

/** One of every kind, keyed by it, so a kind added to the contract is a compile error here. */
const CATALOG_WARNINGS: { [K in (CatalogImportWarning | StoredCatalogWarning)["kind"]]: object } = {
  "hours-do-not-divide": { courseNumber: "89-110", group: "01" },
  "meeting-unreadable": { courseNumber: "89-110", group: "01" },
  "hours-cell-not-one-range": { courseNumber: "89-110", group: "01", cell: "16:00 - 16:00 - 17:00" },
  "semester-unreadable": { courseNumber: "89-110", group: "01" },
  "group-meetings-overlap": { ...GROUP, first: MEETING, second: MEETING },
  "meeting-occupies-no-time": { ...GROUP, meeting: MEETING, shape: "does-not-advance" },
  "group-superseded": GROUP,
  "unusual-course-number": { courseNumber: "89-1" },
  "course-number-unreadable": { code: "8" },
  "detail-key-unreadable": { key: "89110|?" },
  "detail-without-offering": { courseNumber: "89-110", semesters: ["fall", "spring"] },
  "detail-before-offering": { courseNumber: "89-110", semesters: ["fall", "spring"] },
  "weekly-hours-unreadable": { courseNumber: "89-110" },
  "detail-group-unknown": { courseNumber: "89-110" },
  "detail-group-ambiguous": { courseNumber: "89-110", group: "01" },
  "detail-without-group": { lid: "900101" },
  "lid-not-unique": { lid: "900101" },
  "exam-unreadable": { courseNumber: "89-110" },
  "academic-year-mismatch": { catalog: 2026, part: 2027 },
  "source-older": { query: "2027-cs", crawledAt: "2027-01-05T12:00:00.000Z", stored: "2027-02-06T12:00:00.000Z" },
  "provenance-missing": {},
  "file-unreadable": {},
  "schema-version-too-new": { found: 9 },
  "schema-version-unsupported": { found: 0 },
};

const AT = { at: "requirements[0]" };
const REQUIREMENTS_WARNINGS: { [K in RequirementsImportWarning["kind"]]: object } = {
  "file-unreadable": {},
  "schema-version-too-new": { found: 9 },
  "schema-version-unsupported": { found: 0 },
  "unsafe-key": { ...AT, key: "__proto__" },
  "entry-dropped": AT,
  "list-unreadable": AT,
  "section-unreadable": { at: "policies" },
  "nested-too-deep": AT,
  "duplicate-id": { ...AT, namespace: "pool", id: "core", first: "pools[0]" },
  "unknown-pool": { ...AT, pool: "electives" },
  "unknown-course-set": { ...AT, set: "maths" },
  "unknown-requirement": { ...AT, id: "core" },
  "surplus-not-credits": { ...AT, id: "core" },
  "surplus-loop": { ...AT, id: "core" },
  "equivalence-loop": { ...AT, course: "89-110" },
  "course-credits-missing": { ...AT, course: "89-110" },
};

it.each(LANGUAGES)("says every Warning of either import in a sentence of its own with nothing left to fill in, in %s", (language) => {
  const said = [
    ...Object.entries(CATALOG_WARNINGS).map(([kind, rest]) =>
      catalogWarningSaid(language, { kind, ...rest } as CatalogImportWarning),
    ),
    ...Object.entries(REQUIREMENTS_WARNINGS).map(([kind, rest]) =>
      requirementsWarningSaid(language, { kind, ...rest } as RequirementsImportWarning),
    ),
    requirementsWarningSaid(language, { kind: "entry-dropped", at: "courses[2]", field: "credits" }),
    requirementsWarningSaid(language, { kind: "section-unreadable", at: "policies", field: "passMark" }),
  ];
  expect(new Set(said).size).toBe(said.length);
  for (const sentence of said) expect(sentence).not.toMatch(/[{}]/);
  // a Warning this build does not know, one named like an inherited member included
  const unknown = catalogWarningSaid(language, { kind: "constructor" } as unknown as CatalogImportWarning);
  expect(said).not.toContain(unknown);
  expect(unknown).toBe(requirementsWarningSaid(language, { kind: "newer" } as unknown as RequirementsImportWarning));
});

it("names what a Warning is about", () => {
  const superseded = catalogWarningSaid("en", { kind: "group-superseded", ...GROUP } as unknown as CatalogImportWarning);
  for (const part of ["89-110", "01", "Lecture", "Semester A"]) expect(superseded).toContain(part);
  expect(requirementsWarningSaid("en", { kind: "duplicate-id", namespace: "pool", id: "core", at: "pools[3]", first: "pools[0]" }))
    .toMatch(/pools\[3\].*core.*pools\[0\]/);
});

it.each(LANGUAGES)("names the query and both dates of an older source, and the times of two crawls of one day, in %s (#544, #580)", (language) => {
  // of local parts, since a crawl is dated in the student's own time zone
  const iso = (...[month, day, hours, minutes, seconds]: [number, number, number, number, number]): string =>
    new Date(2027, month - 1, day, hours, minutes, seconds).toISOString();
  const says = (stored: string, date: string, storedSaid: string): void =>
    expect(
      catalogWarningSaid(language, { kind: "source-older", query: "2027-cs", crawledAt: iso(1, 5, 9, 10, 5), stored }).replaceAll("\u00a0", " "),
    ).toBe(t(language, "importWarnSourceOlder", { query: nameSaid("2027-cs"), date, stored: storedSaid }));

  says(iso(2, 6, 9, 10, 5), "2027-01-05", "2027-02-06");
  says(iso(1, 5, 21, 40, 0), "\u20662027-01-05 09:10\u2069", "\u20662027-01-05 21:40\u2069");
  says(iso(1, 5, 9, 10, 59), "\u20662027-01-05 09:10:05\u2069", "\u20662027-01-05 09:10:59\u2069");
});

it("says a Course's Groups removed, moved and added, by Course, those that lose something first", () => {
  const change = { semesters: ["fall"], added: [], removed: [], moved: [], offeringRemoved: false, examsRemoved: false } satisfies Partial<CatalogChanges[number]>;
  const later = { ...MEETING, day: "tuesday" } as const;
  const lecture = { number: "01", lessonType: "הרצאה" };
  const changes: CatalogChanges = [
    { ...change, courseNumber: "89-200", nameHebrew: "חדש", added: [{ ...lecture, meetings: [] }] },
    { ...change, courseNumber: "89-201", nameHebrew: "חדש", semesters: [], added: [{ ...lecture, meetings: [] }] },
    { ...change, courseNumber: "89-110", nameHebrew: "מבוא", nameEnglish: "Intro", moved: [{ ...lecture, before: [MEETING], after: [later] }] },
    {
      ...change,
      courseNumber: "89-110",
      nameHebrew: "מבוא",
      nameEnglish: "Intro",
      semesters: ["fall", "spring"],
      removed: [
        { ...lecture, number: "02", meetings: [MEETING, { ...MEETING, semester: "spring" }] },
        { ...lecture, number: "03", meetings: [MEETING, { ...later, semester: "spring" }] },
      ],
    },
  ];
  const plain = (said: string): string => said.replace(/[\u2066-\u2069]/g, "");

  const courses = courseChanges("en", changes);
  expect(courses.map(({ courseNumber, name }) => [courseNumber, name])).toEqual([["89-110", "Intro"], ["89-200", "חדש"], ["89-201", "חדש"]]);
  expect(courses.flatMap(({ groups }) => groups.map(plain))).toEqual([
    "Moved: group 01 (Lecture; Semester A): was Monday 10:00–12:00, now Tuesday 10:00–12:00",
    "Removed: group 02 (Lecture; Semester A and Semester B): Monday 10:00–12:00",
    "Removed: group 03 (Lecture; Semester A and Semester B): Semester A, Monday 10:00–12:00 and Semester B, Tuesday 10:00–12:00",
    "Added: group 01 (Lecture; Semester A): no meetings",
    "Added: group 01 (Lecture; semester not known): no meetings",
  ]);
  expect(changesCounted("en", changes)).toBe("Groups added: 2. Removed: 2. Moved to other times: 1.");
  for (const language of LANGUAGES) {
    expect(changesCounted(language, changes)).not.toMatch(/[{}]/);
    for (const said of courseChanges(language, changes).flatMap(({ groups }) => groups)) expect(said).not.toMatch(/[{}]/);
    expect(changesCounted(language, [])).toBe(t(language, "importChangesNone"));
  }
});

it("says an import refused for a stored Catalog of another year was not made, and why", () => {
  const imported: Imported = {
    of: "catalog",
    academicYear: 2027,
    files: [],
    answer: {
      kind: "refused",
      reason: "stored-catalog-other-year",
      warnings: [{ kind: "academic-year-mismatch", catalog: 2026, part: 2027 }],
    },
  };
  expect(importSaid("en", imported, true)).toBe("Nothing was imported.");
  expect(importWarningsSaid("en", imported)[0]).toContain("2025-26");
});

it("never says a preview that got no answer may have imported the file", () => {
  for (const language of LANGUAGES) {
    for (const kind of ["unreachable", "unreadable-answer"] as const) {
      const preview = importSaid(language, { of: "catalog-preview", academicYear: 2027, files: [], answer: { kind } }, true);
      expect(preview).not.toBe(importSaid(language, { of: "catalog", academicYear: 2027, files: [], answer: { kind } }, true));
      expect(preview).not.toContain(t(language, "workspaceImportUnconfirmed"));
    }
  }
});

it.each(LANGUAGES)("says by name which files were imported, which was refused, and that several go in together, in %s", (language) => {
  const files = [{ name: "cs.json", year: 2027 }, { name: "maths.json", year: 2026 }, { name: "old.json", year: undefined }];
  const said = (answer: Extract<Imported, { of: "catalog" }>["answer"], some = files): string =>
    importSaid(language, { of: "catalog", academicYear: 2027, files: some, answer }, true).replace(/[\u2066-\u2069]/g, "");

  const imported = said({ kind: "imported", offerings: 1, groups: 1, warnings: [] });
  for (const { name } of files) expect(imported).toContain(name);

  expect(said({ kind: "refused", reason: "not-a-raw-crawl", crawl: 1, warnings: [] })).toBe(
    `maths.json: ${t(language, "workspaceCatalogNotACrawl")}`,
  );
  const years = said({ kind: "refused", reason: "academic-years-differ", warnings: [] });
  expect(years).toMatch(/cs\.json \(2026-27\).*maths\.json \(2025-26\)/);
  expect(years).not.toContain("old.json");

  // the write is one, so what is not known is not known of all of them
  for (const kind of ["unreachable", "unreadable-answer"] as const) {
    for (const { name } of files) expect(said({ kind })).toContain(name);
    expect(said({ kind }, files.slice(0, 1))).not.toContain("cs.json");
  }
});

it.each(LANGUAGES)("names the file of each Warning when there were several, and says one file's as before, in %s", (language) => {
  const warning = { kind: "meeting-unreadable", courseNumber: "89-110", group: "01" } as const;
  const stored = { kind: "academic-year-mismatch", catalog: 2026, part: 2027 } as const;
  const said = (...names: string[]): string[] =>
    importWarningsSaid(language, {
      of: "catalog-preview",
      academicYear: 2027,
      files: names.map((name) => ({ name, year: 2027 })),
      answer: { kind: "previewed", offerings: 1, groups: 1, warnings: [{ ...warning, crawl: names.length - 1 }, stored] },
    });

  const [alone, ofTheStored] = [catalogWarningSaid(language, warning), catalogWarningSaid(language, stored)];
  expect(said("cs.json")).toEqual([alone, ofTheStored]);
  expect(said("cs.json", "מתמטיקה.json")).toEqual([`\u2068מתמטיקה.json\u2069: ${alone}`, ofTheStored]);
});

it.each(LANGUAGES)("says before its Groups that an Offering is gone, with its Semester, and its Exams only when it had some, in %s", (language) => {
  const gone = {
    courseNumber: "89-110",
    nameHebrew: "מבוא",
    semesters: ["fall"],
    added: [],
    removed: [{ number: "01", lessonType: "הרצאה", meetings: [MEETING] }],
    moved: [],
    offeringRemoved: true,
    examsRemoved: false,
  } satisfies CatalogChanges[number];
  const first = (change: CatalogChanges[number]): string => {
    const { groups } = courseChanges(language, [change])[0]!;
    expect(groups).toHaveLength(change.offeringRemoved ? 2 : 1);
    return groups[0]!;
  };
  const [fall, spring] = [t(language, "semesterFall"), t(language, "semesterSpring")];

  expect(first(gone)).toBe(t(language, "importChangeOfferingGone", { semesters: fall }));
  expect(first({ ...gone, examsRemoved: true })).toBe(t(language, "importChangeOfferingAndExamsGone", { semesters: fall }));
  const yearLong = first({ ...gone, semesters: ["fall", "spring"] });
  for (const semester of [fall, spring]) expect(yearLong).toContain(semester);
  expect(first({ ...gone, offeringRemoved: false })).not.toBe(first(gone));
});
