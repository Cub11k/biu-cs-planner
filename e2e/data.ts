/**
 * The files the student has: an invented Catalog and Requirements File (ADR-0006), written as they
 * are on disk. No Course has two Offerings in one Semester; that one is #466's.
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
