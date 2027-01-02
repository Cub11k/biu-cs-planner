import { expect, it } from "vitest";
import { mergeCatalog } from "./merge.ts";
import { catalogSchema, type Catalog, type Group, type Offering, type Semester } from "./schema.ts";

/**
 * A published Catalog merged into the stored one (#538): where a student could lose data. Every
 * Course here is invented.
 */
const group = (number: string, start = "10:00", more: Partial<Group> = {}): Group => ({
  number,
  lessonType: "הרצאה",
  lecturers: [],
  meetings: [{ semester: "fall", day: "sunday", start, end: "20:00" }],
  ...more,
});
const offering = (courseNumber: string, semesters: Semester[] = ["fall"], more: Partial<Offering> = {}): Offering => ({
  courseNumber,
  nameHebrew: "קורס מומצא",
  credits: { known: false },
  semesters,
  groups: [group("01")],
  exams: { known: false, sittings: [] },
  ...more,
});
const catalog = (query: string | string[], ...offerings: Offering[]): Catalog => ({
  schemaVersion: 1,
  academicYear: 2027,
  sources: [query].flat().map((one) => ({ query: one, crawledAt: "2027-01-01T00:00:00.000Z" })),
  offerings,
});
const EXAMS = { known: true, sittings: [{ moed: "א", date: "2027-02-02", time: "09:00" }] };
const named = (merged: { catalog: Catalog }) => merged.catalog.offerings.map((one) => `${one.courseNumber} ${one.semesters.join("+")}`);

it("keeps both departments of one year, and changes neither Catalog it was given", () => {
  const maths = catalog("2027-maths", offering("88-100", ["fall"], { exams: EXAMS }), offering("88-200", ["spring"]));
  const cs = catalog("2027-cs", offering("89-100"), offering("89-200", ["spring"]));
  const before = structuredClone([maths, cs]);
  const merged = mergeCatalog(cs, { into: maths });

  expect(named(merged)).toEqual(["88-100 fall", "88-200 spring", "89-100 fall", "89-200 spring"]);
  expect(merged.catalog.offerings.slice(0, 2)).toEqual(maths.offerings);
  expect(merged.catalog.sources).toEqual([...maths.sources, ...cs.sources]);
  expect(merged.warnings).toEqual([]);
  expect(merged.changes.map((change) => [change.courseNumber, change.added.length, change.removed.length])).toEqual([["89-100", 1, 0], ["89-200", 1, 0]]);
  expect(merged.summary).toEqual({ offerings: 4, groups: 4, meetings: 4, exams: 1 });
  expect(catalogSchema.parse(merged.catalog)).toEqual(merged.catalog);
  expect([maths, cs]).toEqual(before);
});

it("is the Catalog itself where the year had none", () => {
  const cs = catalog("2027-cs", offering("89-100"));
  expect(mergeCatalog(cs).catalog).toEqual(cs);
});

it("replaces an Offering it holds, and says which Groups came, went and moved", () => {
  const into = catalog("2027-cs", offering("89-100", ["fall"], { groups: [group("01"), group("02"), group("03")] }));
  const merged = mergeCatalog(catalog("2027-cs", offering("89-100", ["fall"], { groups: [group("01"), group("02", "12:00"), group("04")] })), { into });
  expect(merged.catalog.offerings[0]!.groups.map((one) => one.number)).toEqual(["01", "02", "04"]);
  expect(merged.changes).toMatchObject([{ added: [{ number: "04" }], removed: [{ number: "03" }], moved: [{ number: "02" }], offeringRemoved: false }]);
  expect(merged.warnings).toEqual([{ kind: "group-superseded", courseNumber: "89-100", semesters: ["fall"], group: "03", lessonType: "הרצאה" }]);
});

