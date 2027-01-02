import {
  generateCandidates,
  generatedVariantName,
  generateVariant,
  generateYears,
  isSameOffering,
  missingGroups,
  recordPicks,
  timetableAt,
  trayEntries,
  variantAt,
  variantPosition,
  type Candidate,
  type Generated,
  type GeneratorKey,
  type GeneratorCourse,
  type GeneratorLimits,
  type GeneratorWeek,
  type Group,
  type GroupChoice,
  type GroupPick,
  type LeftOutCourse,
  type Offering,
  type Semester,
  type State,
  type StateFileVersion,
  type StateFileWarning,
  type VariantRef,
} from "@biu-cs-planner/core";
import { readStateFile, type EditRefusal } from "./edit.ts";
import {
  DEFAULT_STATE_FILE,
  editTimetable,
  variantEditedIn,
  variantShownIn,
  type PickOptions,
  type TimetableRef,
  type TimetableResult,
} from "./picks.ts";
import { listOfferings, type CatalogRefused, type QueryWarning } from "./queries.ts";
import type { VariantNotFound } from "./registration.ts";
import type { Workspace } from "./workspace.ts";

/**
 * The Generator's use cases (#444): the ranked candidates for one Variant's Tray, computed on every
 * read and never stored, the edit that makes a new Variant of one of them, and the edit that fills
 * in the Variant they were found for (#583). On a Fall or a Spring Timetable the candidates can be for
 * both Semesters of the year, and a new Variant is then made in each (#584).
 */

/** How long one read may search. The server answers nothing else meanwhile, so it is kept short. */
const GENERATOR_LIMITS = { maxIterations: 100_000, maxMillis: 500 } as const;

/**
 * What to suggest: the rest of a Variant beside its Picks (#583), a whole new week, or a whole new week for
 * Fall and for Spring (#584).
 */
export type Suggest = "fill" | "new" | "year";

/** The Semester a year is suggested with. Summer has none, and is suggested for alone. */
const OTHER: Partial<Record<Semester, Semester>> = { fall: "spring", spring: "fall" };

/** Those of one Semester: none when there is no Catalog, as when it has none. */
const inSemester = <Given extends { semesters: readonly Semester[] }>(
  offerings: readonly Given[] | undefined,
  semester: Semester,
): Given[] => offerings?.filter((offering) => offering.semesters.includes(semester)) ?? [];

/** The Courses of a Variant's Tray as the Generator takes them. */
function coursesOf(state: State, shown: VariantRef, offerings: readonly Offering[]): GeneratorCourse[] {
  const picks = variantAt(state, shown)?.picks ?? [];
  return trayEntries(state, shown, offerings).map(({ courseNumber }) => ({
    courseNumber,
    offerings: offerings.filter((offering) => offering.courseNumber === courseNumber),
    picks: picks.filter((pick) => pick.courseNumber === courseNumber),
  }));
}

/** A candidate, and what it chooses in the other Semester when it is for a year: its numbers are then of both weeks. */
export type ServedCandidate = Candidate & { other?: GroupChoice[] };

/** The Semester the one asked about is suggested with. */
export type OtherSemester = {
  semester: Semester;
  /** Its primary Variant, whose Tray is searched. */
  variantName: string;
  trayCourses: number;
  leftOut: LeftOutCourse[];
  /** Its Offerings of the Courses of either Tray, to name and draw what is chosen there. */
  offerings: Offering[];
};

export type CandidatesResult =
  | (Omit<Generated, "candidates"> & {
      kind: "served";
      candidates: ServedCandidate[];
      /** There when the candidates are for both Semesters. While one of them has nothing to choose, they are for the other alone. */
      other?: OtherSemester;
      /** The Variant whose Tray this is about, named as the Timetable read names it. */
      variantName: string;
      variantPosition: number | undefined;
      /** How many Courses the Tray holds, those left out included: none is not the same as none to combine. */
      trayCourses: number;
      /** Whether the Variant has a Pick and still misses one that can be had, so filling in is a choice. */
      canFill: boolean;
      /** Whether that is what this is: each candidate is only what the Variant misses. */
      filling: boolean;
      version: StateFileVersion | undefined;
      /** About the State File; `catalogWarnings` and `catalogRefused` are about the Catalog, as `readExams` has them. */
      warnings: StateFileWarning[];
      catalogWarnings: QueryWarning[];
      catalogRefused: CatalogRefused | null;
    })
  | { kind: "refused"; reason: EditRefusal; warnings: StateFileWarning[] };

/**
 * The candidates for the Tray of the Variant `at` names, ranked by the keys in `order`. Writes nothing.
 * They fill in the Variant where that can be done, unless a whole new week is what was asked for.
 */
