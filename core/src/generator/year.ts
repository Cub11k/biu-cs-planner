import type { Semester } from "../catalog/schema.ts";
import type { WeeklySpan } from "../timetable/clashes.ts";
import {
  budgetOf,
  byDay,
  choiceOf,
  clashes,
  DEFAULT_GENERATOR_ORDER,
  DEFAULT_TOP,
  insertRanked,
  ranksBefore,
  search,
  slotsOf,
  startMinutes,
  totalsOf,
  type Candidate,
  type Choice,
  type GeneratorCourse,
  type GeneratorKey,
  type GeneratorLimits,
  type GeneratorOffering,
  type LeftOutCourse,
  type Way,
  type WeekTotals,
} from "./week.ts";

/**
 * The Generator over Fall and Spring of one Academic Year (#584): a candidate is a week for each, in
 * which a Year-long Course has one Group for both.
 *
 * **The Groups of the Year-long Courses are chosen first**, by one search, and beside each such choice
 * the two Semesters no longer touch, so each is searched by itself. A Year-long Course in only one of the
 * Trays takes its time in both weeks. Of each Semester only the weeks that can be part of one of the best
 * years are kept (`bestWeeks`), and those are paired.
 *
 * **Ranked as one week is** (`./generate.ts`), by what both weeks come to: minutes inside a Blocked Time,
 * free days and gap minutes are added up, and the start is the earlier of the two.
 *
 * **Each Semester is first searched alone**, every Year-long Group with it, and the best weeks of the two that
 * agree on those Groups are the first years listed (#593). So where both of these searches end, a stopped
 * search is no worse than two of a single week. Each has `ALONE` of the limits. It passes over what cannot
 * rank among its best, and takes one Group for all that meet at the same times, so on a Tray of real size it
 * mostly ends by itself, with the best week there is.
 *
 * **One limit for everything.** So that a stopped search has looked at both Semesters, and at more than
 * the first choice of the Year-long Groups, each part is first searched for `FIRST_TURN` combinations,
 * and those not finished are then searched again for `LONGER` times as many, and so on. What a turn does
 * again is less than a third of it.
 *
 * shortcut: a stopped search has the weakness the one of a single week has, in each of its parts. Where the
 * best weeks alone disagree on a Year-long Group there may be a better year that is easy to find, and where
 * a Semester does not end in its `ALONE` the year may be worse than two searches of a week with the whole
 * limits; passing over in every part what cannot rank would find more.
 */

export type GeneratorWeek = {
  semester: Semester;
  /** The Tray of this Semester, each Course with **every Offering of the year**: a Year-long one is told by
   *  its Semesters. They are tried in listing order, whatever is picked. */
  courses: readonly GeneratorCourse[];
  blockedTimes: readonly WeeklySpan[];
};

export type YearInput = {
  weeks: readonly [GeneratorWeek, GeneratorWeek];
  limits: GeneratorLimits;
  order?: readonly GeneratorKey[] | undefined;
  top?: number;
};

/** What both weeks come to together, and each of them, in the order they were asked for. */
export type YearCandidate = WeekTotals & { weeks: [Candidate, Candidate] };

export type GeneratedYear = {
  candidates: YearCandidate[];
  /** For each Semester, the Courses of its Tray it has nothing to choose for. */
  leftOut: [LeftOutCourse[], LeftOutCourse[]];
  stopped: "iterations" | "time" | null;
};

/** How much of the limits each Semester may take alone, before the two are searched together. */
const ALONE = 1 / 3;
const FIRST_TURN = 200;
const LONGER = 4;

/** Both Semesters of something: index 0 is the first of the weeks asked for. */
type Both<T> = [T, T];
const both = <T>(make: (which: 0 | 1) => T): Both<T> => [make(0), make(1)];

type Week = WeekTotals & { chosen: readonly Choice[] };

/** One Semester beside one choice of the Year-long Groups, and the best weeks found for it so far, those Groups in them. */
type Part = { base: Choice[]; courses: Way<Choice>[][]; weeks: Week[]; visited: number; finished: boolean };

/**
 * Collects the weeks of one Semester that can be part of one of the `top` best years. A week is not when
 * `top` others start no earlier and are no worse by the other keys: in any year it is in, each of those could
 * take its place. The start has to be told apart from the rest because it is the earlier of two and not a
 * sum, so a week that is better alone can be the worse one beside a week that starts earlier still.
 */
function bestWeeks(keys: readonly GeneratorKey[], top: number): { add: (week: Week) => void; all: () => Week[] } {
  const others = keys.filter((key) => key !== "start");
  const byStart = new Map<number, Week[]>();
  return {
    add: (week) => {
      const start = startMinutes(week);
      const held = byStart.get(start) ?? [];
      byStart.set(start, held);
      insertRanked(held, week, others, top);
    },
    all: () => {
      const best: Week[] = [];
      return [...byStart]
        .sort(([a], [b]) => b - a)
        .flatMap(([, held]) => {
          for (const week of held) insertRanked(best, week, others, top);
          return held.filter((week) => best.includes(week));
        });
    },
  };
}