it("does not put unknown Exams, hours or an English name over known ones", () => {
  const known = offering("89-100", ["fall"], {
    exams: EXAMS,
    nameEnglish: "Invented",
    groups: [group("01", "10:00", { weeklyHours: 4 })],
    credits: { known: true, total: 4 },
  });
  const kept = mergeCatalog(catalog("2027-cs", offering("89-100", ["fall"], { groups: [group("01", "12:00")] })), { into: catalog("old", known) });
  expect(kept.catalog.offerings).toEqual([{ ...known, groups: [group("01", "12:00", { weeklyHours: 4 })] }]);

  // and known ones do replace
  const later = { ...EXAMS, sittings: [{ moed: "א", date: "2027-02-09", time: "09:00" }] };
  const news = offering("89-100", ["fall"], { exams: later, nameEnglish: "Renamed", groups: [group("01", "10:00", { weeklyHours: 2 })], credits: { known: true, total: 2 } });
  expect(mergeCatalog(catalog("2027-cs", news), { into: catalog("old", known) }).catalog.offerings).toEqual([news]);
});

it("leaves a Year-long Offering alone when it holds the Course only in Fall, and the other way round", () => {
  const yearLong = offering("89-100", ["fall", "spring"], { exams: EXAMS });
  const fall = offering("89-100");
  for (const [stored, part] of [[yearLong, fall], [fall, yearLong]] as const) {
    const merged = mergeCatalog(catalog("2027-cs", part), { into: catalog("old", stored) });
    expect(merged.catalog.offerings).toEqual([stored, part]);
    expect(merged.warnings).toEqual([]);
  }
});

it("knows a Year-long Offering whichever way round its Semesters are written", () => {
  const merged = mergeCatalog(catalog("2027-cs", offering("89-100", ["spring", "fall"])), { into: catalog("old", offering("89-100", ["fall", "spring"], { exams: EXAMS })) });
  expect(merged.catalog.offerings).toEqual([offering("89-100", ["spring", "fall"], { exams: EXAMS })]);
});

it("takes out an Offering whose Course moved, when one crawl covered its Semesters and gives it elsewhere", () => {
  const into = catalog("2027-cs", offering("89-100", ["fall"], { exams: EXAMS }), offering("88-100"), offering("89-300", ["fall"], { groups: [] }));
  const moved = [offering("89-100", ["spring"]), offering("89-200"), offering("89-300", ["spring"])];
  const merged = mergeCatalog(catalog("2027-cs", ...moved), { into });
  // 88-100 is another department's, and 89-300 had no Group to take
  expect(named(merged)).toEqual(["88-100 fall", "89-300 fall", "89-100 spring", "89-200 fall", "89-300 spring"]);
  expect(merged.changes[0]).toMatchObject({ courseNumber: "89-100", offeringRemoved: true, examsRemoved: true });
  expect(merged.warnings).toMatchObject([{ kind: "group-superseded", courseNumber: "89-100", semesters: ["fall"] }]);

  // one made of two crawls cannot say that this Course was looked for in Fall
  expect(named(mergeCatalog(catalog(["2027-cs", "2027-service"], ...moved), { into }))).toContain("89-100 fall");
});

it("takes nothing from a Course the part has in no Semester, whose row did not say which", () => {
  const into = catalog("2027-cs", offering("89-100", ["fall"], { exams: EXAMS }));
  const merged = mergeCatalog(catalog("2027-cs", offering("89-100", []), offering("89-100", ["spring"]), offering("89-200")), { into });
  expect(merged.catalog.offerings[0]).toEqual(offering("89-100", ["fall"], { exams: EXAMS }));
  expect(merged.warnings).toEqual([]);
});

it("takes no Group away with an Offering that has none, in its own Semester or another", () => {
  const into = catalog("2027-cs", offering("89-100"));
  const exams = mergeCatalog(catalog("2027-cs", offering("89-100", ["fall"], { groups: [], exams: EXAMS })), { into });
  expect(exams.catalog.offerings).toEqual([offering("89-100", ["fall"], { exams: EXAMS })]);
  const elsewhere = mergeCatalog(catalog("2027-cs", offering("89-100", ["spring"], { groups: [] }), offering("89-200")), { into });
  expect(named(elsewhere)).toEqual(["89-100 fall", "89-100 spring", "89-200 fall"]);
});

