/**
 * The files the student has: an invented Catalog and Requirements File (ADR-0006), written as they
 * are on disk. `CRAWL` and `FIRST_USE_REQUIREMENTS` are the ones a first use imports (#466).
 */

const meeting = (semester: string, day: string, start: string, end: string) => ({ semester, day, start, end });

const group = (lessonType: string, number: string, ...meetings: ReturnType<typeof meeting>[]) => ({
  number,
  lessonType,
  lecturers: [],
  meetings,
});

const offering = (courseNumber: string, nameEnglish: string, nameHebrew: string, semester: string, groups: ReturnType<typeof group>[]) => ({
  courseNumber,
  nameEnglish,
  nameHebrew,
  credits: { known: true, total: 5 },
  semesters: [semester],
  groups,
  exams: { known: false, sittings: [] },
});

/** Programming's lecture 01 and Algebra's lecture 01 overlap; every other choice is free of a Clash. */
export const CATALOG = {
  schemaVersion: 1,
  academicYear: 2027,
  sources: [],
  offerings: [
    offering("89-110", "Invented Programming", "תכנות מומצא", "fall", [
      group("הרצאה", "01", meeting("fall", "sunday", "10:00", "12:00")),
      group("הרצאה", "02", meeting("fall", "monday", "10:00", "12:00")),
      group("תרגיל", "01", meeting("fall", "tuesday", "12:00", "14:00")),
    ]),
    offering("89-120", "Invented Algebra", "אלגברה מומצאת", "fall", [
      group("הרצאה", "01", meeting("fall", "sunday", "11:00", "13:00")),
      group("הרצאה", "02", meeting("fall", "thursday", "10:00", "12:00")),
    ]),
    offering("89-111", "Invented Structures", "מבנים מומצאים", "spring", [
      group("הרצאה", "01", meeting("spring", "sunday", "10:00", "12:00")),
    ]),
  ],
};

/** The name a student's Program refers to it by: its file name in `requirements/`. */
export const REQUIREMENTS_NAME = "invented-2027";

export const REQUIREMENTS = {
  schemaVersion: 1,
  program: { id: "invented", name: { he: "תוכנית מומצאת", en: "Invented Program" } },
  cohorts: [{ academicYear: 2027, semester: "fall" }],
  courses: [
    { number: "89-110", credits: 5, offeringPattern: "fall" },
    { number: "89-111", credits: 5, offeringPattern: "spring" },
    { number: "89-120", credits: 4, prerequisites: { kind: "passed", course: "89-110", minGrade: 70 } },
  ],
  requirements: [
    { id: "first", kind: "course", course: "89-110", name: { he: "דרישה ראשונה", en: "First requirement" } },
    { id: "second", kind: "course", course: "89-111", name: { he: "דרישה שנייה", en: "Second requirement" } },
  ],
  suggestedLayout: [
    { studyYear: 1, semester: "fall", courses: ["89-110"] },
    { studyYear: 1, semester: "spring", courses: ["89-111"] },
  ],
};

const FALL = "סמסטר א'";

/** A row of a crawl of Shoham, and the page of its own that gives its Course's English name. */
const row = (code: string, name: string, nameEnglish: string, kind: string, group: string, semester: string, day: string, hours: string) => ({
  row: { code, name, group, teachers: "", kind, semester, day, hours, lid: `invented-${code}-${kind}-${group}` },
  page: { name_en: nameEnglish, points: "2.00" },
});

/**
 * Invented Workshop has two Offerings in the Fall, a Fall one and a Year-long one. One combination
 * of Groups has no Clash, and it needs the Year-long one: Algebra's lecture, Programming's 01 and
 * the Workshop's 01 all meet on Sunday at eleven.
 */
const ROWS = [
  row("89110", "תכנות מומצא", "Invented Programming", "הרצאה", "01", FALL, "א'", "10:00 - 12:00"),
  row("89110", "תכנות מומצא", "Invented Programming", "הרצאה", "02", FALL, "ב'", "10:00 - 12:00"),
  row("89110", "תכנות מומצא", "Invented Programming", "תרגיל", "01", FALL, "ג'", "12:00 - 14:00"),
  row("89120", "אלגברה מומצאת", "Invented Algebra", "הרצאה", "01", FALL, "א'", "11:00 - 13:00"),
  row("89140", "סדנה מומצאת", "Invented Workshop", "סדנה", "01", FALL, "א'", "11:00 - 12:00"),
  row("89140", "סדנה מומצאת", "Invented Workshop", "סדנה", "02", `${FALL}\nסמסטר ב'`, "ד'", "10:00 - 12:00"),
];

export const CRAWL = {
  meta: { label: "2027-invented", scraped_at: "2026-10-01T10:00:00.000Z" },
  rows: ROWS.map(({ row }) => row),
  sections: Object.fromEntries(ROWS.map(({ row, page }) => [row.lid, page])),
  details: {
    [`89110|${FALL}`]: { terms: [{ type: "מועד א'", date: "02/02/2027", hour: "09:00" }, { type: "מועד ב'", date: "02/03/2027", hour: "09:00" }] },
    [`89120|${FALL}`]: { terms: [{ type: "מועד א'", date: "11/02/2027", hour: "13:00" }] },
  },
};

/** The core takes Programming or Algebra, and the electives only what of those two the core can spare (#457). */
export const FIRST_USE_REQUIREMENTS = {
  ...REQUIREMENTS,
  courses: ["89-110", "89-120", "89-140"].map((number) => ({ number, credits: 5 })),
  pools: [{ id: "both", kind: "list", courses: ["89-110", "89-120"] }],
  requirements: [
    { id: "core", kind: "credits", min: 5, pool: "both", name: { he: "ליבה מומצאת", en: "Invented core" } },
    { id: "electives", kind: "credits", min: 5, pool: "both", surplusOf: ["core"], name: { he: "בחירה מומצאת", en: "Invented electives" } },
    { id: "workshop", kind: "course", course: "89-140", name: { he: "דרישת סדנה", en: "Workshop requirement" } },
  ],
  suggestedLayout: [{ studyYear: 1, semester: "fall", courses: ["89-110", "89-140"] }],
};
