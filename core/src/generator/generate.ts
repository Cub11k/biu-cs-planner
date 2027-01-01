import { z } from "zod";
import { daySchema, type Day, type Offering, type Semester } from "../catalog/schema.ts";
import { clockAsEnd, clockAsStart } from "../clock.ts";
import type { GroupPick } from "../state/schema.ts";
import { offeringFor } from "../state/tray.ts";
import { findMeetingClashes, type PickedGroup, type WeeklySpan } from "../timetable/clashes.ts";

/**
 * The Generator (GLOSSARY.md): the clash-free Group combinations of one Tray, best first.
 *
 * A candidate is one Group for every Lesson Type of every Tray Course whose Offering is known. The
 * search is depth first over those Lesson Types and leaves a branch at its first Clash. A Course with
 * several Offerings in the Semester is tried through each, all its Groups from one of them (#450).
 *
 * **Ranked by a default order**: fewer minutes inside a Blocked Time, then more free days, then
 * fewer gap minutes, then a later earliest start. The student may have the four compared in any other
 * order (#582). A Blocked Time is ranked against and never a reason to drop a candidate. **Exam spacing is not a key**: Exams belong to a Course and not to a
 * Group, so every candidate over one Tray has the same spacing.
 *
 * **Limits.** `core` reads no clock of its own, so the time limit is measured by the `now` it is
 * handed, as the solver's is (`../requirements/solve.ts`). ADR-0012 is the other clock: how the
 * `hh:mm` strings below are read, through `../clock.ts`.
 *
 * shortcut: a stopped search has varied the last Lesson Types most and the first ones least, so its
 * best may not be the best there is. Six Courses of ten combinations each already reach the time limit;
 * skipping branches that cannot beat the list by Blocked Times or free days was measured and did not help.
 *
 * shortcut: a Pick does not say which Offering it is of, so a combination the Tray would read as an
 * earlier Offering with more Lesson Types is not a candidate; lift that if Picks ever name their Offering.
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
type GeneratorOffering = Pick<Offering, "courseNumber" | "semesters" | "groups">;

export type GeneratorCourse = {
  courseNumber: string;
  /** Every Offering of the Course in the Semester, in listing order; none when none is known. */
  offerings: readonly GeneratorOffering[];
  /** The Variant's Picks of the Course: the Offering they belong to is tried first. */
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

export type GeneratorInput = {
  /** A Year-long Group's Meetings in the other Semester are neither ranked nor Clashed with. */
  semester: Semester;
  courses: readonly GeneratorCourse[];
  blockedTimes: readonly WeeklySpan[];
  limits: GeneratorLimits;
  /** The keys in the order they are compared; `DEFAULT_GENERATOR_ORDER` unless said. */
  order?: readonly GeneratorKey[] | undefined;
  /** How many candidates come back at most. */
  top?: number;
};

/** One Group of a candidate, named as a Pick names it. */
export type GroupChoice = {
  courseNumber: string;
  lessonType: string;
  groupNumber: string;
  /** Which Offering, by its Semesters, when the Course has several here: each may number from 01. */
  semesters?: Semester[] | undefined;
};

export type Candidate = {
  choices: GroupChoice[];
  /** Minutes of its Meetings inside a Blocked Time. */
  blockedMinutes: number;
  /** Days with no Meeting, out of the six a Meeting can be on, Sunday to Friday. */
  freeDays: number;
  /** Minutes between Meetings on the same Day. */
  gapMinutes: number;
  /** The earliest `hh:mm` a Meeting starts on any Day; `null` when it has no Meeting at all. */
  earliestStart: string | null;
};

