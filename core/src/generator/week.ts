import { z } from "zod";
import { daySchema, type Day, type Offering, type Semester } from "../catalog/schema.ts";
import { clockAsEnd, clockAsStart } from "../clock.ts";
import type { GroupPick } from "../state/schema.ts";
import { offeringFor } from "../state/tray.ts";
import { findMeetingClashes, type PickedGroup, type WeeklySpan } from "../timetable/clashes.ts";

/**
 * What the Generator's two searches share, of one Semester (`./generate.ts`) and of a year (`./year.ts`):
 * what is counted of a week, the order weeks are ranked in, and the search itself, which is depth first
 * over the Lesson Types.
 */

/** What a candidate is ranked by, in the default order. */
const generatorKeySchema = z.enum(["blocked-time", "free-days", "gaps", "start"]);
export type GeneratorKey = z.infer<typeof generatorKeySchema>;
export const DEFAULT_GENERATOR_ORDER: readonly GeneratorKey[] = generatorKeySchema.options;

/** The order the keys are compared in (#582): each of them, once. */
export const generatorOrderSchema = z
  .array(generatorKeySchema)
  .length(DEFAULT_GENERATOR_ORDER.length)
  .refine((order) => new Set(order).size === order.length);

/** What the search needs of an Offering, which a Catalog Offering satisfies. */
export type GeneratorOffering = Pick<Offering, "courseNumber" | "semesters" | "groups">;

export type GeneratorCourse = {
  courseNumber: string;
  /** Every Offering of the Course in the Semester, in listing order; none when none is known. */
  offerings: readonly GeneratorOffering[];
  /** The Variant's Picks of the Course: the Offering they belong to is tried first, or the only one when they are kept. */
  picks: readonly GroupPick[];
};

export type GeneratorLimits = {
  /** Combinations visited, partial ones included, so a search that finds nothing is bounded too. */
  maxIterations: number;
  /** Milliseconds the search may take, measured by `now`. */
  maxMillis: number;
  /** A clock in milliseconds. */
  now: () => number;
};

/** One Group of a candidate, named as a Pick names it. */
export type GroupChoice = {
  courseNumber: string;
  lessonType: string;
  groupNumber: string;
  /** Which Offering, by its Semesters, when the Course has several here: each may number from 01. */
  semesters?: Semester[] | undefined;
};

/** What a week comes to, and what weeks are ranked by. */
export type WeekTotals = {
  /** Minutes of its Meetings inside a Blocked Time. */
  blockedMinutes: number;
  /** Days with no Meeting, out of the six a Meeting can be on, Sunday to Friday. */
  freeDays: number;
  /** Minutes between Meetings on the same Day. */
  gapMinutes: number;
  /** The earliest `hh:mm` a Meeting starts on any Day; `null` when it has no Meeting at all. */
  earliestStart: string | null;
};

/** What it chooses, and what its whole week comes to, the Picks kept included. */
export type Candidate = WeekTotals & { choices: GroupChoice[] };

export type LeftOutCourse = {
  courseNumber: string;
  /** The Semester's Catalog has no Offering of it, or has one that lists no Group. */
  why: "no-offering" | "no-groups";
};

export const DEFAULT_TOP = 5;

type Range = { start: number; end: number };

/** The Ranges merged where they touch or overlap, in order. */
function merged(ranges: readonly Range[]): Range[] {
  const result: Range[] = [];
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = result.at(-1);
    if (last !== undefined && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else result.push({ ...range });
  }
  return result;
}

/** The time a span occupies, or none: a span that does not advance occupies no time (GLOSSARY.md, "Meeting"). */
function rangeOf(span: WeeklySpan): Range | undefined {
  const start = clockAsStart(span.start);
  const end = clockAsEnd(span.end);
  return start === undefined || end === undefined || end <= start ? undefined : { start, end };
}

const DAYS: readonly Day[] = daySchema.options;

/** The time these spans occupy on each of `DAYS`. */
export const byDay = (spans: readonly WeeklySpan[]): Range[][] =>
  DAYS.map((day) => merged(spans.flatMap((span) => (span.day === day ? (rangeOf(span) ?? []) : []))));

