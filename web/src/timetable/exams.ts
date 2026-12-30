/**
 * Asking the API for one Variant's exam period (#419): the sittings in date order, the Exam Clashes
 * and spacing Warnings among them, and which picked Courses have no published Exams. The check
 * is `core`'s (`checkExams`, through `readExams` in `app`); this only reads its answer, and works out
 * where the Exam Timeline and the Exam Calendar put it.
 */
import type { InferResponseType } from "hono/client";
import { askFor } from "../body.ts";
import type { ApiClient } from "./offerings.ts";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { asRead, variantAsked, type TimetableQuery } from "./picks.ts";

type ExamsRoute = ApiClient["api"]["timetable"][":year"][":semester"]["exams"]["$get"];
type ServedExams = Extract<InferResponseType<ExamsRoute>, { exams: unknown }>;

/** One sitting: who, which Moed, when, the gap behind it, and whether it is Year-long (#214). */
export type TimelineSitting = ServedExams["exams"]["sittings"][number];
export type ExamWarning = ServedExams["exams"]["warnings"][number];
/** A sitting as a Warning names it. */
export type ExamSitting = Extract<ExamWarning, { kind: "exam-clash" }>["sittings"][number];

export type ExamPeriod = {
  /** The Variant the answer is about, which the screen checks against the week it shows. */
  variantName: string;
  sittings: TimelineSitting[];
  warnings: ExamWarning[];
  /** The picked Courses with no published Exams, by number. */
  coursesWithoutExams: string[];
  /** The student's own threshold, so the screen says what "too close" means here. */
  spacingDays: number;
};

/**
 * What the screen has of the exam period. Only `served` says anything of the student's Exams: with
 * nothing picked there is nothing to ask of, with no Catalog to read them from every Course would
 * read as unpublished, and an answer not had is never drawn as an empty period (#184's ruling).
 */
export type ExamsState =
  | { kind: "loading" }
  | { kind: "none-picked" }
  | { kind: "no-catalog" }
  | { kind: "unread" }
  | { kind: "served"; period: ExamPeriod };

/**
 * The exam period, or `undefined` for *not had* — a refusal, the guard, no server, or an answer this
 * page could not read. Never an empty exam period in its place: an answer that carries none says
 * nothing about the student's Exams (#184's ruling).
 */
export function fetchExams(client: ApiClient, query: TimetableQuery): Promise<ExamPeriod | undefined> {
  return askFor(
    () => client.api.timetable[":year"][":semester"].exams.$get({ ...asRead(query), query: variantAsked(query) }),
    (body: ServedExams): ExamPeriod | undefined =>
      // the screen loops over the lists, so an answer without them is not an exam period (#275)
      Array.isArray(body.exams?.sittings) && Array.isArray(body.exams.warnings) && Array.isArray(body.coursesWithoutExams)
        ? {
            variantName: body.variantName,
            sittings: body.exams.sittings,
            warnings: body.exams.warnings,
            coursesWithoutExams: body.coursesWithoutExams,
            spacingDays: body.spacingDays,
          }
        : undefined,
  );
}

/** One sitting, told from every other, as `core` tells them apart. */
export const sittingKey = (sitting: ExamSitting): string =>
  `${sitting.courseNumber}|${sitting.moed}|${sitting.date}|${sitting.time}`;

/** A `YYYY-MM-DD` date as the student reads one, counted in UTC so no timezone moves it. */
export const dateSaid = (
  language: Language,
  date: string,
  parts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" },
): string => new Date(date).toLocaleDateString(language === "he" ? "he-IL" : "en-GB", { ...parts, timeZone: "UTC" });

/** Shoham prints a Moed in Hebrew alone, with a geresh or without: a known one is named, any other shows as it came. */
const MOEDS = new Map<string, StringKey>([
  ["א", "examMoedA"],
  ["ב", "examMoedB"],
  ["ג", "examMoedC"],
]);

