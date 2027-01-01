import type { Semester } from "../catalog/schema.ts";
import { changesAmong } from "../state/pickChanges.ts";
import type { PickSlot } from "../state/picks.ts";
import type { GroupPick } from "../state/schema.ts";
import { isOffered, offeringFor } from "../state/tray.ts";
import type { WeeklySpan } from "../timetable/clashes.ts";
import {
  budgetOf,
  byDay,
  choiceOf,
  clashes,
  DEFAULT_GENERATOR_ORDER,
  DEFAULT_TOP,
  insertRanked,
  readAsItself,
  search,
  slotsOf,
  totalsOf,
  type Candidate,
  type Choice,
  type GeneratorCourse,
  type GeneratorKey,
  type GeneratorLimits,
  type GeneratorOffering,
  type LeftOutCourse,
  type Way,
} from "./week.ts";

/**
 * The Generator (GLOSSARY.md): the clash-free Group combinations of one Tray, best first.
 *
 * A candidate is one Group for every Lesson Type of every Tray Course whose Offering is known. The
 * search is depth first over those Lesson Types and leaves a branch when a Lesson Type has no Group free of a Clash. A Course with
 * several Offerings in the Semester is tried through each, all its Groups from one of them (#450).
 *
 * **Ranked by a default order**: fewer minutes inside a Blocked Time, then more free days, then
 * fewer gap minutes, then a later earliest start. The student may have the four compared in any other
 * order (#582). A Blocked Time is ranked against and never a reason to drop a candidate. **Exam spacing
 * is not a key**: Exams belong to a Course and not to a Group, so every candidate over one Tray has the
 * same spacing. What is shared with the search of a year is in `./week.ts`.
 *
 * **Filling in** (#583) keeps the Picks of the Variant and searches only the Lesson Types that have
 * none, beside them. A Pick whose Group is gone leaves its Lesson Type missing, as in the Tray, and stays
 * only where nothing can take its place; one that has moved stays at the times it stored, and nothing
 * chosen Clashes with it at those or at its new ones.
 *
 * **Limits.** `core` reads no clock of its own, so the time limit is measured by the `now` it is
 * handed, as the solver's is (`../requirements/solve.ts`). ADR-0012 is the other clock: how the
 * `hh:mm` strings are read, through `../clock.ts`.
 *
 * shortcut: a stopped search has varied the last Lesson Types most and the first ones least, so its
 * best may not be the best there is. Six Courses of ten combinations each already reach a limit;
 * skipping branches that cannot beat the list by Blocked Times or free days was measured and did not help.
 *
 * shortcut: a Pick does not say which Offering it is of, so a combination the Tray would read as an
 * earlier Offering with more Lesson Types is not a candidate; lift that if Picks ever name their Offering.
 */

export type GeneratorInput = {
  /** A Year-long Group's Meetings in the other Semester are neither ranked nor Clashed with. */
  semester: Semester;
  courses: readonly GeneratorCourse[];
  blockedTimes: readonly WeeklySpan[];
  limits: GeneratorLimits;
  /** The keys in the order they are compared; `DEFAULT_GENERATOR_ORDER` unless said. */
  order?: readonly GeneratorKey[] | undefined;
  /** Whether the Picks are kept and only the rest is searched for (#583); a whole new week unless said. */
  keepPicks?: boolean | undefined;
  /** How many candidates come back at most. */
  top?: number;
};

export type Generated = {
  /** Best first; ties stay in the order they were found, which the input alone decides. */
  candidates: Candidate[];
  leftOut: LeftOutCourse[];
  /** Whether a combination was passed over because the Tray would read it as another Offering (#471). */
  passedOver: boolean;
  /** The limit that stopped the search, or `null` when every combination was considered. */
  stopped: "iterations" | "time" | null;
};

/** The Offerings a Course is searched through, each with the Groups to choose from, and the Picks that stay. */
type Searched = { from: GeneratorOffering[]; kept: readonly GroupPick[]; settled: boolean };