it("hands a stored Catalog that says it is another year's back as it was", () => {
  const into = { ...catalog("2026-cs", offering("89-100")), academicYear: 2026 };
  const merged = mergeCatalog(catalog("2027-cs", offering("89-200")), { into });
  expect(merged.catalog).toBe(into);
  expect(merged.changes).toEqual([]);
  expect(merged.warnings).toEqual([{ kind: "academic-year-mismatch", catalog: 2026, part: 2027 }]);
});

/** A Catalog of no Offerings, made of these crawls. */
const crawled = (...sources: Catalog["sources"]): Catalog => ({ ...catalog("none"), sources });
const [DECEMBER, JANUARY, FEBRUARY] = ["2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z", "2027-02-01T00:00:00.000Z"];

it("warns once of each query the stored Catalog has from a later crawl, naming both dates, and stores what it did (#544)", () => {
  // the newest crawl of a query counts, wherever it stands in the list
  const into = { ...catalog("none", offering("89-100")), sources: [{ query: "cs", crawledAt: JANUARY }, { query: "cs", crawledAt: FEBRUARY }, { query: "cs", crawledAt: DECEMBER }, { query: "maths", crawledAt: JANUARY }] };
  const part = { ...catalog("none", offering("89-100", ["fall"], { groups: [group("02")] })), sources: [{ query: "cs", crawledAt: JANUARY }, { query: "cs", crawledAt: DECEMBER }, { query: "maths", crawledAt: DECEMBER }, { query: "physics", crawledAt: DECEMBER }] };
  const merged = mergeCatalog(part, { into });
  expect(merged.warnings).toEqual([
    { kind: "source-older", query: "cs", crawledAt: JANUARY, stored: FEBRUARY },
    { kind: "source-older", query: "maths", crawledAt: DECEMBER, stored: JANUARY },
    { kind: "group-superseded", courseNumber: "89-100", semesters: ["fall"], group: "01", lessonType: "הרצאה" },
  ]);
  expect(merged.catalog.offerings).toEqual(part.offerings);
  expect(merged.catalog.sources).toEqual([...into.sources, ...part.sources]);
});

it("goes by the dates that can be read, whatever is listed before them (#544)", () => {
  const into = crawled({ query: "cs", crawledAt: "last week" }, { query: "cs", crawledAt: FEBRUARY });
  const part = crawled({ query: "cs", crawledAt: "last year" }, { query: "cs", crawledAt: JANUARY });
  expect(mergeCatalog(part, { into }).warnings).toEqual([{ kind: "source-older", query: "cs", crawledAt: JANUARY, stored: FEBRUARY }]);
});

it("compares when two crawls were made and not how that is written (#544)", () => {
  const into = crawled({ query: "cs", crawledAt: "2027-01-01T01:00:00+02:00" });
  expect(mergeCatalog(crawled({ query: "cs", crawledAt: JANUARY }), { into }).warnings).toEqual([]);
});

it("warns of no source that is newer, of the same date or not known, on either side (#544)", () => {
  const stored = crawled({ query: "cs", crawledAt: JANUARY });
  const pairs: [Catalog["sources"], Catalog | undefined][] = [
    [[{ query: "cs", crawledAt: FEBRUARY }], stored],
    [[{ query: "cs", crawledAt: JANUARY }], stored],
    // brought up to date, and still naming the crawl it was first made of
    [[{ query: "cs", crawledAt: DECEMBER }, { query: "cs", crawledAt: JANUARY }], stored],
    [[{ query: "maths", crawledAt: DECEMBER }], stored],
    [[{ crawledAt: DECEMBER }], crawled({ crawledAt: JANUARY })],
    [[{ query: "cs" }, { query: "cs", crawledAt: "last week" }], stored],
    [[{ query: "cs", crawledAt: DECEMBER }], crawled({ query: "cs" }, { query: "cs", crawledAt: "last week" })],
    [[{ query: "cs", crawledAt: DECEMBER }], undefined],
  ];
  for (const [sources, into] of pairs) expect(mergeCatalog(crawled(...sources), into && { into }).warnings).toEqual([]);
});