export function moedName(language: Language, moed: string): string {
  const key = MOEDS.get(/^מועד (.)['׳]?$/.exec(moed.trim())?.[1] ?? "");
  return key === undefined ? moed : t(language, key);
}

/** The Exams on the day of each one that Clashes, by its key: the sittings the Clash Warnings name with it. */
export function sameDaySittings(period: ExamPeriod): Map<string, ExamSitting[]> {
  const others = new Map<string, ExamSitting[]>();
  for (const warning of period.warnings) {
    if (warning.kind !== "exam-clash") continue;
    const [first, second] = warning.sittings;
    for (const [one, other] of [[first, second], [second, first]] as const) {
      others.set(sittingKey(one), [...(others.get(sittingKey(one)) ?? []), other]);
    }
  }
  return others;
}

/** The Exam Clashes a day at a time: three Exams on one day are three Warnings, and one thing to say. */
export function clashDays(period: ExamPeriod): Array<{ date: string; sittings: ExamSitting[] }> {
  const others = sameDaySittings(period);
  const days = new Map<string, ExamSitting[]>();
  for (const sitting of period.sittings) {
    if (others.has(sittingKey(sitting))) days.set(sitting.date, [...(days.get(sitting.date) ?? []), sitting]);
  }
  return [...days].map(([date, sittings]) => ({ date, sittings }));
}

/** The days between one Exam and the next of the Semester's, and whether the spacing Warning names them. */
export type ExamGap = { from: string; to: string; days: number; tight: boolean };

/** The Semester's own sittings. A Year-long Course's record no Semester, and are on no axis and in no month (#214). */
const onAxis = (period: ExamPeriod): TimelineSitting[] => period.sittings.filter((sitting) => !sitting.yearLong);

export function examGaps(period: ExamPeriod): ExamGap[] {
  const near = new Map(
    period.warnings.flatMap((warning) =>
      warning.kind === "exam-spacing" ? [[sittingKey(warning.sitting), new Set(warning.nearby.map(sittingKey))]] : [],
    ),
  );
  return onAxis(period).flatMap((sitting, index, sittings) => {
    const before = sittings[index - 1];
    const days = sitting.daysSincePrevious ?? 0;
    if (before === undefined || days === 0) return [];
    return [{ from: before.date, to: sitting.date, days, tight: near.get(sittingKey(sitting))?.has(sittingKey(before)) === true }];
  });
}

/**
 * Whether it is a later Moed of its Course: by the Moed it names and not by its date, since two Offerings
 * of one Course can sit their Moed A on different days (#428). מועד א sorts before ב and ג.
 */
const isLater = (sitting: TimelineSitting, sittings: readonly TimelineSitting[]): boolean =>
  sittings.some((other) => other.courseNumber === sitting.courseNumber && other.moed < sitting.moed);

/** One Exam on its Course's line: where along the axis, in percent, and in which row when two are too close for one. */
export type ExamCard = { sitting: TimelineSitting; later: boolean; at: number; row: number };

export type ExamLane = { courseNumber: string; cards: ExamCard[]; rows: number };

/**
 * How much of the axis a card may cover, in percent. The style sheet draws the axis only where a card
 * is narrower than this (`.exam-view` in index.css), so two cards of one row are never over each other.
 */
const CARD_SPAN = 26;

/** The Exam Timeline laid out: one axis from the first Exam to the last, in percent of it. */
export function examTimeline(period: ExamPeriod): {
  lanes: ExamLane[];
  gaps: Array<ExamGap & { start: number; end: number }>;
  /** Where the days with an Exam Clash are. */
  clashes: Array<{ date: string; at: number }>;
  months: Array<{ date: string; at: number }>;
} {
  const sittings = onAxis(period);
  const first = Date.parse(sittings[0]?.date ?? "");
  const last = Date.parse(sittings.at(-1)?.date ?? "");
  const at = (date: string): number => ((Date.parse(date) - first) / (last - first || 1)) * 100;

  const lanes = [...new Set(sittings.map((sitting) => sitting.courseNumber))].map((courseNumber) => {
    const own = sittings.filter((sitting) => sitting.courseNumber === courseNumber);
    /** Where each row is free again. */
    const free: number[] = [];
    const cards = own.map((sitting) => {
      const start = at(sitting.date);
      const open = free.findIndex((end) => start >= end);
      const row = open === -1 ? free.length : open;
      free[row] = start + CARD_SPAN;
      return { sitting, later: isLater(sitting, own), at: start, row };
    });
    return { courseNumber, cards, rows: free.length };
  });

  const months = sittings.slice(0, 1).map(({ date }) => ({ date, at: 0 }));
  for (let day = new Date(first); ; ) {
    day = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1));
    if (!(day.getTime() <= last)) break;
    const date = day.toISOString().slice(0, 10);
    months.push({ date, at: at(date) });
  }
  // a month that starts right after the first Exam would be printed over the first one's name
  if (months[1] !== undefined && months[1].at < 12) months.shift();

  const days = new Set(sittings.map((sitting) => sitting.date));
  return {
    lanes,
    gaps: examGaps(period).map((gap) => ({ ...gap, start: at(gap.from), end: at(gap.to) })),
    clashes: clashDays(period).flatMap(({ date }) => (days.has(date) ? [{ date, at: at(date) }] : [])),
    months,
  };
}

/** A day of the Exam Calendar, its Exams in the order of time, and the days since the last one before it that has any. */
export type CalendarDay = { date: string; exams: Array<{ sitting: TimelineSitting; later: boolean }>; gap: ExamGap | undefined };

/** A month of it: how many days of its first week, from Sunday, are the month before's. */
export type CalendarMonth = { start: string; lead: number; days: CalendarDay[] };

/** The Exam Calendar laid out (#573): every day of each month from the first Exam's to the last's, counted in UTC. */
export function examCalendar(period: ExamPeriod): CalendarMonth[] {
  const sittings = onAxis(period);
  const gaps = new Map(examGaps(period).map((gap) => [gap.to, gap]));
  const last = Date.parse(sittings.at(-1)?.date ?? "");
  const months: CalendarMonth[] = [];
  let start = new Date(`${sittings[0]?.date.slice(0, 7)}-01`);
  while (start.getTime() <= last) {
    const [year, month] = [start.getUTCFullYear(), start.getUTCMonth()];
    const next = new Date(Date.UTC(year, month + 1, 1));
    const days = Array.from({ length: (next.getTime() - start.getTime()) / 86_400_000 }, (_, index) => {
      const day = Date.UTC(year, month, index + 1);
      const date = new Date(day).toISOString().slice(0, 10);
      const exams = sittings
        .filter((sitting) => Date.parse(sitting.date) === day)
        .map((sitting) => ({ sitting, later: isLater(sitting, sittings) }));
      return { date, exams, gap: gaps.get(date) };
    });
    months.push({ start: days[0]!.date, lead: start.getUTCDay(), days });
    start = next;
  }
  return months;
}