export async function readCandidates(
  workspace: Workspace,
  at: TimetableRef,
  { order, suggest }: { order?: readonly GeneratorKey[] | undefined; suggest?: Suggest | undefined } = {},
): Promise<CandidatesResult> {
  const loaded = await readStateFile(workspace, at.stateFile ?? DEFAULT_STATE_FILE);
  if ("refused" in loaded) return { kind: "refused", reason: loaded.refused, warnings: loaded.warnings };

  const { state } = loaded;
  const shown = variantShownIn(state, at);
  const catalog = await listOfferings(workspace, { academicYear: at.academicYear });
  const ofYear = catalog.kind === "read" ? catalog.offerings : undefined;
  const courses = coursesOf(state, shown, inSemester(ofYear, at.semester));
  const canFill = courses.some(({ picks }) => picks.length > 0) && missingGroups(courses).length > 0;
  const other = suggest === "year" ? OTHER[at.semester] : undefined;
  const filling = canFill && suggest !== "new" && other === undefined;
  const limits = { ...GENERATOR_LIMITS, now: () => Date.now() };
  return {
    kind: "served",
    variantName: shown.variant,
    variantPosition: shown.position,
    trayCourses: courses.length,
    canFill,
    filling,
    ...(other === undefined
      ? generateCandidates({
          semester: at.semester,
          courses,
          keepPicks: filling,
          blockedTimes: timetableAt(state, at)?.blockedTimes ?? [],
          order,
          limits,
        })
      : yearOf(state, shown, other, ofYear, { order, limits })),
    version: loaded.version,
    warnings: loaded.warnings,
    catalogWarnings: catalog.kind === "read" ? catalog.warnings : [],
    catalogRefused: catalog.kind === "refused" ? catalog : null,
  };
}

/** The candidates for the Variant shown and the primary one of the other Semester together (#584). */
function yearOf(
  state: State,
  shown: VariantRef,
  other: Semester,
  offerings: readonly Offering[] | undefined,
  search: { order: readonly GeneratorKey[] | undefined; limits: GeneratorLimits },
) {
  const primary = variantShownIn(state, { academicYear: shown.academicYear, semester: other });
  const weekOf = (at: VariantRef): GeneratorWeek => ({
    semester: at.semester,
    courses: coursesOf(state, at, offerings ?? []),
    blockedTimes: timetableAt(state, at)?.blockedTimes ?? [],
  });
  const weeks = [weekOf(shown), weekOf(primary)] as const;
  const aloneIn = ({ semester, courses, blockedTimes }: GeneratorWeek) =>
    generateCandidates({
      semester,
      courses: courses.map((course) => ({ ...course, offerings: inSemester(course.offerings, semester) })),
      blockedTimes,
      ...search,
    });
  const nothingIn = weeks.map(({ semester, courses }) =>
    courses.every(({ offerings: of }) => of.every((each) => !each.semesters.includes(semester) || each.groups.length === 0)),
  );

  let found: Pick<Generated, "stopped"> & { candidates: ServedCandidate[] };
  let leftOut: [LeftOutCourse[], LeftOutCourse[]];
  if (nothingIn.includes(true)) {
    // a Semester with nothing to choose has no candidate of its own, and says what it leaves out
    const [here, there] = [aloneIn(weeks[0]), aloneIn(weeks[1])];
    leftOut = [here.leftOut, there.leftOut];
    found = nothingIn[0]
      ? { ...there, candidates: there.candidates.map((week) => ({ ...week, choices: [], other: week.choices })) }
      : here;
  } else {
    const years = generateYears({ weeks, ...search });
    leftOut = years.leftOut;
    found = {
      ...years,
      candidates: years.candidates.map(({ weeks: [here, there], ...year }) => ({
        ...year,
        choices: here.choices,
        other: there.choices,
      })),
    };
  }
  const inTrays = new Set(weeks.flatMap(({ courses }) => courses.map(({ courseNumber }) => courseNumber)));
  return {
    candidates: found.candidates,
    stopped: found.stopped,
    leftOut: leftOut[0],
    other: {
      semester: other,
      variantName: primary.variant,
      trayCourses: weeks[1].courses.length,
      leftOut: leftOut[1],
      offerings: inSemester(offerings, other).filter(({ courseNumber }) => inTrays.has(courseNumber)),
    },
  };
}

export type GenerateVariantResult =
  | TimetableResult
  /** The Catalog does not hold a Group chosen, or could not be read to say; nothing was written. */
  | { kind: "group-not-in-catalog"; version: StateFileVersion | undefined; warnings: StateFileWarning[] }
  | VariantNotFound;

/** The Offerings as far as a choice is looked up in them. */
type Choosable = Pick<Offering, "courseNumber" | "semesters" | "groups">;

/**
 * The choices as Picks, or `undefined` when one of them cannot be had. One Offering has to hold every
 * choice of a Course, the one the choices name when they name one (#450). Each Pick says that Offering (#591),
 * and its snapshot is of the Meetings that Offering's Group has now.
 */
