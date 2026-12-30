import { matchesSearch, meetingsInSemester, offeringsByCourse, type Day, type Group, type Offering, type Semester } from "../timetable/catalog.ts";
import { parseClock, parseClockAsEnd } from "../timetable/week.ts";

/** What the Courses screen lists by (#564), as its fields hold it: `""` asks for nothing. */
export type Filters = {
  search: string;
  department: string;
  lessonType: string;
  day: Day | "";
  from: string;
  until: string;
};

export const NO_FILTERS: Filters = { search: "", department: "", lessonType: "", day: "", from: "", until: "" };

/** A Course listed, once however many Offerings it has, with how many of its Groups match. */
export type FoundCourse = { courseNumber: string; offerings: readonly Offering[]; groups: number; matching: number };

export const departmentOf = (courseNumber: string): string => courseNumber.split("-")[0]!;

/** Whether any of the filters that are about one Group is set. */
export const asksOfGroups = ({ lessonType, day, from, until }: Filters): boolean =>
  [lessonType, day, from, until].some((asked) => asked !== "");

/** The filters without a department or a Lesson Type that none of these Offerings has. */
export function knownFilters(filters: Filters, offerings: readonly Offering[]): Filters {
  const department = offerings.some((offering) => departmentOf(offering.courseNumber) === filters.department);
  const lessonType = offerings.some((offering) => offering.groups.some((group) => group.lessonType === filters.lessonType));
  return {
    ...filters,
    department: department ? filters.department : "",
    lessonType: lessonType ? filters.lessonType : "",
  };
}

/**
 * Whether one Group is of the Lesson Type, meets on the day, and has its Meetings of that day, or of the
 * Semester with no day asked, inside the times. An Untimed Group matches no day and no time.
 */
function groupMatches(group: Group, semester: Semester, { lessonType, day, from, until }: Filters): boolean {
  if (lessonType !== "" && group.lessonType !== lessonType) return false;
  if (day === "" && from === "" && until === "") return true;
  const meetings = meetingsInSemester(group, semester).filter((meeting) => day === "" || meeting.day === day);
  const [earliest, latest] = [parseClock(from) ?? 0, parseClockAsEnd(until) ?? Infinity];
  return (
    meetings.length > 0 &&
    meetings.every(({ start, end }) => parseClock(start)! >= earliest && parseClockAsEnd(end)! <= latest)
  );
}

/** The Courses of a Semester that match, in the Catalog's order. */
export function findCourses(offerings: readonly Offering[], semester: Semester, filters: Filters): FoundCourse[] {
  return [...offeringsByCourse(offerings)].flatMap(([courseNumber, given]) => {
    if (filters.department !== "" && departmentOf(courseNumber) !== filters.department) return [];
    if (!given.some((offering) => matchesSearch(offering, filters.search))) return [];
    const groups = given.flatMap((offering) => offering.groups);
    const matching = groups.filter((group) => groupMatches(group, semester, filters)).length;
    if (matching === 0 && asksOfGroups(filters)) return [];
    return [{ courseNumber, offerings: given, groups: groups.length, matching }];
  });
}