export type LeftOutCourse = {
  courseNumber: string;
  /** The Semester's Catalog has no Offering of it, or has one that lists no Group. */
  why: "no-offering" | "no-groups";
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

const DEFAULT_TOP = 5;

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
const byDay = (spans: readonly WeeklySpan[]): Range[][] =>
  DAYS.map((day) => merged(spans.flatMap((span) => (span.day === day ? (rangeOf(span) ?? []) : []))));

/** A Group with what the ranking reads off its Meetings, worked out once and not per combination. */
type Choice = PickedGroup & { named: GroupChoice; busy: Range[][]; earliestStart: string | null };

/** The schemas admit only zero-padded clocks, which sort chronologically (ADR-0012). */
const earliest = (starts: readonly (string | null)[]): string | null =>
  starts.reduce((first, start) => (first === null || (start !== null && start < first) ? start : first), null);

function candidateOf(chosen: readonly Choice[], blocked: readonly Range[][]): Candidate {
  let blockedMinutes = 0;
  let freeDays = 0;
  let gapMinutes = 0;
  DAYS.forEach((_, day) => {
    const busy = merged(chosen.flatMap((choice) => choice.busy[day]!));
    if (busy.length === 0) freeDays += 1;
    busy.forEach((range, index) => {
      if (index > 0) gapMinutes += range.start - busy[index - 1]!.end;
      for (const block of blocked[day]!) {
        blockedMinutes += Math.max(0, Math.min(range.end, block.end) - Math.max(range.start, block.start));
      }
    });
  });
  return {
    choices: chosen.map((choice) => choice.named),
    blockedMinutes,
    freeDays,
    gapMinutes,
    earliestStart: earliest(chosen.map((choice) => choice.earliestStart)),
  };
}

/** A candidate with no Meeting starts later than any that has one. */
const startMinutes = ({ earliestStart }: Candidate): number =>
  earliestStart === null ? Infinity : (clockAsStart(earliestStart) ?? Infinity);

/** What each key counts, less being better. */
const COUNTED: Record<GeneratorKey, (candidate: Candidate) => number> = {
  "blocked-time": (candidate) => candidate.blockedMinutes,
  "free-days": (candidate) => -candidate.freeDays,
  gaps: (candidate) => candidate.gapMinutes,
  start: (candidate) => -startMinutes(candidate),
};

/** Whether `a` ranks strictly before `b`, by each of `keys` in turn. */
function ranksBefore(a: Candidate, b: Candidate, keys: readonly GeneratorKey[]): boolean {
  for (const key of keys) {
    const ofA = COUNTED[key](a);
    const ofB = COUNTED[key](b);
    if (ofA !== ofB) return ofA < ofB;
  }
  return false;
}

export function generateCandidates(input: GeneratorInput): Generated {
  const { maxIterations, maxMillis, now } = input.limits;
  const deadline = now() + maxMillis;
  const top = input.top ?? DEFAULT_TOP;
  const keys = input.order ?? DEFAULT_GENERATOR_ORDER;
  const inSemester = (span: WeeklySpan): boolean => span.semester === input.semester;

  const leftOut: LeftOutCourse[] = [];
  /** One slot per Lesson Type of an Offering: the Groups it can be filled with. */
  const slotsOf = ({ courseNumber, semesters, groups }: GeneratorOffering, several: boolean): Choice[][] => {
    const byType = new Map<string, Choice[]>();
    for (const { lessonType, number, meetings } of groups) {
      const slot = byType.get(lessonType) ?? [];
      const held = meetings.filter(inSemester);
      slot.push({
        courseNumber,
        lessonType,
        number,
        named: { courseNumber, lessonType, groupNumber: number, ...(several ? { semesters } : {}) },
        meetings: held,
        busy: byDay(held),
        earliestStart: earliest(held.map((meeting) => (rangeOf(meeting) === undefined ? null : meeting.start))),
      });
      byType.set(lessonType, slot);
    }
    return [...byType.values()];
  };

  /** One entry per Course: the slots of each of its Offerings, and whether the Tray would read a choice as that one. */
  const courses: { slots: Choice[][]; readAsItself: (chosen: readonly Choice[]) => boolean }[][] = [];
  for (const { courseNumber, offerings, picks } of input.courses) {
    const several = offerings.length > 1;
    const first = offeringFor(offerings, courseNumber, picks);
    const ways = [...offerings]
      .sort((a, b) => Number(b === first) - Number(a === first))
      .filter((offering) => offering.groups.length > 0)
      .map((offering) => {
        const slots = slotsOf(offering, several);
        return {
          slots,
          // the Offering read holds every Group chosen, so as many Lesson Types are the same ones
          readAsItself: (chosen: readonly Choice[]): boolean => {
            if (!several) return true;
            const made = chosen.slice(-slots.length).map(({ named, meetings }) => ({ ...named, meetings: [...meetings] }));
            const read = offeringFor(offerings, courseNumber, made);
            return new Set(read?.groups.map((group) => group.lessonType)).size === slots.length;
          },
        };
      });
    if (ways.length === 0) leftOut.push({ courseNumber, why: first === undefined ? "no-offering" : "no-groups" });
    else courses.push(ways);
  }

  const blocked = byDay(input.blockedTimes.filter(inSemester));

  /** Whether two Groups Clash, asked once per pair: the search meets the same pair many times. */
  const asked = new Map<PickedGroup, Map<PickedGroup, boolean>>();
  const clash = (a: PickedGroup, b: PickedGroup): boolean => {
    const answers = asked.get(a) ?? new Map<PickedGroup, boolean>();
    asked.set(a, answers);
    const known = answers.get(b) ?? findMeetingClashes([a, b]).length > 0;
    answers.set(b, known);
    return known;
  };

  const candidates: Candidate[] = [];
  let passedOver = false;
  let stopped: Generated["stopped"] = null;
  let iterations = 0;

  /** Tries each Offering of one Course, and for every way to fill its slots goes on to the next Course. */
  const visitCourse = (chosen: readonly Choice[], index: number): void => {
    const ways = courses[index];
    if (ways === undefined) {
      const candidate = candidateOf(chosen, blocked);
      const at = candidates.findIndex((held) => ranksBefore(candidate, held, keys));
      candidates.splice(at === -1 ? candidates.length : at, 0, candidate);
      candidates.length = Math.min(candidates.length, top);
      return;
    }
    for (const { slots, readAsItself } of ways) {
      const fill = (held: readonly Choice[], filled: number): void => {
        const slot = slots[filled];
        if (slot === undefined) {
          if (readAsItself(held)) visitCourse(held, index + 1);
          else passedOver = true;
          return;
        }
        for (const group of slot) {
          if (stopped !== null) return;
          if (iterations >= maxIterations) stopped = "iterations";
          else if (now() >= deadline) stopped = "time";
          if (stopped !== null) return;
          iterations += 1;
          if (!held.some((other) => clash(other, group))) fill([...held, group], filled + 1);
        }
      };
      fill(chosen, 0);
    }
  };
  // with nothing to choose there is no candidate, rather than one that chooses nothing
  if (courses.length > 0) visitCourse([], 0);

  return { candidates, leftOut, passedOver, stopped };
}
