import { expect, it } from "vitest";
import { importRawCrawl, importRawCrawls } from "./import.ts";
import type { Catalog, Offering } from "../catalog/schema.ts";

// The Academic Year is not in a Raw Crawl: Shoham's search form takes it, but no
// crawl on hand records it. The caller supplies it.
const YEAR_2027 = 2027;

/**
 * No crawl on hand carries provenance, so every import of these fixtures warns about it.
 * Tests that are not about provenance say so by looking past it.
 */
function exceptProvenance(warnings: ReturnType<typeof importRawCrawl>["warnings"]) {
  return warnings.filter((w) => w.kind !== "provenance-missing");
}

/** A timed lecture row of 89-110; each test overrides only the fields it is about. */
function row(overrides: Partial<Parameters<typeof importRawCrawl>[0]["rows"] extends
  (infer R)[] | undefined ? R : never> = {}) {
  const merged = {
    code: "89110",
    name: "מבוא למדעי המחשב",
    group: "01",
    teachers: "פרופ' אלמונית בדויה",
    kind: "הרצאה",
    semester: "סמסטר א'",
    day: "ג'",
    hours: "15:00 - 18:00",
    ...overrides,
  };
  // Shoham gives every row its own lid, and `code|group|kind|semester` is unique across all
  // 510 rows of the crawl. A test that says nothing about lids still gets distinct ones, so
  // that two ordinary rows never read as the crawl contradicting itself.
  return {
    ...merged,
    lid: merged.lid ?? `${merged.code}-${merged.group}-${merged.kind}-${merged.semester}`,
  };
}

it("imports a timed lecture row as one Offering with one Group and one Meeting", () => {
  const { catalog, warnings } = importRawCrawl(
    { rows: [row()], details: {} },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
  expect(catalog.academicYear).toBe(YEAR_2027);
  expect(catalog.offerings).toEqual([
    {
      courseNumber: "89-110",
      nameHebrew: "מבוא למדעי המחשב",
      semesters: ["fall"],
      groups: [
        {
          number: "01",
          lessonType: "הרצאה",
          lecturers: ["פרופ' אלמונית בדויה"],
          meetings: [{ semester: "fall", day: "tuesday", start: "15:00", end: "18:00" }],
        },
      ],
      credits: { known: false },
      exams: { known: false, sittings: [] },
    },
  ]);
});

it("collapses the Groups of one Course and Semester into a single Offering", () => {
  const { catalog } = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה", day: "ג'", hours: "15:00 - 18:00" }),
        row({ group: "03", kind: "תרגיל", day: "ד'", hours: "11:00 - 13:00" }),
      ],
      details: {},
    },
    { academicYear: YEAR_2027 },
  );

  expect(catalog.offerings).toHaveLength(1);
  const offering = catalog.offerings[0]!;
  expect(offering.courseNumber).toBe("89-110");
  expect(offering.groups.map((g) => [g.number, g.lessonType])).toEqual([
    ["01", "הרצאה"],
    ["03", "תרגיל"],
  ]);
});

it("keeps the same Course in two Semesters as two Offerings", () => {
  const { catalog } = importRawCrawl(
    {
      rows: [
        row({ group: "01", semester: "סמסטר א'" }),
        row({ group: "01", semester: "סמסטר ב'" }),
      ],
      details: {},
    },
    { academicYear: YEAR_2027 },
  );

  expect(catalog.offerings.map((o) => o.semesters)).toEqual([["fall"], ["spring"]]);
});

it("splits a Year-long Group's repeated hours across its two Semesters", () => {
  // 89-099 as Shoham really sends it: three days, six ranges, one Group, both Semesters.
  const { catalog, warnings } = importRawCrawl(
    {
      rows: [
        row({
          code: "89099",
          name: "שעות מחלקה לתלמידי תואר ראשון",
          kind: "ש.מחלקה",
          semester: "סמסטר א'\nסמסטר ב'",
          day: "א',ה',ו'",
          hours:
            "09:00 - 11:00\n09:00 - 11:00\n08:00 - 13:00\n09:00 - 11:00\n09:00 - 11:00\n08:00 - 13:00",
        }),
      ],
      details: {},
    },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
  const offering = catalog.offerings[0]!;
  expect(offering.semesters).toEqual(["fall", "spring"]);
  expect(offering.groups[0]!.meetings).toEqual([
    { semester: "fall", day: "sunday", start: "09:00", end: "11:00" },
    { semester: "fall", day: "thursday", start: "09:00", end: "11:00" },
    { semester: "fall", day: "friday", start: "08:00", end: "13:00" },
    { semester: "spring", day: "sunday", start: "09:00", end: "11:00" },
    { semester: "spring", day: "thursday", start: "09:00", end: "11:00" },
    { semester: "spring", day: "friday", start: "08:00", end: "13:00" },
  ]);
});

const DETAIL_89110_FALL = {
  points: "4.00",
  code: "89110-01",
  hours: "סמסטר א' - 4.00",
  terms: [
    { type: "מועד א'", date: "07/02/2027", hour: "16:00" },
    { type: "מועד ב'", date: "26/02/2027", hour: "09:00" },
  ],
};

it("takes weekly hours and Exams from the detail record", () => {
  const { catalog, warnings } = importRawCrawl(
    { rows: [row()], details: { "89110|סמסטר א'": DETAIL_89110_FALL } },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
  const offering = catalog.offerings[0]!;
  // the record was read from Group 01, so its hours belong to that Group
  expect(offering.groups[0]!.weeklyHours).toBe(4);
  // one Lesson Type, and it has hours, so the Offering's credits are settled
  expect(offering.credits).toEqual({ known: true, total: 4 });
  expect(offering.exams).toEqual({
    known: true,
    sittings: [
      { moed: "מועד א'", date: "2027-02-07", time: "16:00" },
      { moed: "מועד ב'", date: "2027-02-26", time: "09:00" },
    ],
  });
});

it("merges a details-only part into a Catalog already imported", () => {
  const first = importRawCrawl({ rows: [row()] }, { academicYear: YEAR_2027 }).catalog;
  expect(first.offerings[0]!.exams).toEqual({ known: false, sittings: [] });

  const { catalog } = importRawCrawl(
    { details: { "89110|סמסטר א'": DETAIL_89110_FALL } },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings).toHaveLength(1);
  expect(catalog.offerings[0]!.groups[0]!.weeklyHours).toBe(4);
  expect(catalog.offerings[0]!.exams.known).toBe(true);
  // the part that was imported first is left alone
  expect(first.offerings[0]!.exams).toEqual({ known: false, sittings: [] });
});

// --- a part imported twice: a Group is its number and its Lesson Type (issue #9) ---

it("updates the Group a repeated row names rather than holding it twice", () => {
  // Re-crawling before a registration window and importing the result over last month's
  // Catalog is the routine path, not an edge case: every row of it has been seen before.
  const first = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה" }),
        row({ group: "03", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
    },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { catalog } = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה" }),
        row({ group: "03", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
    },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings).toHaveLength(1);
  expect(catalog.offerings[0]!.groups.map((g) => [g.number, g.lessonType])).toEqual([
    ["01", "הרצאה"],
    ["03", "תרגיל"],
  ]);
});

it("holds one Group per number and Lesson Type, so one number in two types stays two", () => {
  // The pair is the identity, not the number alone: Shoham numbers a Course's lecture and
  // its tirgul independently, and 01 of each is two Groups a student picks separately.
  // This one guards the shape of the identity rather than the duplication bug -- a key of
  // the number alone would collapse these two into one, and no re-import is needed to see it.
  const { catalog } = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה" }),
        row({ group: "01", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
    },
    { academicYear: YEAR_2027 },
  );

  expect(catalog.offerings[0]!.groups.map((g) => [g.number, g.lessonType])).toEqual([
    ["01", "הרצאה"],
    ["01", "תרגיל"],
  ]);
});

it("moves a Group whose repeated row moved it, and re-staffs one that changed lecturers", () => {
  const first = importRawCrawl(
    { rows: [row({ day: "ג'", hours: "15:00 - 18:00", teachers: "פרופ' אלמונית בדויה" })] },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { catalog } = importRawCrawl(
    { rows: [row({ day: "ד'", hours: "10:00 - 13:00", teachers: "ד\"ר פלונית אי-שם" })] },
    { academicYear: YEAR_2027, into: first },
  );

  const group = catalog.offerings[0]!.groups[0]!;
  expect(group.meetings).toEqual([
    { semester: "fall", day: "wednesday", start: "10:00", end: "13:00" },
  ]);
  expect(group.lecturers).toEqual(['ד"ר פלונית אי-שם']);
  // the Catalog merged into is left untouched, as every other merge leaves it (ADR-0010)
  expect(first.offerings[0]!.groups[0]!.meetings).toEqual([
    { semester: "fall", day: "tuesday", start: "15:00", end: "18:00" },
  ]);
});

it("keeps weekly hours already known when a repeated row carries none", () => {
  // A row never carries hours -- only a detail record does -- so a part of rows alone must
  // not undo what an earlier part settled, or credits would come and go with each import.
  const first = importRawCrawl(
    {
      rows: [row({ group: "01", kind: "הרצאה", lid: "900101" })],
      sections: { "900101": { points: "3.00", code: "89110-01" } },
    },
    { academicYear: YEAR_2027 },
  ).catalog;
  expect(first.offerings[0]!.credits).toEqual({ known: true, total: 3 });

  const { catalog } = importRawCrawl(
    { rows: [row({ group: "01", kind: "הרצאה", lid: "900101" })] },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings[0]!.groups).toHaveLength(1);
  expect(catalog.offerings[0]!.groups[0]!.weeklyHours).toBe(3);
  expect(catalog.offerings[0]!.credits).toEqual({ known: true, total: 3 });
});

it("adds a Group a later part brings that the Catalog did not hold", () => {
  const first = importRawCrawl(
    { rows: [row({ group: "01", kind: "הרצאה" })] },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { catalog } = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה" }),
        row({ group: "05", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
    },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings[0]!.groups.map((g) => [g.number, g.lessonType])).toEqual([
    ["01", "הרצאה"],
    ["05", "תרגיל"],
  ]);
  expect(first.offerings[0]!.groups).toHaveLength(1);
});

it("warns when a Year-long Group's hours do not divide evenly across its Semesters", () => {
  // Three days and four ranges divides no way at all: neither one block per Semester nor
  // one block shared by both. Three ranges would have been the legitimate shared form.
  const { catalog, warnings } = importRawCrawl(
    {
      rows: [
        row({
          code: "89099",
          group: "01",
          semester: "סמסטר א'\nסמסטר ב'",
          day: "א',ה',ו'",
          hours: "09:00 - 11:00\n09:00 - 11:00\n08:00 - 13:00\n10:00 - 12:00",
        }),
      ],
    },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "hours-do-not-divide", courseNumber: "89-099", group: "01" },
  ]);
  // what could be read is kept; the edit is never blocked
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([
    { semester: "fall", day: "sunday", start: "09:00", end: "11:00" },
    { semester: "fall", day: "thursday", start: "09:00", end: "11:00" },
    { semester: "fall", day: "friday", start: "08:00", end: "13:00" },
  ]);
});

it("warns on a Meeting it cannot read, and keeps the rest of the Group", () => {
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ day: "ג',ז'", hours: "15:00 - 18:00\n10:00 - 12:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "meeting-unreadable", courseNumber: "89-110", group: "01" },
  ]);
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([
    { semester: "fall", day: "tuesday", start: "15:00", end: "18:00" },
  ]);
});

it("warns on an hours cell that is not one range, naming the cell, and makes no Meeting of it", () => {
  // #70: `16:00 - 16:00 - 17:00` splits into three fields, and keeping the first two both
  // invents a Meeting of 16:00-16:00 and loses the third silently. Worse than losing it: the
  // Meeting that comes out occupies no time, so #52's Warning reports it as a Shoham typo
  // where the same time was written twice, which is a confident and wrong diagnosis. The cell
  // is reported as the cell it is instead, and yields no Meeting.
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ day: "ג'", hours: "16:00 - 16:00 - 17:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    {
      kind: "hours-cell-not-one-range",
      courseNumber: "89-110",
      group: "01",
      cell: "16:00 - 16:00 - 17:00",
    },
  ]);
  // No Meeting, so nothing for `meeting-occupies-no-time` to misdiagnose -- and the Offering,
  // the Group and its lecturers still import, as every domain check must let them.
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([]);
  expect(catalog.offerings[0]!.groups[0]!.lecturers).toEqual(["פרופ' אלמונית בדויה"]);
});

