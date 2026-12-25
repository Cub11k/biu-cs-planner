import {
  checkExams,
  variantAt,
  type ExamCheck,
  type ExamSource,
  type StateFileVersion,
  type StateFileWarning,
} from "@biu-cs-planner/core";
import { readStateFile, type EditRefusal } from "./edit.ts";
import { DEFAULT_STATE_FILE, variantShownIn, type TimetableRef } from "./picks.ts";
import { listOfferings, type CatalogRefused, type QueryWarning } from "./queries.ts";
import type { Workspace } from "./workspace.ts";

/**
 * The exam period of one Semester's Variant: the sittings in date order, the Clashes among them
 * and the spacing Warnings — at the threshold **this student stored** (#164).
 *
 * `core`'s `checkExams` has taken a `spacingDays` threshold since it was written and nothing
 * passed one, so `docs/design.md`'s "adjustable in settings" was adjustable and settled nothing:
 * `examSpacingDays` was readable and writable (#115) and reached no check. This is the caller
 * that closes that, and it is the only one.
 *
 * **Why a use case of its own rather than part of `readTimetable`.** Picks carry a snapshot of
 * their Group's Meetings and nothing about Exams — an Exam belongs to the Offering and is shared
 * by all its Groups (GLOSSARY.md) — so this answer needs the Catalog as well as the State File,
 * while a Pick needs neither. Folding it into `TimetableView` would put a Catalog read behind
 * every Pick and every undo, each of which answers with that same view, and would leave every
 * write route carrying Warnings about a file it never wrote to. The Exam Timeline is a
 * view of its own beside the week (`docs/design.md`, "Exams"), and this is its own read.
 *
 * Two lists of Warnings, because they are about two files and their `kind`s overlap: a
 * `file-unreadable` is a different piece of news depending on whether the State File or the
 * Catalog is the one that could not be read, and one merged list could not say which.
 */
export type ExamsResult =
  | {
      kind: "served";
      /**
       * The Variant these Exams are the Picks of, named as `TimetableView` names it and for the
       * same reason: a page drawing the Exam Timeline beside the week has to be able to see that the two
       * are about one Variant. The Variant does not exist in the file until its first Pick, so
       * this is the name asked about rather than a name read back out of it.
       */
      variantName: string;
      exams: ExamCheck;
      /**
       * The picked Courses with no published Exams at all, by number and in the order they were picked,
       * for the screen to name (#485). Not `coursesWithUnknownExams`, which counts a Course too when only
       * one of its Offerings is unpublished: named here, it would be said to have no Exam beside its Exam.
       */
      coursesWithoutExams: string[];
      /**
       * The threshold the check above was given, which is the student's stored `examSpacingDays`.
       * It travels with the answer so that whatever draws the Exam Timeline can say what "too close" means
       * here rather than repeating a default it would be free to get wrong.
       */
      spacingDays: number;
      /** The revision of the State File the Picks and the threshold were read from. */
      version: StateFileVersion | undefined;
      /** About the State File: the Picks and the preferences. */
      warnings: StateFileWarning[];
      /** About the Catalog the Exams came from, which is a different file. */
      catalogWarnings: QueryWarning[];
      /**
       * The Workspace would not touch that Catalog: a refusal, apart from its Warnings (#149), and
       * `null` when the Catalog was read or looked for. The exam period is still served, with every
       * picked Course's Exams unknown, because the Picks are in the State File and that was read.
       */
      catalogRefused: CatalogRefused | null;
    }
  | { kind: "refused"; reason: EditRefusal; warnings: StateFileWarning[] };

/**
 * The Courses the student has picked something for, each once and in the order they were picked.
 *
 * A Course needs one Pick per Lesson Type, so a lecture and a tirgul of one Course are two Picks
 * and one exam-bearing Offering. `checkExams` tolerates the same sitting arriving twice, but
 * `coursesWithUnknownExams` counts what it is handed, so a Course whose Exams are unknown would
 * otherwise be counted once per Lesson Type.
 */
const pickedCourses = (courseNumbers: readonly string[]): string[] => [...new Set(courseNumbers)];