/** One way to take a Course with only the first Group of all that meet at the same times, which make equal weeks. */
const onePerTimes = <Chosen>(way: Way<Chosen>, semestersOf: (group: Chosen) => readonly Choice[]): Way<Chosen> =>
  way.map((slot) => {
    const seen = new Set<string>();
    return slot.filter((group) => {
      const times = JSON.stringify(semestersOf(group).map(({ busy }) => busy));
      return !seen.has(times) && seen.add(times);
    });
  });

const together = (a: WeekTotals, b: WeekTotals): WeekTotals => ({
  blockedMinutes: a.blockedMinutes + b.blockedMinutes,
  freeDays: a.freeDays + b.freeDays,
  gapMinutes: a.gapMinutes + b.gapMinutes,
  earliestStart: startMinutes(a) <= startMinutes(b) ? a.earliestStart : b.earliestStart,
});

export function generateYears(input: YearInput): GeneratedYear {
  const { weeks, top = DEFAULT_TOP, order: keys = DEFAULT_GENERATOR_ORDER } = input;
  const budget = budgetOf(input.limits);
  const clash = clashes();
  const blocked = both((which) =>
    byDay(weeks[which].blockedTimes.filter((span) => span.semester === weeks[which].semester)),
  );
  const isIn = (offering: GeneratorOffering, which: 0 | 1) => offering.semesters.includes(weeks[which].semester);
  const isYearLong = (offering: GeneratorOffering) => isIn(offering, 0) && isIn(offering, 1);

  const leftOut: GeneratedYear["leftOut"] = [[], []];
  /** The Courses only one Semester is concerned with, and by number the ways of one that may be Year-long instead. */
  const own: Both<Way<Choice>[][]> = [[], []];
  const apart = new Map<string, Both<Way<Choice>[] | undefined>>();
  const yearLong: Way<Both<Choice>>[][] = [];
  /** The ways of every Course in one Semester by itself, for the search of each alone. */
  const alone: Both<Map<string, Way<Choice>[]>> = [new Map(), new Map()];

  for (const courseNumber of new Set(weeks.flatMap(({ courses }) => courses.map((course) => course.courseNumber)))) {
    const inTray = both((which) => weeks[which].courses.find((course) => course.courseNumber === courseNumber));
    const { offerings } = (inTray[0] ?? inTray[1])!;
    const here = both((which) => offerings.filter((offering) => isIn(offering, which)));
    const choose = (offering: GeneratorOffering, which: 0 | 1) => (group: GeneratorOffering["groups"][number]) => {
      const of = here[which].length > 1 ? { semesters: offering.semesters } : {};
      const named = { courseNumber, lessonType: group.lessonType, groupNumber: group.number, ...of };
      return choiceOf(named, group.meetings, weeks[which].semester);
    };
    const ownWays = both((which): Way<Choice>[] | undefined => {
      if (inTray[which] === undefined) return undefined;
      const listing = here[which].filter((offering) => offering.groups.length > 0);
      if (listing.length === 0) {
        leftOut[which].push({ courseNumber, why: here[which].length === 0 ? "no-offering" : "no-groups" });
        return undefined;
      }
      return listing
        .filter((offering) => !isYearLong(offering))
        .map((offering) => slotsOf(offering, choose(offering, which)));
    });

    const ways = offerings
      .filter((offering) => isYearLong(offering) && offering.groups.length > 0)
      .map((offering) => slotsOf(offering, (group) => both((which) => choose(offering, which)(group))));
    // or not Year-long in either Semester, where every Tray that has it can have it so
    const isApart = ways.length > 0 && ownWays.every((held) => held === undefined || held.length > 0);
    for (const which of [0, 1] as const) {
      const long = ways.map((way) => onePerTimes(way, (pair) => pair).map((slot) => slot.map((pair) => pair[which])));
      const byItself = ownWays[which]?.map((way) => onePerTimes(way, (group) => [group]));
      // where the other Tray alone has it and not Year-long, the one way here is to take nothing of it
      if (ways.length === 0 || isApart) long.push(...(byItself ?? [[]]));
      alone[which].set(courseNumber, long);
    }
    if (ways.length === 0) {
      ownWays.forEach((held, which) => held !== undefined && own[which]!.push(held));
      continue;
    }
    if (isApart) {
      apart.set(courseNumber, ownWays);
      ways.push([]);
    }
    yearLong.push(ways);
  }

  const yearLongGroups = yearLong.flat(3);
  const places = new Map([...yearLongGroups.flat(), ...own.flat(4)].map((group, index) => [group, index]));
  /** The Year-long Groups first and in one order, so that both weeks of a year list them alike; those of `apart` last. */
  const placeOf = (group: Choice): number => places.get(group) ?? places.size;

  /** `of` is the choice of Year-long Groups a year was found beside: none for one of two weeks found alone. */
  let years: (YearCandidate & { groups: readonly Choice[]; of?: Both<Part> })[] = [];

  /** Puts the year of two weeks, each with every Group it has, where it ranks, unless it is there already. */
  const addYear = (first: Week, second: Week, of?: Both<Part>): void => {
    const totals = together(first, second);
    const last = years[top - 1];
    if (last !== undefined && !ranksBefore(totals, last, keys)) return;
    const groups = [...first.chosen, ...second.chosen];
    const isListed = years.some(
      (year) => year.groups.length === groups.length && groups.every((group) => year.groups.includes(group)),
    );
    if (isListed) return;
    const candidateOf = ({ chosen, ...week }: Week): Candidate => ({
      ...week,
      choices: [...chosen].sort((a, b) => placeOf(a) - placeOf(b)).map(({ named }) => named),
    });
    insertRanked(years, { ...totals, weeks: [candidateOf(first), candidateOf(second)], groups, ...(of && { of }) }, keys, top);
  };

  const weekOf = (chosen: readonly Choice[], which: 0 | 1): Week => ({ chosen, ...totalsOf(chosen, blocked[which]) });

  /** Gives each unfinished Semester of one choice a turn, and ranks the years that come of it. */
  const turn = (of: Both<Part>, combinations: number): void => {
    let changed = false;
    for (const which of [0, 1] as const) {
      const part = of[which];
      if (part.finished) continue;
      const found = bestWeeks(keys, top);
      let visited = 0;
      const finished = search(
        part.courses,
        clash,
        () => visited < combinations && budget.spend() && ++visited > 0,
        (chosen) => found.add(weekOf([...part.base, ...chosen], which)),
      );
      // the limit may end a turn before it is as far as the last one was
      if (finished || visited > part.visited) {
        changed = true;
        of[which] = { ...part, weeks: found.all(), visited, finished };
      }
      // no week here, so there is none to look for there
      if (finished && of[which].weeks.length === 0) {
        of[0].finished = of[1].finished = true;
        return;
      }
    }
    if (!changed) return;
    years = years.filter((year) => year.of !== of);
    for (const first of of[0].weeks) {
      for (const second of of[1].weeks) addYear(first, second, of);
    }
  };

  // with nothing to choose in either there is no candidate, as for one week
  if (yearLong.length + own[0].length + own[1].length === 0) return { candidates: [], leftOut, stopped: null };

  /** The best weeks of one Semester, looked for with nothing of the other but its Year-long Courses. */
  const bestAlone = (which: 0 | 1): Week[] => {
    const inOrder = new Set([...weeks[which].courses, ...weeks[1 - which]!.courses].map(({ courseNumber }) => courseNumber));
    const { maxIterations, maxMillis, now } = input.limits;
    const share = budgetOf({ maxIterations: maxIterations * ALONE, maxMillis: maxMillis * ALONE, now });
    const best: Week[] = [];
    search(
      [...inOrder].map((courseNumber) => alone[which].get(courseNumber)!),
      clash,
      () => share.spend() && budget.spend(),
      (chosen) => insertRanked(best, weekOf(chosen, which), keys, top),
      // one more Meeting can fill a gap, and makes nothing else that is counted better
      (chosen) => best.length < top || ranksBefore({ ...weekOf(chosen, which), gapMinutes: 0 }, best[top - 1]!, keys),
    );
    return best;
  };
  const [firstAlone, secondAlone] = both(bestAlone);
  const agree = (a: Week, b: Week): boolean =>
    yearLongGroups.every(([here, there]) => a.chosen.includes(here) === b.chosen.includes(there));
  for (const a of firstAlone) for (const b of secondAlone) if (agree(a, b)) addYear(a, b);

  const open: Both<Part>[] = [];
  const clashInYear = (a: Both<Choice>, b: Both<Choice>) => clash(a[0], b[0]) || clash(a[1], b[1]);
  search(yearLong, clashInYear, budget.spend, (chosen) => {
    const long = new Set(chosen.map(([{ courseNumber }]) => courseNumber));
    const parts = both((which): Part => {
      const base = chosen.map((pair) => pair[which]);
      const later = [...apart].flatMap(([courseNumber, ways]) =>
        long.has(courseNumber) || ways[which] === undefined ? [] : [ways[which]],
      );
      const courses = [...own[which], ...later].map((ways) =>
        ways.map((way) => way.map((slot) => slot.filter((group) => !base.some((held) => clash(held, group))))),
      );
      return { base, courses, weeks: [], visited: 0, finished: false };
    });
    turn(parts, FIRST_TURN);
    open.push(parts);
  });
  const unfinished = (parts: Both<Part>) => parts.some(({ finished }) => !finished);
  for (let combinations = FIRST_TURN * LONGER; budget.stopped() === null && open.some(unfinished); combinations *= LONGER) {
    for (const parts of open.filter(unfinished)) turn(parts, combinations);
  }

  return {
    candidates: years.map(({ of: _of, groups: _groups, ...year }) => year),
    leftOut,
    stopped: budget.stopped(),
  };
}