it("reports a three-field hours cell of a Group whose hours divide evenly, and keeps the Meeting the Group's other line reads", () => {
  // Two days and two ranges divide evenly, which is the case #70 is about: nothing else about
  // the Group is wrong, so nothing else explains the missing Meeting. One line of the cell is
  // read and kept, the three-field line is named, and the Group is not left Untimed by it.
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ day: "ג',ה'", hours: "15:00 - 18:00\n10:00 - 11:00 - 12:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    {
      kind: "hours-cell-not-one-range",
      courseNumber: "89-110",
      group: "01",
      cell: "10:00 - 11:00 - 12:00",
    },
  ]);
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([
    { semester: "fall", day: "tuesday", start: "15:00", end: "18:00" },
  ]);
});

it("reports a three-field hours cell of a Group whose hours do not divide, where an unreadable Meeting would go unreported", () => {
  // The other side of the suppression: an uneven split already explains every missing
  // Meeting, so `meeting-unreadable` is deliberately not also emitted. That reason does not
  // cover a cell with too many fields -- the cell is broken however many lines the Group has
  // -- so it is reported alongside `hours-do-not-divide` rather than swallowed with the rest.
  const { catalog, warnings } = importRawCrawl(
    {
      rows: [
        row({
          semester: "סמסטר א'\nסמסטר ב'",
          day: "א',ה',ו'",
          hours: "09:00 - 11:00\n09:00 - 11:00\n08:00 - 13:00\n10:00 - 12:00 - 14:00",
        }),
      ],
    },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "hours-do-not-divide", courseNumber: "89-110", group: "01" },
    {
      kind: "hours-cell-not-one-range",
      courseNumber: "89-110",
      group: "01",
      cell: "10:00 - 12:00 - 14:00",
    },
  ]);
  // What could be read is still kept, exactly as an uneven split keeps it today.
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([
    { semester: "fall", day: "sunday", start: "09:00", end: "11:00" },
    { semester: "fall", day: "thursday", start: "09:00", end: "11:00" },
    { semester: "fall", day: "friday", start: "08:00", end: "13:00" },
  ]);
});

it("names a Year-long Group's broken hours cell once, however many Semesters repeat it", () => {
  // A Year-long Group writes its block once per Semester, so the same text arrives twice.
  // There is still one cell to go and look at on the Shoham page, so it is said once.
  const { catalog, warnings } = importRawCrawl(
    {
      rows: [
        row({
          semester: "סמסטר א'\nסמסטר ב'",
          day: "ג'",
          hours: "16:00 - 16:00 - 17:00\n16:00 - 16:00 - 17:00",
        }),
      ],
    },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    {
      kind: "hours-cell-not-one-range",
      courseNumber: "89-110",
      group: "01",
      cell: "16:00 - 16:00 - 17:00",
    },
  ]);
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([]);
});

it("reads two ranges run together on one line as the two Meetings the two-line form gives", () => {
  // The run-together damage docs/research/shoham-raw-shape.md records: some files write a
  // Group's ranges on one line instead of one per line, and the file says "a reader has to
  // accept both". #74 rules that it does, on the terms the Semester cell already accepts the
  // same damage on (ADR-0010). Until then the cell was three `-`-separated fields whose middle
  // one is two clock times, so it was refused -- as `hours-cell-not-one-range`, which is what
  // #70 named it, and as `meeting-unreadable` before that. Now the ranges are scanned for
  // wherever they sit, so the damaged spelling imports the Meetings the clean one does.
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ day: "ג',ה'", hours: "14:00 - 16:00 18:00 - 20:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([
    { semester: "fall", day: "tuesday", start: "14:00", end: "16:00" },
    { semester: "fall", day: "thursday", start: "18:00", end: "20:00" },
  ]);
});

it("makes no Meeting of an hours cell ending in a separator, and says so instead of reading the fields before it", () => {
  // The reach of one rule, pinned rather than left to be discovered: a trailing "-" leaves a
  // third field, empty, so the cell is not one range. It used to be read as 15:00-18:00 with the
  // stray separator dropped in silence, which is the habit #70 is about. No crawl on disk holds
  // such a cell, so this records a deliberate consequence, not observed data. #70 set aside the
  // separator and whitespace *of a two-field cell*; this cell has three fields.
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ day: "\u05d2'", hours: "15:00 - 18:00 -" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    {
      kind: "hours-cell-not-one-range",
      courseNumber: "89-110",
      group: "01",
      cell: "15:00 - 18:00 -",
    },
  ]);
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([]);
});

it("imports an Untimed Group without complaint", () => {
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ group: "05", kind: "פרויקט", day: "", hours: "" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([]);
});

it("keeps Exams once known, even if a later part carries none", () => {
  const withExams = importRawCrawl(
    { rows: [row()], details: { "89110|סמסטר א'": DETAIL_89110_FALL } },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { catalog } = importRawCrawl(
    { details: { "89110|סמסטר א'": { points: "4.00", code: "89110-07", terms: [] } } },
    { academicYear: YEAR_2027, into: withExams },
  );

  expect(catalog.offerings[0]!.exams.sittings).toHaveLength(2);
});

it("matches a Year-long detail key written without a separator", () => {
  const yearLong = importRawCrawl(
    { rows: [row({ code: "89385", semester: "סמסטר א'\nסמסטר ב'", day: "", hours: "" })] },
    { academicYear: YEAR_2027 },
  ).catalog;
  expect(yearLong.offerings[0]!.semesters).toEqual(["fall", "spring"]);

  const { catalog } = importRawCrawl(
    { details: { "89385|סמסטר א'סמסטר ב'": DETAIL_89110_FALL } },
    { academicYear: YEAR_2027, into: yearLong },
  );

  expect(catalog.offerings[0]!.exams.known).toBe(true);
});

it("warns about a course number with an unusual tail, and imports it as its own Course", () => {
  // 8912000 is מבני נתונים alongside the ordinary 891200. The Importer stays faithful; an
  // Equivalence in a Requirements File is how the two are declared to be one Course.
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ code: "8912000" }), row({ code: "8912000", group: "02", kind: "תרגיל" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "unusual-course-number", courseNumber: "89-12000" },
  ]);
  expect(catalog.offerings[0]!.courseNumber).toBe("89-12000");
});