function picksOf(offerings: readonly Choosable[], choices: readonly GroupChoice[]): GroupPick[] | undefined {
  const groupOf = ({ groups, semesters }: Choosable, choice: GroupChoice): Group | undefined =>
    choice.semesters === undefined || isSameOffering(choice.semesters, semesters)
      ? groups.find((held) => held.lessonType === choice.lessonType && held.number === choice.groupNumber)
      : undefined;
  const picks = choices.flatMap((choice): GroupPick[] => {
    const { courseNumber, lessonType, groupNumber } = choice;
    const ofCourse = choices.filter((other) => other.courseNumber === courseNumber);
    const offering = offerings.find(
      (held) => held.courseNumber === courseNumber && ofCourse.every((other) => groupOf(held, other) !== undefined),
    );
    const group = offering && groupOf(offering, choice);
    if (offering === undefined || group === undefined) return [];
    return [{ courseNumber, lessonType, groupNumber, semesters: offering.semesters, meetings: group.meetings }];
  });
  return picks.length === choices.length ? picks : undefined;
}

/**
 * Makes a new Variant of one candidate, for the Variant `at` names: one save and one undo step.
 *
 * Every choice is looked up in the Catalog as it is now, which is also where each Pick's snapshot of
 * its Group's Meetings comes from — the request names Groups and says nothing about when they meet.
 * Whether they still make a clash-free week is not a condition: a Clash is a Warning in the answer.
 *
 * With choices for the other Semester of a year (#584), a Variant is made there too, beside its primary one,
 * in the same save. With choices for only one of the two Semesters, only that one gets a Variant.
 */
export async function generateVariantOf(
  workspace: Workspace,
  at: TimetableRef,
  { choices, other = [] }: { choices: readonly GroupChoice[]; other?: readonly GroupChoice[] | undefined },
  /** What the new Variant's name says of it, in the page's language (`generatedVariantName`). */
  word: string,
  options: PickOptions,
): Promise<GenerateVariantResult> {
  const catalog = await listOfferings(workspace, { academicYear: at.academicYear });
  const offerings = catalog.kind === "read" ? catalog.offerings : undefined;
  const elsewhere = OTHER[at.semester];
  let refusal: "group-not-in-catalog" | "variant-not-found" | undefined;
  let made: { variant: string; position: number | undefined } | undefined;
  const result = await editTimetable(
    workspace,
    at,
    {
      label: "generate-variant",
      apply: (state) => {
        const source = variantEditedIn(state, at);
        // a Timetable with no Variant shows one no file holds yet; any other missing one is gone
        if (variantAt(state, source) === undefined && (timetableAt(state, at)?.variants.length ?? 0) > 0) {
          refusal = "variant-not-found";
          return state;
        }
        const picks = picksOf(inSemester(offerings, at.semester), choices);
        const otherPicks = elsewhere === undefined ? [] : picksOf(inSemester(offerings, elsewhere), other);
        if (picks === undefined || otherPicks === undefined) {
          refusal = "group-not-in-catalog";
          return state;
        }
        let next = state;
        if (otherPicks.length > 0) {
          const primary = variantShownIn(state, { academicYear: at.academicYear, semester: elsewhere! });
          next = generateVariant(next, primary, generatedVariantName(next, primary, word), otherPicks);
        }
        if (picks.length === 0) return next;
        const name = generatedVariantName(next, source, word);
        next = generateVariant(next, source, name, picks);
        // right after its source, which is what reaches it should its name be shared (#322)
        made = { variant: name, position: (variantPosition(next, source) ?? 0) + 1 };
        return next;
      },
    },
    options,
    () => ({ ...at, ...made }),
  );

  if (refusal !== undefined && result.kind !== "refused") {
    return { kind: refusal, version: result.version, warnings: result.warnings };
  }
  return result;
}

/**
 * Fills in the Variant `at` names with one candidate (#583): one save and one undo step, and no Pick
 * but one that is no longer offered is replaced. A choice is taken only where the Variant misses a Pick
 * by the Catalog as it is now, and is looked up there as `generateVariantOf` does.
 */
export async function fillVariantWith(
  workspace: Workspace,
  at: TimetableRef,
  choices: readonly GroupChoice[],
  options: PickOptions,
): Promise<GenerateVariantResult> {
  const catalog = await listOfferings(workspace, { academicYear: at.academicYear, semester: at.semester });
  const offerings = (catalog.kind === "read" ? catalog.offerings : undefined) ?? [];
  let refusal: "group-not-in-catalog" | "variant-not-found" | undefined;
  const result = await editTimetable(
    workspace,
    at,
    {
      label: "fill-variant",
      apply: (state) => {
        const filled = variantEditedIn(state, at);
        const picks = picksOf(missingGroups(coursesOf(state, filled, offerings)), choices);
        if (variantAt(state, filled) === undefined) refusal = "variant-not-found";
        else if (picks === undefined) refusal = "group-not-in-catalog";
        else return recordPicks(state, filled, picks);
        return state;
      },
    },
    options,
  );
  return refusal === undefined || result.kind === "refused"
    ? result
    : { kind: refusal, version: result.version, warnings: result.warnings };
}
