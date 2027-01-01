import {
  generateCandidates,
  generatedVariantName,
  generateVariant,
  missingGroups,
  recordPicks,
  timetableAt,
  trayEntries,
  variantAt,
  variantPosition,
  type Generated,
  type GeneratorKey,
  type GeneratorCourse,
  type Group,
  type GroupChoice,
  type GroupPick,
  type Offering,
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
 * in the Variant they were found for (#583).
 */

/** How long one read may search. The server answers nothing else meanwhile, so it is kept short. */
const GENERATOR_LIMITS = { maxIterations: 100_000, maxMillis: 500 } as const;

/** What to suggest: the rest of a Variant beside its Picks (#583), or a whole new week. */
export type Suggest = "fill" | "new";

/** The Courses of a Variant's Tray as the Generator takes them. */
function coursesOf(state: State, shown: VariantRef, offerings: readonly Offering[] | undefined): GeneratorCourse[] {
  const picks = variantAt(state, shown)?.picks ?? [];
  return trayEntries(state, shown, offerings).map(({ courseNumber }) => ({
    courseNumber,
    offerings: offerings?.filter((offering) => offering.courseNumber === courseNumber) ?? [],
    picks: picks.filter((pick) => pick.courseNumber === courseNumber),
  }));
}

export type CandidatesResult =
  | (Generated & {
      kind: "served";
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
  const catalog = await listOfferings(workspace, { academicYear: at.academicYear, semester: at.semester });
  const offerings = catalog.kind === "read" ? catalog.offerings : undefined;
  const courses = coursesOf(state, shown, offerings);
  const canFill = courses.some(({ picks }) => picks.length > 0) && missingGroups(courses).length > 0;
  const filling = canFill && suggest !== "new";
  return {
    kind: "served",
    variantName: shown.variant,
    variantPosition: shown.position,
    trayCourses: courses.length,
    canFill,
    filling,
    ...generateCandidates({
      semester: at.semester,
      courses,
      keepPicks: filling,
      blockedTimes: timetableAt(state, at)?.blockedTimes ?? [],
      order,
      limits: { ...GENERATOR_LIMITS, now: () => Date.now() },
    }),
    version: loaded.version,
    warnings: loaded.warnings,
    catalogWarnings: catalog.kind === "read" ? catalog.warnings : [],
    catalogRefused: catalog.kind === "refused" ? catalog : null,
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
 * choice of a Course, the one the choices name when they name one (#450), and each Pick's snapshot is of
 * the Meetings that Offering's Group has now.
 */
function picksOf(offerings: readonly Choosable[], choices: readonly GroupChoice[]): GroupPick[] | undefined {
  const groupOf = ({ groups, semesters }: Choosable, choice: GroupChoice): Group | undefined =>
    choice.semesters === undefined || choice.semesters.join() === semesters.join()
      ? groups.find((held) => held.lessonType === choice.lessonType && held.number === choice.groupNumber)
      : undefined;
  const picks = choices.flatMap((choice): GroupPick[] => {
    const { courseNumber, lessonType, groupNumber } = choice;
    const ofCourse = choices.filter((other) => other.courseNumber === courseNumber);
    const offering = offerings.find(
      (held) => held.courseNumber === courseNumber && ofCourse.every((other) => groupOf(held, other) !== undefined),
    );
    const group = offering && groupOf(offering, choice);
    return group === undefined ? [] : [{ courseNumber, lessonType, groupNumber, meetings: group.meetings }];
  });
  return picks.length === choices.length ? picks : undefined;
}

/**
 * Makes a new Variant of one candidate, for the Variant `at` names: one save and one undo step.
 *
 * Every choice is looked up in the Catalog as it is now, which is also where each Pick's snapshot of
 * its Group's Meetings comes from — the request names Groups and says nothing about when they meet.
 * Whether they still make a clash-free week is not a condition: a Clash is a Warning in the answer.
 */
export async function generateVariantOf(
  workspace: Workspace,
  at: TimetableRef,
  choices: readonly GroupChoice[],
  /** What the new Variant's name says of it, in the page's language (`generatedVariantName`). */
  word: string,
  options: PickOptions,
): Promise<GenerateVariantResult> {
  const catalog = await listOfferings(workspace, { academicYear: at.academicYear, semester: at.semester });
  const offerings = (catalog.kind === "read" ? catalog.offerings : undefined) ?? [];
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
        const picks = picksOf(offerings, choices);
        if (picks === undefined) {
          refusal = "group-not-in-catalog";
          return state;
        }
        const name = generatedVariantName(state, source, word);
        const next = generateVariant(state, source, name, picks);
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
  const offerings = catalog.kind === "read" ? catalog.offerings : undefined;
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