it("applies a Year-long Group's single set of Meetings to both Semesters", () => {
  // 89-1100 as Shoham sends it: both Semesters, one day, one range, no repetition.
  // Eight of the fifteen timed Year-long rows look like this, not like 89-099.
  const { catalog, warnings } = importRawCrawl(
    {
      rows: [
        row({
          code: "891100",
          semester: "סמסטר א'\nסמסטר ב'",
          day: "ב'",
          hours: "15:00 - 18:00",
        }),
      ],
    },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([
    { semester: "fall", day: "monday", start: "15:00", end: "18:00" },
    { semester: "spring", day: "monday", start: "15:00", end: "18:00" },
  ]);
});

it("warns when a part carries no provenance, and keeps it when it does", () => {
  const without = importRawCrawl({ rows: [row()] }, { academicYear: YEAR_2027 });
  expect(without.warnings).toEqual([{ kind: "provenance-missing" }]);
  expect(without.catalog.sources).toEqual([]);

  const provenance = {
    query: "department=84&year=2027",
    crawledAt: "2026-09-13T10:00:00Z",
    crawlerVersion: "2",
  };
  const withIt = importRawCrawl({ rows: [row()], provenance }, { academicYear: YEAR_2027 });
  expect(withIt.warnings).toEqual([]);
  expect(withIt.catalog.sources).toEqual([provenance]);
});

it("keeps the provenance of every part it merges", () => {
  const first = importRawCrawl(
    { rows: [row()], provenance: { crawlerVersion: "2" } },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { catalog } = importRawCrawl(
    { details: { "89110|סמסטר א'": DETAIL_89110_FALL }, provenance: { crawlerVersion: "3" } },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.sources).toEqual([{ crawlerVersion: "2" }, { crawlerVersion: "3" }]);
});

it("merges a second rows part, adding a Group here and an Offering there", () => {
  const first = importRawCrawl({ rows: [row()] }, { academicYear: YEAR_2027 }).catalog;

  // The second part re-carries 89-110's lecture beside the tirgul it brings. A part speaks
  // for the Offerings it carries rows for (ADR-0011), so a part naming the tirgul alone
  // would be saying the lecture is gone rather than adding to it.
  const { catalog, summary } = importRawCrawl(
    {
      rows: [
        row(),
        row({ group: "03", kind: "תרגיל", hours: "18:00 - 20:00" }),
        // another department entirely: this is how a double major is covered
        row({ code: "10123", name: "יסודות", group: "01", teachers: "" }),
      ],
    },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings.map((o) => [o.courseNumber, o.groups.length])).toEqual([
    ["89-110", 2],
    ["10-123", 1],
  ]);
  expect(summary).toEqual({ offerings: 2, groups: 3, meetings: 3, exams: 0 });
});

// --- findings from the review: the import path dropped things quietly ---------

it("warns when a detail record matches no Offering, instead of importing nothing quietly", () => {
  // ADR-0010 makes this a supported flow: a details-only part can arrive before its rows.
  const { catalog, summary, warnings } = importRawCrawl(
    { details: { "89110|סמסטר א'": DETAIL_89110_FALL } },
    { academicYear: YEAR_2027 },
  );

  expect(catalog.offerings).toEqual([]);
  expect(summary.offerings).toBe(0);
  expect(exceptProvenance(warnings)).toEqual([
    { kind: "detail-without-offering", courseNumber: "89-110", semesters: ["fall"] },
  ]);
});

it("warns on a detail key it cannot read", () => {
  const { warnings } = importRawCrawl(
    { rows: [row()], details: { "no-separator-here": DETAIL_89110_FALL } },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "detail-key-unreadable", key: "no-separator-here" },
  ]);
});

it("warns on a Semester cell it cannot read", () => {
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ semester: "שנתי" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "semester-unreadable", courseNumber: "89-110", group: "01" },
  ]);
  expect(catalog.offerings[0]!.semesters).toEqual([]);
});

it("warns on a course code it cannot read", () => {
  const { warnings } = importRawCrawl({ rows: [row({ code: "" })] }, { academicYear: YEAR_2027 });

  expect(exceptProvenance(warnings)).toContainEqual({ kind: "course-number-unreadable", code: "" });
});

it("merges a Year-long Offering however its Semester labels are ordered", () => {
  const first = importRawCrawl(
    { rows: [row({ semester: "סמסטר א'\nסמסטר ב'", day: "", hours: "" })] },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { catalog } = importRawCrawl(
    {
      rows: [
        row({ group: "01", semester: "סמסטר ב'סמסטר א'", day: "", hours: "" }),
        row({ group: "02", semester: "סמסטר ב'סמסטר א'", day: "", hours: "" }),
      ],
    },
    { academicYear: YEAR_2027, into: first },
  );

  // one Offering, not two: the key must not depend on which way round the cell names them
  expect(catalog.offerings).toHaveLength(1);
  expect(catalog.offerings[0]!.semesters).toEqual(["fall", "spring"]);
  expect(catalog.offerings[0]!.groups.map((g) => g.number)).toEqual(["01", "02"]);
});

it("refuses to merge a part into a Catalog of another Academic Year", () => {
  const first = importRawCrawl({ rows: [row()] }, { academicYear: YEAR_2027 }).catalog;

  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ group: "03" })] },
    { academicYear: 2030, into: first },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "academic-year-mismatch", catalog: YEAR_2027, part: 2030 },
  ]);
  // the Catalog is left exactly as it was rather than relabelled
  expect(catalog.academicYear).toBe(YEAR_2027);
  expect(catalog.offerings[0]!.groups).toHaveLength(1);
});

it("warns on a time that is not a real clock time, rather than storing it", () => {
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ day: "ג'", hours: "25:99 - 30:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "meeting-unreadable", courseNumber: "89-110", group: "01" },
  ]);
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([]);
});

it("warns on an Exam date it cannot read, rather than storing it", () => {
  const { catalog, warnings } = importRawCrawl(
    {
      rows: [row()],
      details: {
        "89110|סמסטר א'": {
          points: "3.00",
          code: "89110-01",
          terms: [
            { type: "מועד א'", date: "32/13/2027", hour: "09:00" },
            { type: "מועד ב'", date: "11/02/2027", hour: "16:00" },
          ],
        },
      },
    },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "exam-unreadable", courseNumber: "89-110" },
  ]);
  // the readable sitting still lands
  expect(catalog.offerings[0]!.exams).toEqual({
    known: true,
    sittings: [{ moed: "מועד ב'", date: "2027-02-11", time: "16:00" }],
  });
});

it("leaves credits unknown while a Lesson Type has no hours of its own", () => {
  // A detail record covers the one Group it was read from. 89-132's real credits are the
  // lecture's 4 plus a tirgul's 2; one record cannot say that, so it must not pretend to.
  const { catalog } = importRawCrawl(
    {
      rows: [
        row({ code: "89132", group: "01", kind: "הרצאה" }),
        row({ code: "89132", group: "03", kind: "תרגיל" }),
      ],
      details: {
        "89132|סמסטר א'": { points: "4.00", code: "89132-01", terms: [] },
      },
    },
    { academicYear: YEAR_2027 },
  );

  const offering = catalog.offerings[0]!;
  expect(offering.groups.map((g) => [g.number, g.weeklyHours])).toEqual([
    ["01", 4],
    ["03", undefined],
  ]);
  expect(offering.credits).toEqual({ known: false });
});

it("settles credits once every Lesson Type has hours, summing one per type", () => {
  const first = importRawCrawl(
    {
      rows: [
        row({ code: "89132", group: "01", kind: "הרצאה" }),
        row({ code: "89132", group: "03", kind: "תרגיל" }),
      ],
      details: { "89132|סמסטר א'": { points: "4.00", code: "89132-01", terms: [] } },
    },
    { academicYear: YEAR_2027 },
  ).catalog;

  // a later part, read from the tirgul Group this time
  const { catalog } = importRawCrawl(
    { details: { "89132|סמסטר א'": { points: "2.00", code: "89132-03", terms: [] } } },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings[0]!.credits).toEqual({ known: true, total: 6 });
});

it("refuses a sampled record's hours when its number names two Groups, and says so", () => {
  // A course-wide record names its Group by number alone, which the lecture and the tirgul
  // can share. Guessing would put the lecture's 4.00 on whichever came first and hand the
  // Offering a wrong credit total; a Group whose hours nobody published stays unsettled.
  const { catalog, warnings } = importRawCrawl(
    {
      rows: [
        row({ code: "89132", group: "01", kind: "הרצאה" }),
        row({ code: "89132", group: "01", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
      details: { "89132|סמסטר א'": { points: "4.00", code: "89132-01", terms: [] } },
    },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "detail-group-ambiguous", courseNumber: "89-132", group: "01" },
  ]);
  const offering = catalog.offerings[0]!;
  expect(offering.groups.map((g) => g.weeklyHours)).toEqual([undefined, undefined]);
  expect(offering.credits).toEqual({ known: false });
});

it("still lands a sampled record's hours when its number names exactly one Group", () => {
  const { catalog, warnings } = importRawCrawl(
    {
      rows: [
        row({ code: "89132", group: "01", kind: "הרצאה" }),
        row({ code: "89132", group: "03", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
      details: { "89132|סמסטר א'": { points: "4.00", code: "89132-01", terms: [] } },
    },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
  expect(catalog.offerings[0]!.groups.map((g) => g.weeklyHours)).toEqual([4, undefined]);
});

it("warns when a detail record does not say which Group it came from", () => {
  const { catalog, warnings } = importRawCrawl(
    { rows: [row()], details: { "89110|סמסטר א'": { points: "4.00", terms: [] } } },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "detail-group-unknown", courseNumber: "89-110" },
  ]);
  expect(catalog.offerings[0]!.groups[0]!.weeklyHours).toBeUndefined();
});

// --- what the 2026-09-13 crawl added: per-Group records, English names, provenance ---

it("takes a Group's weekly hours from the detail record keyed by its own lid", () => {
  // 89-110 Fall as the crawl really sends it: the lecture reads 3.00 and the tirgul 2.00,
  // and the department's yedion gives the Course lecture_h 3.0, exercise_h 2.0, total_h 5.0.
  const { catalog, warnings } = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה", lid: "900101" }),
        row({ group: "03", kind: "תרגיל", hours: "18:00 - 20:00", lid: "900111" }),
      ],
      sections: {
        "900101": { points: "3.00", code: "89110-01" },
        "900111": { points: "2.00", code: "89110-03" },
      },
    },
    { academicYear: YEAR_2027 },
  );

  const offering = catalog.offerings[0]!;
  expect(exceptProvenance(warnings)).toEqual([]);
  expect(offering.groups.map((g) => [g.number, g.weeklyHours])).toEqual([
    ["01", 3],
    ["03", 2],
  ]);
  expect(offering.credits).toEqual({ known: true, total: 5 });
});

