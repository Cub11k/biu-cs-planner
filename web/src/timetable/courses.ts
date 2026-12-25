/**
 * What the Timetable says about the Tray's Courses (#484), read off the server's answers: the Lesson
 * Type a Course still needs, the Clashes by name, and the credits. It checks nothing itself.
 */
import type { Offering, Semester } from "./catalog.ts";
import type { Clash, TrayEntry } from "./picks.ts";
import { inLessonOrder } from "./lessonType.ts";
import { groupKey } from "./week.ts";

/** The first Lesson Type of the Course with no Group picked. */
export const missingLessonType = (entry: TrayEntry): string | undefined =>
  entry.complete === false ? inLessonOrder(entry.chips).find((chip) => chip.groupNumber === undefined)?.lessonType : undefined;

type ClashGroup = Extract<Clash, { kind: "meeting-meeting" }>["first"]["group"];

/** One Clash to name: a picked Group, and the Group or the Blocked Time it Clashes with. */
export type NamedClash = { key: string; group: ClashGroup; with: { group: ClashGroup } | { label: string } };

/** The Clashes, one per pair: a Group that meets twice over one shift is one sentence, not two. */
export function namedClashes(clashes: readonly Clash[]): NamedClash[] {
  const named = new Map<string, NamedClash>();
  for (const clash of clashes) {
    const one: NamedClash =
      clash.kind === "meeting-meeting"
        ? {
            key: `${groupKey(clash.first.group)}|${groupKey(clash.second.group)}`,
            group: clash.first.group,
            with: { group: clash.second.group },
          }
        : {
            key: `${groupKey(clash.group)}|${clash.blockedTimeIndex}`,
            group: clash.group,
            with: { label: clash.blockedTime.label },
          };
    if (!named.has(one.key)) named.set(one.key, one);
  }
  return [...named.values()];
}

/** The Courses a Clash touches. */
export const clashingCourses = (clashes: readonly NamedClash[]): Set<string> =>
  new Set(
    clashes.flatMap((clash) => [
      clash.group.courseNumber,
      ...("group" in clash.with ? [clash.with.group.courseNumber] : []),
    ]),
  );

/** Given in Fall and Spring as one unit (GLOSSARY.md, "Year-long Course"). */
export const isYearLong = ({ semesters }: { semesters: readonly Semester[] }): boolean =>
  semesters.includes("fall") && semesters.includes("spring");

/** What an Offering adds to one Semester, or `undefined` when its credits are not known. */
const creditsHere = (offering: Offering): number | undefined =>
  offering.credits.known !== true || offering.credits.total === undefined
    ? undefined
    : isYearLong(offering)
      ? offering.credits.total / 2
      : offering.credits.total;

/**
 * The credits of these Courses in one Semester, a Year-long Course's by half, or `undefined` when any
 * of them is not known: a sum that left one out would read as the whole.
 */
export function semesterCredits(tray: readonly TrayEntry[], offerings: readonly Offering[]): number | undefined {
  let sum = 0;
  for (const { courseNumber } of tray) {
    // of several Offerings, only what they agree on is known
    const [counted, ...others] = new Set(
      offerings.filter((offering) => offering.courseNumber === courseNumber).map(creditsHere),
    );
    if (counted === undefined || others.length > 0) return undefined;
    sum += counted;
  }
  return sum;
}
