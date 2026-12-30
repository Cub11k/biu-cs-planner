/**
 * The Plan screen's columns (#292), derived and never stored: the Semesters from the student's
 * Cohort onward, grouped by year, and which of the served totals a column shows. Pure, so the rules are
 * tested without a browser.
 */
import type { Attempt, Grade, Semester, SemesterAt, SemesterCredits } from "./plan.ts";

export const SEMESTERS: readonly Semester[] = ["fall", "spring", "summer"];

/** How many study years the columns cover from the Cohort at least: a standard BIU CS degree. */
export const STANDARD_DEGREE_YEARS = 3;

/** Where a Semester falls in time: a larger number is later (`GLOSSARY.md`, Academic Year). */
export const semesterIndex = (at: SemesterAt): number => at.academicYear * 3 + SEMESTERS.indexOf(at.semester);

const fromIndex = (index: number): SemesterAt => ({
  academicYear: Math.floor(index / 3),
  semester: SEMESTERS[index % 3]!,
});

/**
 * One group of the Plan's columns, an Academic Year or a study year, and the Semesters of it shown:
 * one after another in time, from the first one's in `academicYear`.
 */
export type PlanYear = {
  academicYear: number;
  semesters: Semester[];
  /** Which study year it is, where the columns are grouped by them. */
  studyYear?: number;
};

/** Each Semester of a group with its own Academic Year, since a study year can span two. */
export function semestersOf({ academicYear, semesters }: PlanYear): SemesterAt[] {
  return semesters.map((_, after) => fromIndex(semesterIndex({ academicYear, semester: semesters[0]! }) + after));
}

export type ColumnsInput = {
  cohort: SemesterAt | null | undefined;
  attempts: readonly Pick<Attempt, "academicYear" | "semester">[];
  /** The Academic Year the columns start in when there is neither a Cohort nor an Attempt. */
  thisYear: number;
  /** How many study years from the Cohort are shown however few Attempts there are. */
  degreeYears?: number;
  /** Years the student asked for beyond those. */
  extraYears?: number;
};

/**
 * The Semesters shown: from the Cohort's — or an earlier Attempt's, an exemption from before the
 * student started, so no Attempt is ever off the screen — to the later of the last Attempt and the
 * end of a standard degree counted from the Cohort, plus any years the student added.
 *
 * A study year begins at the Cohort's own Semester (`core`'s `studyPointAt`). A Fall Cohort's is an
 * Academic Year. Any other's spans two, so from the Cohort on the columns are grouped by study year
 * (#553): Spring 2027 stands with Fall 2028. What is before the Cohort is in no study year, and stays
 * grouped by Academic Year.
 */
export function planYears({
  cohort,
  attempts,
  thisYear,
  degreeYears = STANDARD_DEGREE_YEARS,
  extraYears = 0,
}: ColumnsInput): PlanYear[] {
  const indices = attempts.map(semesterIndex);
  const anchor = cohort ?? (indices.length === 0 ? { academicYear: thisYear, semester: "fall" as const } : undefined);
  const first = Math.min(...indices, ...(anchor === undefined ? [] : [semesterIndex(anchor)]));
  if (cohort != null && cohort.semester !== "fall") {
    const began = semesterIndex(cohort);
    const count = Math.max(degreeYears, ...indices.map((index) => Math.floor((index - began) / 3) + 1)) + extraYears;
    const studyYears = Array.from({ length: count }, (_, before): PlanYear => ({
      academicYear: cohort.academicYear + before,
      semesters: [0, 1, 2].map((after) => fromIndex(began + after).semester),
      studyYear: before + 1,
    }));
    return [...academicYears(first, began), ...studyYears];
  }
  const from = anchor ?? fromIndex(first);
  const degreeEnd = from.academicYear + degreeYears - 1 + (from.semester === "fall" ? 0 : 1);
  const lastYear = Math.max(degreeEnd, ...attempts.map((attempt) => attempt.academicYear)) + extraYears;
  return academicYears(first, semesterIndex({ academicYear: lastYear + 1, semester: "fall" }));
}

/** The Semesters from `first` up to but not including `end`, by Academic Year. */
function academicYears(first: number, end: number): PlanYear[] {
  const years: PlanYear[] = [];
  for (let { academicYear } = fromIndex(first); Math.max(first, academicYear * 3) < end; academicYear++) {
    const shown = (semester: Semester): boolean => {
      const index = semesterIndex({ academicYear, semester });
      return index >= first && index < end;
    };
    years.push({ academicYear, semesters: SEMESTERS.filter(shown) });
  }
  return years;
}

/**
 * What one Semester adds up to, read off the totals the Plan answer carries (`core`'s
 * `semesterCredits`, #352) — the very numbers the credit-load check judges, a Year-long Course
 * halved and Equivalences applied. Nothing is added up here: a Semester the answer does not list
 * holds no counted Attempt, so it adds up to nothing.
 */
export function columnCredits(
  totals: readonly SemesterCredits[],
  at: SemesterAt,
): { credits: number; unknown: number } {
  const held = totals.find((total) => total.academicYear === at.academicYear && total.semester === at.semester);
  return held === undefined ? { credits: 0, unknown: 0 } : { credits: held.credits, unknown: held.unknown };
}

/**
 * Where a retake goes by default: the next Fall or Spring after the try it repeats. A Summer is
 * never chosen for the student; the retake can be moved there like any card.
 */
export function retakeSemester(after: SemesterAt): SemesterAt {
  let index = semesterIndex(after) + 1;
  while (fromIndex(index).semester === "summer") index += 1;
  return fromIndex(index);
}

/**
 * A grade as typed: a number is a numeric grade, one of the words for a pass or a fail is a
 * pass/fail grade, nothing at all clears it (`null`), and anything else is not a grade
 * (`undefined`). The words are the translation table's, in either language.
 */
export function gradeOf(
  text: string,
  words: { pass: readonly string[]; fail: readonly string[] },
): Grade | null | undefined {
  const typed = text.trim();
  if (typed === "") return null;
  const folded = typed.toLocaleLowerCase();
  if (words.pass.some((word) => word.toLocaleLowerCase() === folded)) return { kind: "pass-fail", passed: true };
  if (words.fail.some((word) => word.toLocaleLowerCase() === folded)) return { kind: "pass-fail", passed: false };
  const value = Number(typed);
  return Number.isFinite(value) ? { kind: "numeric", value } : undefined;
}