it("lets a per-Group record's hours win over the figure a sampled record gave", () => {
  // A course-wide record speaks for whichever Group Shoham happened to hand back; a
  // per-Group record names its Group outright. Where they disagree, the one that knows wins.
  const { catalog } = importRawCrawl(
    {
      rows: [row({ group: "01", lid: "900101" })],
      details: { "89110|סמסטר א'": { points: "4.00", code: "89110-01", terms: [] } },
      sections: { "900101": { points: "3.00", code: "89110-01" } },
    },
    { academicYear: YEAR_2027 },
  );

  expect(catalog.offerings[0]!.groups[0]!.weeklyHours).toBe(3);
});

it("warns about a detail record whose lid matches no Group, rather than dropping it", () => {
  // A Group carries no lid of its own, so a part of records alone has nothing to match on.
  // ADR-0010 allows such a part to arrive, and it must say it recorded nothing.
  const first = importRawCrawl({ rows: [row({ lid: "900101" })] }, { academicYear: YEAR_2027 })
    .catalog;

  const { catalog, warnings } = importRawCrawl(
    { sections: { "900101": { points: "3.00", code: "89110-01" } } },
    { academicYear: YEAR_2027, into: first },
  );

  expect(exceptProvenance(warnings)).toEqual([{ kind: "detail-without-group", lid: "900101" }]);
  expect(catalog.offerings[0]!.groups[0]!.weeklyHours).toBeUndefined();
});

it("takes an Offering's English name from its per-Group records, and leaves it out otherwise", () => {
  // The results grid has no English column, so these records are the only source of one.
  const { catalog } = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה", lid: "900101" }),
        row({ group: "03", kind: "תרגיל", lid: "900111" }),
      ],
      sections: {
        "900101": { points: "3.00", code: "89110-01", name_en: "Intro to Computers" },
        "900111": { points: "2.00", code: "89110-03", name_en: "Intro to Computers" },
      },
    },
    { academicYear: YEAR_2027 },
  );

  const offering = catalog.offerings[0]!;
  expect(offering.nameHebrew).toBe("מבוא למדעי המחשב");
  expect(offering.nameEnglish).toBe("Intro to Computers");

  // a crawl from before the field was captured leaves the Offering with its Hebrew name only
  const older = importRawCrawl({ rows: [row()] }, { academicYear: YEAR_2027 }).catalog;
  expect(older.offerings[0]!.nameEnglish).toBeUndefined();
});

it("treats a blank English name as absent rather than storing an empty one", () => {
  const { catalog } = importRawCrawl(
    {
      rows: [row({ lid: "900101" })],
      sections: { "900101": { points: "3.00", code: "89110-01", name_en: "  " } },
    },
    { academicYear: YEAR_2027 },
  );

  expect(catalog.offerings[0]!.nameEnglish).toBeUndefined();
});

/** The meta block of the 2026-09-13 crawl, with the counters that say nothing here left off. */
const META = {
  schema: 1,
  script: "scripts/crawl/v1-crawl.js",
  label: "2027-cs",
  mode: "all",
  scraped_at: "2026-09-13T13:53:03.017Z",
  source: "https://courses.biu.ac.il/CoursesView.aspx",
  complete: true,
};

it("reads a part's provenance from its meta block, and stops warning about it", () => {
  const { catalog, warnings } = importRawCrawl(
    { rows: [row()], meta: META },
    { academicYear: YEAR_2027 },
  );

  expect(warnings).toEqual([]);
  expect(catalog.sources).toEqual([
    {
      query: "2027-cs",
      crawledAt: "2026-09-13T13:53:03.017Z",
      crawlerVersion: "scripts/crawl/v1-crawl.js",
      source: "https://courses.biu.ac.il/CoursesView.aspx",
      complete: true,
    },
  ]);
});

it("records a crawl that stopped early as the partial part it is", () => {
  const { catalog } = importRawCrawl(
    { rows: [row()], meta: { ...META, complete: false } },
    { academicYear: YEAR_2027 },
  );

  expect(catalog.sources[0]!.complete).toBe(false);
});

it("keeps whatever a thin meta block does say, without inventing the rest", () => {
  const { catalog, warnings } = importRawCrawl(
    { rows: [row()], meta: { scraped_at: "2026-09-13T13:53:03.017Z" } },
    { academicYear: YEAR_2027 },
  );

  expect(warnings).toEqual([]);
  expect(catalog.sources).toEqual([{ crawledAt: "2026-09-13T13:53:03.017Z" }]);
});

it("still warns when a meta block carries nothing worth recording", () => {
  const { catalog, warnings } = importRawCrawl(
    { rows: [row()], meta: { reported_total: 513 } },
    { academicYear: YEAR_2027 },
  );

  expect(warnings).toEqual([{ kind: "provenance-missing" }]);
  expect(catalog.sources).toEqual([]);
});

it("warns when two rows claim one lid, instead of letting one Group lose its record", () => {
  // A row's identity is its lid. Two rows claiming one is the crawl contradicting itself,
  // and the Group that loses the match would otherwise be left short of its hours silently.
  const { catalog, warnings } = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה", lid: "900101" }),
        row({ group: "03", kind: "תרגיל", lid: "900101" }),
      ],
      sections: { "900101": { points: "2.00", code: "89110-03" } },
    },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([{ kind: "lid-not-unique", lid: "900101" }]);
  // the later row keeps the lid, so its Group is the one the record reaches
  expect(catalog.offerings[0]!.groups.map((g) => [g.number, g.weeklyHours])).toEqual([
    ["01", undefined],
    ["03", 2],
  ]);
});

it("settles credits at zero hours, rather than letting a later Group unsettle them", () => {
  // 89-100 Fall as the crawl sends it: two הדרכה Groups, the first reading 0.00 and the
  // second never read at all. Zero weekly hours is a real figure here, not a blank.
  const { catalog } = importRawCrawl(
    {
      rows: [
        row({ code: "89100", group: "03", kind: "הדרכה", day: "", hours: "", lid: "820000" }),
        row({ code: "89100", group: "04", kind: "הדרכה", day: "", hours: "", lid: "820001" }),
      ],
      sections: { "820000": { points: "0.00", code: "89100-03" } },
    },
    { academicYear: YEAR_2027 },
  );

  expect(catalog.offerings[0]!.credits).toEqual({ known: true, total: 0 });
});

it("prefers the meta block over a provenance handed in already shaped", () => {
  const { catalog } = importRawCrawl(
    { rows: [row()], meta: META, provenance: { crawlerVersion: "2" } },
    { academicYear: YEAR_2027 },
  );

  expect(catalog.sources).toHaveLength(1);
  expect(catalog.sources[0]!.crawlerVersion).toBe("scripts/crawl/v1-crawl.js");
});

it("warns when a Group's own Meetings overlap, naming the Course, the Group and both", () => {
  // The crawl sends this Group as meeting twice on Tuesday, once 15:00-18:00 and once
  // 16:00-17:00. #14 ruled that is not a Clash; it is a Catalog problem, and this is where
  // it gets said.
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ day: "ג', ג'", hours: "15:00 - 18:00\n16:00 - 17:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    {
      kind: "group-meetings-overlap",
      courseNumber: "89-110",
      semesters: ["fall"],
      group: "01",
      lessonType: "הרצאה",
      first: { semester: "fall", day: "tuesday", start: "15:00", end: "18:00" },
      second: { semester: "fall", day: "tuesday", start: "16:00", end: "17:00" },
    },
  ]);
  // the Warning never blocks: both Meetings are imported exactly as they were read
  expect(catalog.offerings[0]!.groups[0]!.meetings).toHaveLength(2);
});

it("names the Semesters too, since one Course can hold two Offerings numbered from 01", () => {
  // 89-110 given Year-long and again in Fall only is two Offerings, each with its own 01
  // lecture. Without the Semesters the two Warnings would read identically and a maintainer
  // could not tell which Shoham page to open.
  const { warnings } = importRawCrawl(
    {
      rows: [
        row({ semester: "סמסטר א'סמסטר ב'", day: "ג', ג'", hours: "15:00 - 18:00\n16:00 - 17:00" }),
        row({ day: "ג', ג'", hours: "15:00 - 18:00\n16:00 - 17:00" }),
      ],
    },
    { academicYear: YEAR_2027 },
  );

  const overlaps = exceptProvenance(warnings).filter((w) => w.kind === "group-meetings-overlap");
  expect(overlaps.map((w) => (w as { semesters: string[] }).semesters)).toEqual([
    ["fall", "spring"],
    ["fall", "spring"],
    ["fall"],
  ]);
});

it("does not warn about a Group whose Meetings merely abut", () => {
  const { warnings } = importRawCrawl(
    { rows: [row({ day: "ג', ג'", hours: "15:00 - 17:00\n17:00 - 19:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
});

it("does not warn about a Year-long Group for meeting at one hour in both Semesters", () => {
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ semester: "סמסטר א'סמסטר ב'" })] },
    { academicYear: YEAR_2027 },
  );

  expect(catalog.offerings[0]!.groups[0]!.meetings).toHaveLength(2);
  expect(exceptProvenance(warnings)).toEqual([]);
});