function searched({ courseNumber, offerings, picks }: GeneratorCourse, keepPicks: boolean): Searched {
  const first = offeringFor(offerings, courseNumber, picks);
  const inOrder = [...offerings].sort((a, b) => Number(b === first) - Number(a === first));
  const listing = (from: GeneratorOffering[]) => from.filter((offering) => offering.groups.length > 0);
  if (!keepPicks) return { from: listing(inOrder), kept: [], settled: false };

  const offered = picks.filter((pick) => isOffered(offerings, pick));
  if (first !== undefined && offered.length > 0) {
    // the Picks say which Offering it is, and only their Lesson Types are not missing
    const groups = first.groups.filter((group) => !offered.some((pick) => pick.lessonType === group.lessonType));
    const replaced = (pick: GroupPick) => groups.some((group) => group.lessonType === pick.lessonType);
    return { from: listing([{ ...first, groups }]), kept: picks.filter((pick) => !replaced(pick)), settled: true };
  }
  // no Pick says which, so any Offering in which as many as can be are replaced
  const replacedBy = (offering: GeneratorOffering) =>
    picks.filter((pick) => offering.groups.some((group) => group.lessonType === pick.lessonType));
  const most = inOrder.map(replacedBy).reduce<GroupPick[]>((a, b) => (b.length > a.length ? b : a), []);
  return {
    from: listing(inOrder.filter((offering) => most.every((pick) => replacedBy(offering).includes(pick)))),
    kept: picks.filter((pick) => !most.includes(pick)),
    settled: false,
  };
}

/** The Groups that filling in may choose from, by Offering: none when the Variant misses nothing that can be had. */
export const missingGroups = (courses: readonly GeneratorCourse[]): GeneratorOffering[] =>
  courses.flatMap((course) => searched(course, true).from);

export function generateCandidates(input: GeneratorInput): Generated {
  const { semester, keepPicks = false, top = DEFAULT_TOP, order: keys = DEFAULT_GENERATOR_ORDER } = input;
  const budget = budgetOf(input.limits);
  const clash = clashes();

  /** The Picks kept, as they are on the week. */
  const kept: Choice[] = [];
  /** Where those of them that have moved meet now, which nothing chosen may Clash with either. */
  const moved: Choice[] = [];
  const leftOut: LeftOutCourse[] = [];
  /** One entry per Course: each of the Offerings it is searched through. */
  const courses: Way<Choice>[][] = [];
  for (const course of input.courses) {
    const { courseNumber, offerings, picks } = course;
    const { from, kept: staying, settled } = searched(course, keepPicks);
    const asChoice = ({ lessonType, groupNumber }: PickSlot & { groupNumber: string }, meetings: GroupPick["meetings"]) =>
      choiceOf({ courseNumber, lessonType, groupNumber }, meetings, semester);
    kept.push(...staying.map((pick) => asChoice(pick, pick.meetings)));
    if (keepPicks) {
      moved.push(
        ...changesAmong(picks, { semester }, offerings).flatMap((change) =>
          change.kind === "moved" ? [asChoice(change, change.after)] : [],
        ),
      );
    }
    if (from.length === 0) {
      if (staying.length === 0) leftOut.push({ courseNumber, why: offerings.length === 0 ? "no-offering" : "no-groups" });
      continue;
    }
    courses.push(
      from.map((offering) => {
        // named by its Semesters when the Course has several Offerings here (#450)
        const of = offerings.length > 1 ? { semesters: offering.semesters } : {};
        const slots = slotsOf(offering, ({ lessonType, number, meetings }) =>
          choiceOf({ courseNumber, lessonType, groupNumber: number, ...of }, meetings, semester),
        );
        return {
          slots,
          // a Group more of the Offering the Picks are of leaves it the one they are of
          readAsItself: (chosen) => settled || readAsItself(offerings, courseNumber, chosen, slots.length),
        };
      }),
    );
  }

  const beside = [...kept, ...moved];
  const free = courses.map((ways) =>
    ways.map(({ slots, ...way }) => ({
      ...way,
      slots: slots.map((slot) => slot.filter((group) => !beside.some((held) => clash(held, group)))),
    })),
  );
  const blocked = byDay(input.blockedTimes.filter((span) => span.semester === semester));
  const candidates: Candidate[] = [];
  // with nothing to choose there is no candidate, rather than one that chooses nothing
  const { passedOver } =
    courses.length === 0
      ? { passedOver: false }
      : search(free, clash, budget.spend, (chosen) => {
          const choices = chosen.map(({ named }) => named);
          insertRanked(candidates, { choices, ...totalsOf([...kept, ...chosen], blocked) }, keys, top);
        });

  return { candidates, leftOut, passedOver, stopped: budget.stopped() };
}