/** A Group with what the ranking reads off its Meetings, worked out once and not per combination. */
export type Choice = PickedGroup & { named: GroupChoice; busy: Range[][]; earliestStart: string | null };

/** The schemas admit only zero-padded clocks, which sort chronologically (ADR-0012). */
const earliest = (starts: readonly (string | null)[]): string | null =>
  starts.reduce((first, start) => (first === null || (start !== null && start < first) ? start : first), null);

/** A Group as the search reads it, its Meetings in the other Semesters left out. */
export function choiceOf(named: GroupChoice, meetings: readonly WeeklySpan[], semester: Semester): Choice {
  const held = meetings.filter((span) => span.semester === semester);
  return {
    courseNumber: named.courseNumber,
    lessonType: named.lessonType,
    number: named.groupNumber,
    named,
    meetings: held,
    busy: byDay(held),
    earliestStart: earliest(held.map((meeting) => (rangeOf(meeting) === undefined ? null : meeting.start))),
  };
}

export function totalsOf(week: readonly Choice[], blocked: readonly Range[][]): WeekTotals {
  let blockedMinutes = 0;
  let freeDays = 0;
  let gapMinutes = 0;
  DAYS.forEach((_, day) => {
    const busy = merged(week.flatMap((choice) => choice.busy[day]!));
    if (busy.length === 0) freeDays += 1;
    busy.forEach((range, index) => {
      if (index > 0) gapMinutes += range.start - busy[index - 1]!.end;
      for (const block of blocked[day]!) {
        blockedMinutes += Math.max(0, Math.min(range.end, block.end) - Math.max(range.start, block.start));
      }
    });
  });
  return { blockedMinutes, freeDays, gapMinutes, earliestStart: earliest(week.map((choice) => choice.earliestStart)) };
}

/** A candidate with no Meeting starts later than any that has one. */
export const startMinutes = ({ earliestStart }: WeekTotals): number =>
  earliestStart === null ? Infinity : (clockAsStart(earliestStart) ?? Infinity);

/** What each key counts, less being better. */
const COUNTED: Record<GeneratorKey, (totals: WeekTotals) => number> = {
  "blocked-time": (week) => week.blockedMinutes,
  "free-days": (week) => -week.freeDays,
  gaps: (week) => week.gapMinutes,
  start: (week) => -startMinutes(week),
};

/** Whether `a` ranks strictly before `b`, by each of `keys` in turn. */
export function ranksBefore(a: WeekTotals, b: WeekTotals, keys: readonly GeneratorKey[]): boolean {
  for (const key of keys) {
    const ofA = COUNTED[key](a);
    const ofB = COUNTED[key](b);
    if (ofA !== ofB) return ofA < ofB;
  }
  return false;
}

/** Puts a candidate where it ranks among the best ones, which it may not be one of; after those it ties with. */
export function insertRanked<Ranked extends WeekTotals>(
  best: Ranked[],
  candidate: Ranked,
  keys: readonly GeneratorKey[],
  top: number,
): void {
  const at = best.findIndex((held) => ranksBefore(candidate, held, keys));
  best.splice(at === -1 ? best.length : at, 0, candidate);
  best.length = Math.min(best.length, top);
}

/** One way to take a Course: a slot per Lesson Type, and whether the Tray would read a choice of them as this way. */
export type Way<Chosen> = { slots: Chosen[][]; readAsItself: (chosen: readonly Chosen[]) => boolean };

/** The slots of one Offering: for each of its Lesson Types, the Groups it can be filled with. */
export function slotsOf<Chosen>(
  { groups }: GeneratorOffering,
  choose: (group: GeneratorOffering["groups"][number]) => Chosen,
): Chosen[][] {
  const byType = new Map<string, Chosen[]>();
  for (const group of groups) byType.set(group.lessonType, [...(byType.get(group.lessonType) ?? []), choose(group)]);
  return [...byType.values()];
}

/**
 * Whether the Tray would read these Groups, chosen for each of `lessonTypes` Lesson Types of one of the
 * Offerings, as that one: the Offering read holds every Group chosen, so as many Lesson Types are the same ones.
 */