it("says nothing about a Group this part never carried, however the Catalog holds it", () => {
  // Every Warning this Importer produces speaks about the part being imported. The
  // overlapping Group below came from an earlier part, which is where it was reported;
  // re-reading it out of the Catalog would repeat that Warning on every later merge.
  const { warnings } = importRawCrawl(
    { rows: [row({ code: "89132", group: "02" })] },
    {
      academicYear: YEAR_2027,
      into: {
        schemaVersion: 1,
        academicYear: YEAR_2027,
        sources: [],
        offerings: [
          {
            courseNumber: "89-210",
            nameHebrew: "מבני נתונים",
            semesters: ["fall"],
            credits: { known: false },
            exams: { known: false, sittings: [] },
            groups: [
              {
                number: "04",
                lessonType: "תרגיל",
                lecturers: [],
                meetings: [
                  { semester: "fall", day: "monday", start: "10:00", end: "12:00" },
                  { semester: "fall", day: "monday", start: "11:00", end: "13:00" },
                ],
              },
            ],
          },
        ],
      },
    },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
});

it("warns when a Meeting occupies no time, naming the Course, the Group and the Meeting", () => {
  // Shoham sends this Group as meeting on Tuesday from 16:00 to 16:00. Such a Meeting Clashes
  // with nothing and is placed nowhere, so without this nothing anywhere would mention it --
  // and unlike a Blocked Time (#39) the student cannot repair it, since it is the university's
  // data or the crawl's reading of it.
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ hours: "16:00 - 16:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    {
      kind: "meeting-occupies-no-time",
      courseNumber: "89-110",
      semesters: ["fall"],
      group: "01",
      lessonType: "הרצאה",
      meeting: { semester: "fall", day: "tuesday", start: "16:00", end: "16:00" },
      shape: "does-not-advance",
    },
  ]);
  // the Warning never blocks: the Meeting is imported as it was read, neither repaired nor dropped
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([
    { semester: "fall", day: "tuesday", start: "16:00", end: "16:00" },
  ]);
});

it("says a Meeting that reads as wrapping past midnight apart from one that does not advance", () => {
  const { warnings } = importRawCrawl(
    { rows: [row({ hours: "23:00 - 01:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    {
      kind: "meeting-occupies-no-time",
      courseNumber: "89-110",
      semesters: ["fall"],
      group: "01",
      lessonType: "הרצאה",
      meeting: { semester: "fall", day: "tuesday", start: "23:00", end: "01:00" },
      shape: "reads-as-wrapping",
    },
  ]);
});

it("never sees an hour written without its leading zero, which the dialect drops first", () => {
  // The fifth criterion of #52, answered where the Importer actually decides it: the Shoham
  // dialect's clock is strictly zero-padded, so "9:00" is not a time to it and the row's hours
  // are reported unreadable instead. An unpadded hour therefore never reaches a Meeting whose
  // range this could judge, and the Group is left Untimed rather than given an invented one.
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ hours: "9:00 - 9:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([
    { kind: "meeting-unreadable", courseNumber: "89-110", group: "01" },
  ]);
  expect(catalog.offerings[0]!.groups[0]!.meetings).toEqual([]);
});