/**
 * What the exam check is asked about: **every** Offering the Catalog holds for a picked Course,
 * plus one unknown entry per picked Course it holds none for.
 *
 * Every Offering and not one per course number. A Catalog keys an Offering by its Course *and its
 * Semesters* (`offeringKey`, `core/src/shoham/changes.ts`), so one Academic Year can hold two for
 * the same Course — a Fall one and a Year-long one — and both answer to a Fall query
 * (`./queries.ts` filters on `semesters.includes`). Keeping one per course number would drop the
 * other's sittings silently, and `checkExams` is written for exactly this case: "Two Offerings of
 * one Course whose Exams genuinely differ both survive, because the whole sitting is the key and
 * not the course number." It drops an identical sitting arriving twice itself, and counts Courses
 * rather than entries, so handing it both costs nothing while losing one would cost an Exam.
 *
 * A Course the Catalog cannot answer for is handed in with `known: false` rather than left out,
 * and that one rule covers every way of not knowing: no Catalog imported for the year, a Catalog
 * the Workspace refused, and a Course that is not in the Catalog there is. An Offering nobody has
 * published Exams for needs nothing here — it already says so itself. Left out, those Courses
 * would simply be missing from an Exam Timeline that implied it was complete; handed in this way
 * `coursesWithUnknownExams` counts them and `coursesWithoutExams` names them, which is how the screen
 * can say the picture is partial.
 */
function sourcesFor(courseNumbers: readonly string[], offerings: readonly ExamSource[]): ExamSource[] {
  const picked = new Set(pickedCourses(courseNumbers));
  const answered = offerings.filter((offering) => picked.has(offering.courseNumber));
  const covered = new Set(answered.map((offering) => offering.courseNumber));

  return [
    ...answered,
    ...[...picked]
      .filter((courseNumber) => !covered.has(courseNumber))
      .map((courseNumber) => ({ courseNumber, exams: { known: false, sittings: [] } })),
  ];
}

/**
 * The exam period for one Variant of one Semester, checked at the student's own threshold.
 *
 * The threshold is the **stored** one and never a caller-supplied one: it is a preference, and a
 * caller that could override it would be a second opinion about a student's own setting. The
 * value is always there to pass — `settingsSchema` gives the field a non-null default — so
 * `checkExams`'s own default is not what this path relies on; that default stays for a caller
 * which has no State File to read (`core/src/timetable/exams.ts`).
 *
 * Refused only for the State File, as `readTimetable` is: the Picks and the threshold are in it,
 * so without it there is no question to answer. A Catalog that cannot be served is not a refusal
 * *of the exam period* — it is one nobody has published yet, which is a Warning and a partial
 * answer — and a Catalog the Workspace would not touch rides as `catalogRefused`, apart from the
 * Warnings (#149).
 *
 * **A Year-long Offering's sittings carry no Semester, and the Exam Timeline says so** (#214, the
 * maintainer's stopgap of 2026-10-04). A Catalog `Exam` is `{ moed, date, time }` and the Raw Crawl
 * has nothing Semester-shaped to fill one from (`docs/research/shoham-raw-shape.md`, "A sitting
 * carries no Semester"), so a Year-long Offering picked in Fall hands over its Spring sittings too.
 * The Offering's own `semesters` travels into `checkExams`, which marks those sittings `yearLong`:
 * the Exam Timeline lists them as Year-long with no Semester recorded, and the spacing check leaves them out,
 * so no Warning is raised across the boundary between two exam periods. Narrowing them to one
 * Semester is still open: a date-to-Semester calendar the app does not have, or the Shoham Importer
 * recording a sitting's Semester, which is a Catalog schema change (ADR-0006, ADR-0010).
 */
export async function readExams(workspace: Workspace, at: TimetableRef): Promise<ExamsResult> {
  const loaded = await readStateFile(workspace, at.stateFile ?? DEFAULT_STATE_FILE);
  if ("refused" in loaded) {
    return { kind: "refused", reason: loaded.refused, warnings: loaded.warnings };
  }

  // The same Variant the week is read from, through the same function, so the Exam Timeline and the grid
  // beside it cannot come to be about two different Variants (`./picks.ts`).
  const where = variantShownIn(loaded.state, at);
  const variant = variantAt(loaded.state, where);
  const courseNumbers = (variant?.picks ?? []).map((pick) => pick.courseNumber);

  const catalog = await listOfferings(workspace, {
    academicYear: at.academicYear,
    semester: at.semester,
  });

  const spacingDays = loaded.state.settings.examSpacingDays;
  const sources = sourcesFor(courseNumbers, catalog.kind === "read" ? (catalog.offerings ?? []) : []);
  const published = new Set(sources.filter((source) => source.exams.known).map((source) => source.courseNumber));
  return {
    kind: "served",
    variantName: where.variant,
    exams: checkExams(sources, { spacingDays }),
    coursesWithoutExams: pickedCourses(courseNumbers).filter((courseNumber) => !published.has(courseNumber)),
    spacingDays,
    version: loaded.version,
    warnings: loaded.warnings,
    catalogWarnings: catalog.kind === "read" ? catalog.warnings : [],
    catalogRefused: catalog.kind === "refused" ? catalog : null,
  };
}