export function readAsItself(
  offerings: readonly GeneratorOffering[],
  courseNumber: string,
  chosen: readonly Choice[],
  lessonTypes: number,
): boolean {
  if (offerings.length < 2) return true;
  const read = offeringFor(offerings, courseNumber, chosen.map(({ named }) => ({ ...named, meetings: [] })));
  return new Set(read?.groups.map((group) => group.lessonType)).size === lessonTypes;
}

/** Whether two Groups Clash, asked once per pair: a search meets the same pair many times. */
export function clashes(): (a: PickedGroup, b: PickedGroup) => boolean {
  const asked = new Map<PickedGroup, Map<PickedGroup, boolean>>();
  return (a, b) => {
    const answers = asked.get(a) ?? new Map<PickedGroup, boolean>();
    asked.set(a, answers);
    const known = answers.get(b) ?? findMeetingClashes([a, b]).length > 0;
    answers.set(b, known);
    return known;
  };
}

/** What a search may still visit. `spend` is false from the first combination it may not. */
export type Budget = { spend: () => boolean; stopped: () => "iterations" | "time" | null };

export function budgetOf({ maxIterations, maxMillis, now }: GeneratorLimits): Budget {
  const deadline = now() + maxMillis;
  let iterations = 0;
  let stopped: "iterations" | "time" | null = null;
  return {
    spend: () => {
      if (stopped === null && iterations >= maxIterations) stopped = "iterations";
      if (stopped === null && now() >= deadline) stopped = "time";
      if (stopped !== null) return false;
      iterations += 1;
      return true;
    },
    stopped: () => stopped,
  };
}

/**
 * Hands over every clash-free combination of one way for each Course, until the budget ends it. Answers
 * whether every combination was visited, and whether one was passed over as read as another Offering.
 *
 * Every Group chosen takes what it Clashes with out of what is left to choose from, and a branch ends as
 * soon as a Course has nothing left: a Tray with one Course that hardly fits would otherwise be searched to
 * the limit before its first combination. The order combinations are found in does not depend on it.
 */
export function search<Chosen>(
  courses: readonly (readonly Way<Chosen>[])[],
  clash: (a: Chosen, b: Chosen) => boolean,
  spend: () => boolean,
  onFound: (chosen: readonly Chosen[]) => void,
): { finished: boolean; passedOver: boolean } {
  type Left = readonly (readonly Way<Chosen>[])[];
  let finished = true;
  let passedOver = false;
  /** What is left of these Courses beside one more Group, or `undefined` when one of them has nothing. */
  const beside = (left: Left, group?: Chosen): Left | undefined => {
    const after: Way<Chosen>[][] = [];
    for (const ways of left) {
      const held = ways
        .map((way) =>
          group === undefined ? way : { ...way, slots: way.slots.map((slot) => slot.filter((other) => !clash(group, other))) },
        )
        .filter(({ slots }) => slots.every((slot) => slot.length > 0));
      if (held.length === 0) return undefined;
      after.push(held);
    }
    return after;
  };

  /** Tries each way of one Course, and for every way to fill its slots goes on to the next Course. */
  const visitCourse = (chosen: readonly Chosen[], [ways, ...later]: Left): void => {
    if (ways === undefined) return onFound(chosen);
    for (const way of ways) {
      const fill = (held: readonly Chosen[], [slot, ...others]: Chosen[][], left: Left): void => {
        if (slot === undefined) {
          if (way.readAsItself(held.slice(chosen.length))) visitCourse(held, left);
          else passedOver = true;
          return;
        }
        for (const group of slot) {
          if (finished) finished = spend();
          if (!finished) return;
          const slots = others.map((other) => other.filter((each) => !clash(group, each)));
          const after = slots.every((other) => other.length > 0) ? beside(left, group) : undefined;
          if (after !== undefined) fill([...held, group], slots, after);
        }
      };
      fill(chosen, way.slots, later);
    }
  };
  const all = beside(courses);
  if (all !== undefined) visitCourse([], all);
  return { finished, passedOver };
}