it("does not warn about a Meeting of 16:00 - 17:00, which occupies an hour", () => {
  const { warnings } = importRawCrawl(
    { rows: [row({ hours: "16:00 - 17:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
});

it("does not warn about an evening Meeting that ends at 00:00", () => {
  // #48: as an `end`, 00:00 is the end of the Day, so 22:00-00:00 is two evening hours.
  const { warnings } = importRawCrawl(
    { rows: [row({ hours: "22:00 - 00:00" })] },
    { academicYear: YEAR_2027 },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
});

it("names the Semesters, since a Year-long Offering numbers its Groups from 01 as well", () => {
  const { warnings } = importRawCrawl(
    {
      rows: [
        row({ semester: "סמסטר א'סמסטר ב'", hours: "16:00 - 16:00\n16:00 - 16:00" }),
        row({ hours: "16:00 - 16:00" }),
      ],
    },
    { academicYear: YEAR_2027 },
  );

  const noTime = exceptProvenance(warnings).filter((w) => w.kind === "meeting-occupies-no-time");
  expect(noTime.map((w) => (w as { semesters: string[] }).semesters)).toEqual([
    ["fall", "spring"],
    ["fall", "spring"],
    ["fall"],
  ]);
});

it("says nothing about a no-time Meeting on a Group this part never carried", () => {
  // As with an overlap: the part that brought the Group is where it was reported, and
  // re-reading it out of the Catalog would repeat the Warning on every later merge.
  const { warnings } = importRawCrawl(
    { rows: [row({ code: "89132", group: "02" })] },
    {
      academicYear: YEAR_2027,
      into: {
        schemaVersion: 1,
        academicYear: YEAR_2027,
        sources: [],
        offerings: [
          {
            courseNumber: "89-210",
            nameHebrew: "מבני נתונים",
            semesters: ["fall"],
            credits: { known: false },
            exams: { known: false, sittings: [] },
            groups: [
              {
                number: "04",
                lessonType: "תרגיל",
                lecturers: [],
                meetings: [{ semester: "fall", day: "monday", start: "10:00", end: "10:00" }],
              },
            ],
          },
        ],
      },
    },
  );

  expect(exceptProvenance(warnings)).toEqual([]);
});

// --- what a part supersedes, and what it reports changing (issue #22) ---------
//
// #9 settled a repeated row updating the Group it names. The other half of a re-crawl is a
// Group the new crawl no longer carries, and the rule these tests hold to is the one
// ADR-0011 records: a part speaks for a Course it carries rows for, and within it for the
// Offerings whose Semesters the part covered, read off the spellings its own rows use. It
// speaks for nothing else.

/** A Catalog holding exactly the Offerings given, as an earlier import would have left it. */
function catalogOf(...offerings: Offering[]): Catalog {
  return { schemaVersion: 1, academicYear: YEAR_2027, sources: [], offerings };
}

it("removes a Group from an Offering the part carries rows for and does not name", () => {
  const first = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה" }),
        row({ group: "03", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
    },
    { academicYear: YEAR_2027 },
  ).catalog;

  // January's crawl: BIU cancelled the tirgul, so no row carries it any more.
  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ group: "01", kind: "הרצאה" })] },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings[0]!.groups.map((g) => [g.number, g.lessonType])).toEqual([
    ["01", "הרצאה"],
  ]);
  expect(exceptProvenance(warnings)).toEqual([
    {
      kind: "group-superseded",
      courseNumber: "89-110",
      semesters: ["fall"],
      group: "03",
      lessonType: "תרגיל",
    },
  ]);
  // the Catalog merged into is left as it was, as every other merge leaves it (ADR-0010)
  expect(first.offerings[0]!.groups).toHaveLength(2);
});

it("leaves an Offering's Groups alone when the part carries no row for it", () => {
  // A part crawled for another department carries no CS row at all, and must not empty the
  // Catalog on the first double-major import.
  const first = importRawCrawl({ rows: [row()] }, { academicYear: YEAR_2027 }).catalog;

  const { catalog, warnings, changes } = importRawCrawl(
    { rows: [row({ code: "10123", name: "יסודות", group: "01", teachers: "" })] },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings.map((o) => [o.courseNumber, o.groups.length])).toEqual([
    ["89-110", 1],
    ["10-123", 1],
  ]);
  expect(exceptProvenance(warnings)).toEqual([]);
  expect(changes.map((c) => c.courseNumber)).toEqual(["10-123"]);
});

it("removes nothing at all when the part carries no rows", () => {
  // A details-only part is how an Academic Year already imported gains its Exams (ADR-0010).
  // It speaks for no Offering, so it supersedes nothing.
  const first = importRawCrawl(
    { rows: [row({ group: "01" }), row({ group: "03", kind: "תרגיל", hours: "11:00 - 13:00" })] },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { catalog, warnings, changes } = importRawCrawl(
    { details: { "89110|סמסטר א'": DETAIL_89110_FALL } },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings[0]!.groups).toHaveLength(2);
  expect(exceptProvenance(warnings).filter((w) => w.kind === "group-superseded")).toEqual([]);
  expect(changes).toEqual([]);
});

it("leaves a Course's Spring Offering alone when the part carries only its Fall rows", () => {
  // The other direction of the same rule: Semesters that do not overlap are not spoken for,
  // so a part of one Semester never empties another's.
  const first = importRawCrawl(
    {
      rows: [
        row({ group: "01", semester: "סמסטר א'" }),
        row({ group: "02", semester: "סמסטר ב'" }),
      ],
    },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { catalog, warnings } = importRawCrawl(
    { rows: [row({ group: "01", semester: "סמסטר א'" })] },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings.map((o) => [o.semesters, o.groups.map((g) => g.number)])).toEqual([
    [["fall"], ["01"]],
    [["spring"], ["02"]],
  ]);
  expect(exceptProvenance(warnings)).toEqual([]);
});

it("keeps a Course held in four Semester spellings at once, since every one carries rows", () => {
  // 89-100 is really crawled this way: Fall, Spring, Summer and Year-long in the one part.
  // Each Offering is spoken for by its own rows, so none of the four supersedes another.
  const spellings = ["סמסטר א'", "סמסטר ב'", "סמסטר ק'", "סמסטר א'\nסמסטר ב'"];
  const rows = spellings.map((semester, i) =>
    row({ code: "89100", name: "פרויקט חונכות", group: `0${i + 1}`, semester, day: "", hours: "" })
  );

  const { catalog, warnings } = importRawCrawl({ rows }, { academicYear: YEAR_2027 });
  const { catalog: again, warnings: againWarnings, changes } = importRawCrawl(
    { rows },
    { academicYear: YEAR_2027, into: catalog },
  );

  expect(again.offerings.map((o) => o.semesters)).toEqual([
    ["fall"],
    ["spring"],
    ["summer"],
    ["fall", "spring"],
  ]);
  expect(exceptProvenance(warnings)).toEqual([]);
  expect(exceptProvenance(againWarnings)).toEqual([]);
  expect(changes).toEqual([]);
});

it("reports the Groups a part adds, removes and moves, per Offering", () => {
  const first = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה", day: "ג'", hours: "15:00 - 18:00" }),
        row({ group: "03", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
    },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { changes } = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה", day: "ד'", hours: "10:00 - 13:00" }),
        row({ group: "05", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
    },
    { academicYear: YEAR_2027, into: first },
  );

  expect(changes).toEqual([
    {
      courseNumber: "89-110",
      nameHebrew: "מבוא למדעי המחשב",
      semesters: ["fall"],
      added: [
        {
          number: "05",
          lessonType: "תרגיל",
          meetings: [{ semester: "fall", day: "tuesday", start: "11:00", end: "13:00" }],
        },
      ],
      removed: [
        {
          number: "03",
          lessonType: "תרגיל",
          meetings: [{ semester: "fall", day: "tuesday", start: "11:00", end: "13:00" }],
        },
      ],
      moved: [
        {
          number: "01",
          lessonType: "הרצאה",
          before: [{ semester: "fall", day: "tuesday", start: "15:00", end: "18:00" }],
          after: [{ semester: "fall", day: "wednesday", start: "10:00", end: "13:00" }],
        },
      ],
      offeringRemoved: false,
      examsRemoved: false,
    },
  ]);
});

it("reports every Offering a first import brings as added", () => {
  const { changes } = importRawCrawl({ rows: [row()] }, { academicYear: YEAR_2027 });

  expect(changes).toEqual([
    {
      courseNumber: "89-110",
      nameHebrew: "מבוא למדעי המחשב",
      semesters: ["fall"],
      added: [
        {
          number: "01",
          lessonType: "הרצאה",
          meetings: [{ semester: "fall", day: "tuesday", start: "15:00", end: "18:00" }],
        },
      ],
      removed: [],
      moved: [],
      offeringRemoved: false,
      examsRemoved: false,
    },
  ]);
});

it("reports no change when a part is imported over the Catalog it built", () => {
  const rows = [
    row({ group: "01", kind: "הרצאה" }),
    row({ group: "03", kind: "תרגיל", hours: "11:00 - 13:00" }),
    row({ code: "89385", name: "מעבדת פרויקט", group: "01", semester: "סמסטר א'\nסמסטר ב'" }),
  ];
  const first = importRawCrawl({ rows }, { academicYear: YEAR_2027 }).catalog;

  const { changes, warnings } = importRawCrawl({ rows }, { academicYear: YEAR_2027, into: first });

  expect(changes).toEqual([]);
  expect(exceptProvenance(warnings)).toEqual([]);
});

it("reports no change when a part carries no rows at all and nothing was there", () => {
  const { changes } = importRawCrawl({}, { academicYear: YEAR_2027 });

  expect(changes).toEqual([]);
});

it("refuses a part of another Academic Year without reporting a change", () => {
  const first = importRawCrawl({ rows: [row()] }, { academicYear: YEAR_2027 }).catalog;

  const { changes } = importRawCrawl(
    { rows: [row({ group: "03" })] },
    { academicYear: 2030, into: first },
  );

  expect(changes).toEqual([]);
});

it("does not let a superseded Group take a detail record's hours with it", () => {
  // The Groups are settled before the details are read, so a stale Group cannot make a
  // sampled record ambiguous, nor take hours that belong to the Group that replaced it.
  const first = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה" }),
        row({ group: "01", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
    },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { catalog, warnings } = importRawCrawl(
    {
      rows: [row({ group: "01", kind: "הרצאה" })],
      details: { "89110|סמסטר א'": { points: "3.00", code: "89110-01" } },
    },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings[0]!.groups.map((g) => [g.lessonType, g.weeklyHours])).toEqual([
    ["הרצאה", 3],
  ]);
  expect(exceptProvenance(warnings).filter((w) => w.kind === "detail-group-ambiguous")).toEqual([]);
});

it("leaves an Offering the Catalog holds without Groups where it is", () => {
  // Only supersession removes an Offering, and only by taking its last Group off it. An
  // Offering that already held none -- a hand-written Catalog naming Exams and nothing else
  // -- has nothing taken from it, so it stays, Exams and all.
  const { catalog, changes } = importRawCrawl(
    { rows: [row({ code: "89110", semester: "סמסטר א'\nסמסטר ב'" })] },
    {
      academicYear: YEAR_2027,
      into: catalogOf({
        courseNumber: "89-110",
        nameHebrew: "מבוא למדעי המחשב",
        semesters: ["fall"],
        credits: { known: false },
        exams: { known: true, sittings: [{ moed: "מועד א'", date: "2027-01-21", time: "16:00" }] },
        groups: [],
      }),
    },
  );

  expect(catalog.offerings.map((o) => [o.semesters, o.groups.length])).toEqual([
    [["fall"], 0],
    [["fall", "spring"], 1],
  ]);
  expect(changes.map((c) => c.semesters)).toEqual([["fall", "spring"]]);
});

// --- what a part covered, read off its own rows (the self-review of #22) -------

/** 89-100 as it is really crawled: Fall, Spring, Summer and Year-long at once. */
const SPELLINGS_89100 = ["סמסטר א'", "סמסטר ב'", "סמסטר ק'", "סמסטר א'\nסמסטר ב'"];
const rows89100 = () =>
  SPELLINGS_89100.map((semester, i) =>
    row({ code: "89100", name: "פרויקט חונכות", group: `0${i + 1}`, semester, day: "", hours: "" })
  );

it("leaves a Course's Year-long Offering alone when the part covered only Fall", () => {
  // The Fall rows of a Course also given Year-long say nothing about the Year-long Offering:
  // the two are given side by side, and a part that never carried a Year-long row anywhere
  // was not asked about them.
  const first = importRawCrawl({ rows: rows89100() }, { academicYear: YEAR_2027 }).catalog;

  const { catalog, warnings } = importRawCrawl(
    { rows: [rows89100()[0]!] },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings.map((o) => [o.semesters, o.groups.map((g) => g.number)])).toEqual([
    [["fall"], ["01"]],
    [["spring"], ["02"]],
    [["summer"], ["03"]],
    [["fall", "spring"], ["04"]],
  ]);
  expect(exceptProvenance(warnings)).toEqual([]);
});

it("leaves a Course's single-Semester Offerings alone when the part covered only Year-long", () => {
  const first = importRawCrawl({ rows: rows89100() }, { academicYear: YEAR_2027 }).catalog;

  const { catalog, warnings } = importRawCrawl(
    { rows: [rows89100()[3]!] },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings.map((o) => o.semesters)).toEqual([
    ["fall"],
    ["spring"],
    ["summer"],
    ["fall", "spring"],
  ]);
  expect(exceptProvenance(warnings)).toEqual([]);
});

it("supersedes the Fall Offering of a Course that moved, since the part covered Fall", () => {
  // The difference from the two above is what the part carried for *other* Courses: this one
  // carries Fall rows, so a Course of its own it names only Year-long has no Fall left.
  const first = importRawCrawl(
    {
      rows: [
        row({ group: "01", semester: "סמסטר א'" }),
        row({ code: "89385", name: "מעבדת פרויקט", group: "01", semester: "סמסטר א'" }),
      ],
    },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { catalog, warnings, changes } = importRawCrawl(
    {
      rows: [
        row({ group: "01", semester: "סמסטר א'" }),
        row({ code: "89385", name: "מעבדת פרויקט", group: "01", semester: "סמסטר א'\nסמסטר ב'" }),
      ],
    },
    { academicYear: YEAR_2027, into: first },
  );

  expect(catalog.offerings.map((o) => [o.courseNumber, o.semesters])).toEqual([
    ["89-110", ["fall"]],
    ["89-385", ["fall", "spring"]],
  ]);
  expect(exceptProvenance(warnings)).toEqual([
    {
      kind: "group-superseded",
      courseNumber: "89-385",
      semesters: ["fall"],
      group: "01",
      lessonType: "הרצאה",
    },
  ]);
  // the dead second copy of the Course is reported gone, not merely emptied
  expect(changes.find((c) => c.offeringRemoved)).toMatchObject({
    courseNumber: "89-385",
    semesters: ["fall"],
  });
});

it("supersedes nothing of a Course whose Semester cell it could not read", () => {
  // The run-together corruption docs/research/shoham-raw-shape.md describes reaches Semester
  // cells. A part that could not read where one of a Course's Groups meets is in no position
  // to say which of that Course's Groups are gone.
  const first = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה" }),
        row({ group: "03", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
    },
    { academicYear: YEAR_2027 },
  ).catalog;

  const { catalog, warnings } = importRawCrawl(
    {
      rows: [
        row({ group: "01", kind: "הרצאה", semester: "לא ידוע" }),
        row({ group: "03", kind: "תרגיל", hours: "11:00 - 13:00" }),
      ],
    },
    { academicYear: YEAR_2027, into: first },
  );

  const fall = catalog.offerings.find((o) => o.semesters.length === 1)!;
  expect(fall.groups.map((g) => [g.number, g.lessonType])).toEqual([
    ["01", "הרצאה"],
    ["03", "תרגיל"],
  ]);
  expect(exceptProvenance(warnings).filter((w) => w.kind === "group-superseded")).toEqual([]);
});

/** Several parts chosen together are one import (ADR-0010, #496). */
const crawledOn = (day: string, crawl: Parameters<typeof importRawCrawl>[0]) => ({ ...crawl, meta: { scraped_at: `2026-${day}T10:00:00.000Z` } });
const inYear = { academicYear: YEAR_2027 };

it("merges the parts chosen together into one result, and compares it with the Catalog there was", () => {
  const into = importRawCrawl({ rows: [row(), row({ group: "02" })] }, inYear).catalog;
  // September's crawl lost Group 02 and moved 01; December's has 02 again and puts 01 back
  const september = crawledOn("09-13", { rows: [row({ day: "ד'" })] });
  const december = crawledOn("12-23", { rows: [row(), row({ group: "02" }), row({ group: "03" })] });

  const { catalog, summary, changes, warnings } = importRawCrawls([september, december], { ...inYear, into });

  expect(summary).toMatchObject({ offerings: 1, groups: 3 });
  expect(catalog.sources).toHaveLength(2);
  expect(changes).toMatchObject([{ courseNumber: "89-110", added: [{ number: "03" }], removed: [], moved: [] }]);
  expect(changes).toHaveLength(1);
  // the Group is there, so nothing says the import removes it
  expect(warnings).toEqual([]);
});

it("keeps the Warnings of every part, and one for a Group the Catalog held and the result does not", () => {
  const into = importRawCrawl(crawledOn("01-01", { rows: [row(), row({ group: "02" })] }), inYear).catalog;
  // Group 03 is only ever in the older of the two, so nothing the student had is removed with it
  const older = crawledOn("09-13", { rows: [row(), row({ group: "03" })] });
  const parts = [older, crawledOn("12-23", { rows: [row()] }), { rows: [row({ code: "89112" })] }];
  const told = (warnings: ReturnType<typeof importRawCrawls>["warnings"]) => warnings.map((w) => [w.kind, "group" in w ? w.group : undefined]);

  expect(told(importRawCrawls(parts, { ...inYear, into }).warnings)).toEqual([
    ["provenance-missing", undefined],
    ["group-superseded", "02"],
  ]);
  expect(told(importRawCrawls(parts, inYear).warnings)).toEqual([["provenance-missing", undefined]]);
});

it("merges the newest crawl last, and one with no rows after those with them, however they were chosen", () => {
  const older = crawledOn("09-13", { rows: [row({ day: "ד'" })] });
  const newer = crawledOn("12-23", { rows: [row()] });
  const undated = { rows: [row({ day: "ה'" })] };
  const details = { details: { "89110|סמסטר א'": { terms: [{ type: "מועד א", date: "01/02/2027", hour: "09:00" }] } } };

  for (const chosen of [[details, newer, undated, older], [older, details, newer, undated]]) {
    const [offering] = importRawCrawls(chosen, inYear).catalog.offerings;
    expect(offering!.groups[0]!.meetings).toMatchObject([{ day: "tuesday" }]);
    expect(offering!.exams).toMatchObject({ known: true });
  }
});

it("keeps the Exams of a newer crawl over those of an older part with no rows, which fills in only the rest", () => {
  const exam = (date: string) => ({ terms: [{ type: "מועד א", date, hour: "09:00" }] });
  const december = crawledOn("12-23", {
    rows: [row(), row({ code: "89112" })],
    details: { "89110|סמסטר א'": exam("08/02/2027") },
  });
  const old = { details: { "89110|סמסטר א'": exam("01/02/2027"), "89112|סמסטר א'": exam("03/02/2027") } };
  const dates = (part: Parameters<typeof importRawCrawl>[0]) =>
    importRawCrawls([part, december], inYear).catalog.offerings.map((o) => o.exams.sittings.map((sitting) => sitting.date));

  expect(dates(old)).toEqual([["2027-02-08"], ["2027-02-03"]]);
  expect(dates(crawledOn("09-13", old))).toEqual([["2027-02-08"], ["2027-02-03"]]);
  // a newer part with no rows is still the later word
  expect(dates(crawledOn("12-24", old))).toEqual([["2027-02-01"], ["2027-02-03"]]);
});

it("leaves the Catalog of another year as it is, and says so once for all the parts", () => {
  const into = importRawCrawl({ rows: [row()] }, { academicYear: 2026 }).catalog;
  const result = importRawCrawls([{ rows: [row()] }, { rows: [row()] }], { ...inYear, into });
  expect(result.catalog).toBe(into);
  expect(result.warnings).toEqual([{ kind: "academic-year-mismatch", catalog: 2026, part: 2027 }]);
});

/** A crawl of a query, made on a day of 2026. */
const queried = (label: string, day: string) => ({ rows: [row()], meta: { label, scraped_at: at2026(day) } });
const at2026 = (day: string): string => `2026-${day}T10:00:00.000Z`;

it("warns of a crawl older than the stored Catalog's of the same query, naming both dates and which crawl it is (#551)", () => {
  const into = importRawCrawls([queried("2027-cs", "12-23"), queried("2027-maths", "12-23")], inYear).catalog;
  const olderFrom = (...crawls: Parameters<typeof importRawCrawls>[0][number][]) =>
    importRawCrawls(crawls, { ...inYear, into }).warnings.filter((w) => w.kind === "source-older");
  const older = (query: string, day: string, crawl: number) => ({ kind: "source-older", query, crawledAt: at2026(day), stored: at2026("12-23"), crawl });

  expect(olderFrom(queried("2027-cs", "09-13"))).toEqual([older("2027-cs", "09-13", 0)]);
  // of several of one query only the newest is compared, whichever was chosen first
  expect(olderFrom(queried("2027-cs", "12-25"), queried("2027-cs", "09-13"))).toEqual([]);
  expect(olderFrom(queried("2027-cs", "09-13"), queried("2027-cs", "12-25"))).toEqual([]);
  expect(olderFrom(queried("2027-cs", "11-01"), queried("2027-cs", "09-13"))).toEqual([older("2027-cs", "11-01", 0)]);
  // and a newer crawl of another query does not speak for this one
  expect(olderFrom(queried("2027-cs", "12-25"), queried("2027-maths", "09-13"))).toEqual([older("2027-maths", "09-13", 1)]);

  for (const crawl of [
    queried("2027-cs", "12-25"),
    queried("2027-cs", "12-23"),
    { rows: [row()], meta: { label: "2027-cs", scraped_at: "last week" } },
    queried("2027-physics", "09-13"),
    crawledOn("09-13", { rows: [row()] }),
    { rows: [row()] },
  ]) {
    expect(olderFrom(crawl)).toEqual([]);
  }
});

it("compares with the Catalog stored before the import, and stores an older crawl all the same (#551)", () => {
  const [september, december] = [queried("2027-cs", "09-13"), queried("2027-cs", "12-23")];
  expect(importRawCrawls([december, september], inYear).warnings).toEqual([]);

  const into = importRawCrawls([december], inYear).catalog;
  const { catalog, warnings } = importRawCrawls([{ ...september, rows: [row({ group: "02" })] }], { ...inYear, into });
  // before what it takes out, as a published Catalog's is
  expect(warnings.map(({ kind }) => kind)).toEqual(["source-older", "group-superseded"]);
  expect(catalog.offerings[0]!.groups.map(({ number }) => number)).toEqual(["02"]);
  expect(catalog.sources.map(({ crawledAt }) => crawledAt)).toEqual([at2026("12-23"), at2026("09-13")]);
});

/** What a row's hours are when the Importer warns of them: an end before the start, and no range at all. */
const WRONG = "18:00 - 15:00";
const kindsFrom = (crawls: Parameters<typeof importRawCrawls>[0], into?: Catalog) =>
  importRawCrawls(crawls, into ? { ...inYear, into } : inYear).warnings.map((w) => [w.kind, w.crawl]);

it("warns nothing of a row an older crawl gets wrong and a newer one gets right, however they were chosen", () => {
  const wrong = [
    row({ hours: WRONG }),
    row({ group: "02", hours: "1500 - 1800" }),
    row({ group: "03", hours: "15:00 - 16:00 - 17:00" }),
    row({ group: "04", hours: "10:00 - 11:00\n11:00 - 12:00\n12:00 - 13:00" }),
    row({ group: "05", day: "ג',ג'", hours: "15:00 - 18:00\n16:00 - 17:00" }),
  ];
  const older = crawledOn("09-13", { rows: wrong });
  const newer = crawledOn("12-23", { rows: wrong.map(({ group }) => row({ group })) });

  expect(kindsFrom([older]).map(([kind]) => kind)).toEqual([
    "meeting-unreadable",
    "hours-cell-not-one-range",
    "hours-do-not-divide",
    "meeting-occupies-no-time",
    "group-meetings-overlap",
  ]);
  expect(kindsFrom([older, newer])).toEqual([]);
  expect(kindsFrom([newer, older])).toEqual([]);
});

it("warns of a row that is wrong in the newest crawl that carries it, by that crawl's place among those given", () => {
  const right = crawledOn("09-13", { rows: [row(), row({ code: "89112" })] });
  const wrong = crawledOn("12-23", { rows: [row({ hours: WRONG })] });
  const alsoWrong = crawledOn("10-01", { rows: [row({ hours: WRONG }), row({ code: "89112", hours: WRONG })] });

  expect(kindsFrom([wrong, right])).toEqual([["meeting-occupies-no-time", 0]]);
  // wrong in both of 89-110's, so the newest says it; the only one with 89-112 wrong is the newest with it
  expect(kindsFrom([wrong, right, alsoWrong])).toEqual([["meeting-occupies-no-time", 2], ["meeting-occupies-no-time", 0]]);
});

it("keeps a Warning about a row no newer crawl replaces, though it carries the same Group number", () => {
  const newer = (...rows: ReturnType<typeof row>[]) => crawledOn("12-23", { rows });
  const older = crawledOn("09-13", { rows: [row({ hours: WRONG })] });
  // the same number is another Group in another Course, and in an Offering the newer part does not speak for
  expect(kindsFrom([older, newer(row({ code: "89112" }))])).toEqual([["meeting-occupies-no-time", 0]]);
  expect(kindsFrom([older, newer(row({ semester: "סמסטר ב'" }))])).toEqual([["meeting-occupies-no-time", 0]]);
  // the tirgul's 01 is not the lecture's, which stays, because a part with an unreadable Semester takes nothing out
  const tirgul = row({ kind: "תרגיל" });
  expect(kindsFrom([older, newer(tirgul, row({ group: "09", semester: "?" }))])).toEqual([
    ["meeting-occupies-no-time", 0],
    ["semester-unreadable", 1],
  ]);
  // a row with no Semester stays in the Catalog as it was, beside the one that has it
  const unread = crawledOn("09-13", { rows: [row({ semester: "?" })] });
  expect(importRawCrawls([unread, newer(row())], inYear).catalog.offerings).toHaveLength(2);
  expect(kindsFrom([unread, newer(row())])).toEqual([["semester-unreadable", 0]]);
});

it("warns nothing of a row whose Group a newer crawl takes out, and says a removal once, of the crawl that has the last word", () => {
  const older = crawledOn("09-13", { rows: [row(), row({ group: "02", hours: WRONG })] });
  const newer = crawledOn("12-23", { rows: [row()] });
  expect(kindsFrom([older, newer])).toEqual([]);

  const into = importRawCrawl(crawledOn("01-01", { rows: [row(), row({ group: "02" })] }), inYear).catalog;
  expect(kindsFrom([newer, older, crawledOn("02-01", { rows: [row()] })], into)).toEqual([["group-superseded", 0]]);
});

it("says an unusual course number once, of the newest crawl with the Course", () => {
  const rows = [row({ code: "8912345" })];
  expect(kindsFrom([crawledOn("12-23", { rows }), crawledOn("09-13", { rows })])).toEqual([["unusual-course-number", 0]]);
});

it("keeps what an older crawl says of itself and of its details, which a newer one's rows do not put right", () => {
  const twice = [row({ lid: "7" }), row({ group: "02", lid: "7" })];
  const older = {
    rows: twice,
    details: { "?": {}, "89110|סמסטר א'": { points: "many", terms: [{ type: "מועד א", date: "?", hour: "09:00" }] } },
  };
  expect(kindsFrom([older, crawledOn("12-23", { rows: [row(), row({ group: "02" })] })])).toEqual([
    ["provenance-missing", 0],
    ["lid-not-unique", 0],
    ["detail-key-unreadable", 0],
    ["weekly-hours-unreadable", 0],
    ["exam-unreadable", 0],
  ]);
});

/** A Course-wide details record of 89-110 in Fall, sampled from Group 01 unless told otherwise. */
const detailed = (points?: string, date?: string, code = "89110-01") => ({
  "89110|סמסטר א'": { code, ...(points ? { points } : {}), ...(date ? { terms: [{ type: "מועד א", date, hour: "09:00" }] } : {}) },
});

it("warns nothing of details an older crawl gets wrong and a newer one gets right, however they were chosen (#505)", () => {
  const rows = [row({ lid: "7" })];
  const newer = crawledOn("12-23", { rows, details: detailed("3", "01/02/2027") });
  for (const [wrong, kinds] of [
    [{ details: detailed("many", "?") }, ["weekly-hours-unreadable", "exam-unreadable"]],
    [{ details: detailed("many", undefined, "89110") }, ["weekly-hours-unreadable"]],
    [{ details: detailed("3", undefined, "89110-05") }, ["detail-group-unknown"]],
    [{ sections: { 7: { points: "many" } } }, ["weekly-hours-unreadable"]],
  ] as const) {
    const older = crawledOn("09-13", { rows, ...wrong });
    expect(kindsFrom([older])).toEqual(kinds.map((kind) => [kind, 0]));
    expect(kindsFrom([older, newer])).toEqual([]);
    expect(kindsFrom([newer, older])).toEqual([]);
  }

  // which of the two 01s the older one meant is settled by a newer record of each
  const both = [row({ lid: "7" }), row({ kind: "תרגיל", lid: "8" })];
  const ambiguous = crawledOn("09-13", { rows: both, details: detailed("3") });
  const each = (sections: Record<string, { points: string }>) => kindsFrom([ambiguous, crawledOn("12-23", { rows: both, sections })]);
  expect(each({ 7: { points: "3" }, 8: { points: "2" } })).toEqual([]);
  expect(each({ 7: { points: "3" } })).toEqual([["detail-group-ambiguous", 0]]);
});

it("warns of details that are wrong in the newest crawl that carries them", () => {
  const right = crawledOn("09-13", { rows: [row()], details: detailed("3", "01/02/2027") });
  const wrong = crawledOn("12-23", { rows: [row()], details: detailed("many", "?") });
  expect(kindsFrom([wrong, right])).toEqual([["weekly-hours-unreadable", 0], ["exam-unreadable", 0]]);
});

it("goes by the crawls' dates for details, though one with no rows is merged last", () => {
  const alone = (day: string, details: object) => crawledOn(day, { details: details as ReturnType<typeof detailed> });
  const withRows = (details: ReturnType<typeof detailed>) => crawledOn("12-23", { rows: [row()], details });
  const [right, wrong] = [detailed("3", "01/02/2027"), detailed("many", "?")];

  expect(kindsFrom([alone("09-13", right), withRows(wrong)])).toEqual([["weekly-hours-unreadable", 1], ["exam-unreadable", 1]]);
  expect(kindsFrom([alone("12-24", right), withRows(wrong)])).toEqual([]);
  expect(kindsFrom([alone("09-13", detailed("many")), withRows(right)])).toEqual([]);
});

it("keeps a Warning of hours that name no Group while one of the Groups has none", () => {
  const rows = [row({ lid: "7" }), row({ group: "02", lid: "8" })];
  const older = crawledOn("09-13", { rows, details: detailed("3", undefined, "89110") });
  const after = (sections: Record<string, { points: string }>) => kindsFrom([older, crawledOn("12-23", { rows, sections })]);
  expect(after({ 8: { points: "2" } })).toEqual([["detail-group-unknown", 0]]);
  expect(after({ 7: { points: "3" }, 8: { points: "2" } })).toEqual([]);
});

it("keeps a Warning of details of which the newer crawl's say nothing", () => {
  const rows = [row(), row({ group: "02" })];
  const older = crawledOn("09-13", { rows, details: detailed("many", "?") });
  const after = (details: Record<string, object>) => kindsFrom([older, crawledOn("12-23", { rows, details })]).map(([kind]) => kind);

  expect(after(detailed("3"))).toEqual(["exam-unreadable"]);
  expect(after(detailed(undefined, "01/02/2027"))).toEqual(["weekly-hours-unreadable"]);
  // the hours of another Group, and the details of another Semester
  expect(after(detailed("3", "01/02/2027", "89110-02"))).toEqual(["weekly-hours-unreadable"]);
  expect(after({ "89110|סמסטר ב'": {} })).toEqual(["weekly-hours-unreadable", "exam-unreadable", "detail-without-offering"]);
});

it("says the Catalog lacks a Course only when the finished one does, and what was left out when it came later (#505)", () => {
  const older = (details: ReturnType<typeof detailed>) => crawledOn("09-13", { rows: [row({ code: "89112" })], details });
  const newer = (details = {}) => crawledOn("12-23", { rows: [row(), row({ code: "89112" })], details });
  const details = detailed("3", "01/02/2027");

  expect(kindsFrom([older(details)])).toEqual([["detail-without-offering", 0]]);
  expect(kindsFrom([older(details), crawledOn("12-23", { rows: [row({ code: "89112" })] })])).toEqual([["detail-without-offering", 0]]);

  const { catalog, warnings } = importRawCrawls([newer(), older(details)], inYear);
  expect(warnings).toEqual([{ kind: "detail-before-offering", courseNumber: "89-110", semesters: ["fall"], crawl: 1 }]);
  expect(catalog.offerings.find((o) => o.courseNumber === "89-110")!.exams.known).toBe(false);

  // nothing is lost where the newer crawl has the same of its own, and half of it is where it has half
  expect(kindsFrom([older(details), newer(details)])).toEqual([]);
  expect(kindsFrom([older(details), newer(detailed("3"))])).toEqual([["detail-before-offering", 0]]);
  expect(kindsFrom([older(details), newer(detailed(undefined, "01/02/2027"))])).toEqual([["detail-before-offering", 0]]);
});

it("leaves the Catalog exactly what merging the crawls one after another makes it, whatever Warnings are left out", () => {
  const older = crawledOn("09-13", { rows: [row({ hours: WRONG }), row({ group: "02" })], details: { "89110|סמסטר א'": { points: "3" } } });
  const newer = crawledOn("12-23", { rows: [row(), row({ code: "89112", semester: "?" })] });
  const oneByOne = importRawCrawl(newer, { ...inYear, into: importRawCrawl(older, inYear).catalog });
  const { catalog, summary } = importRawCrawls([newer, older], inYear);
  expect({ catalog, summary }).toEqual({ catalog: oneByOne.catalog, summary: oneByOne.summary });
});
