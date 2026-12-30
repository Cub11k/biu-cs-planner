import type { Day } from "../timetable/catalog.ts";
import { semesterInUrl, type SemesterInUrl, type VariantUrlBrowser } from "../timetable/variantUrl.ts";
import { parseClock, WEEK_DAYS } from "../timetable/week.ts";
import { NO_FILTERS, type Filters } from "./search.ts";

/**
 * What the Courses screen shows, kept in the query of its URL (#564, #565): the Semester, the search and
 * the filters, and the Course that is open. A value this page cannot read is left out, as if it
 * had not been there.
 */
export const COURSES_PATH = "/courses";

export type CoursesPlace = {
  /** `undefined` when the URL names none, which opens the Semester the screen chooses. */
  at: SemesterInUrl | undefined;
  filters: Filters;
  /** The Course whose page is open. */
  course: string | undefined;
};

export const DAYS: readonly Day[] = [...WEEK_DAYS, "friday"];

/** Each filter's name in the query. */
const FILTERS = Object.keys(NO_FILTERS) as (keyof Filters)[];
const COURSE = "course";

/** A course number, as the server takes one (`server/src/catalog.api.ts`). */
const COURSE_NUMBER = /^\S{2}-\S+$/;

/** `undefined` outside a browser, where nothing is named. */
export function placeInUrl(browser: VariantUrlBrowser | undefined): CoursesPlace {
  const query = new URLSearchParams(browser?.location.search);
  const asked = Object.fromEntries(FILTERS.map((name) => [name, query.get(name) ?? ""])) as Filters;
  const course = query.get(COURSE);
  const time = (clock: string): string => (parseClock(clock) === undefined ? "" : clock);
  return {
    at: semesterInUrl(browser),
    filters: {
      ...asked,
      day: DAYS.find((day) => day === asked.day) ?? "",
      from: time(asked.from),
      until: time(asked.until),
    },
    course: course !== null && COURSE_NUMBER.test(course) ? course : undefined,
  };
}

export function coursesUrl({ at, filters, course }: CoursesPlace): string {
  const query = new URLSearchParams(at === undefined ? {} : { year: String(at.academicYear), semester: at.semester });
  for (const name of FILTERS) if (filters[name] !== "") query.set(name, filters[name]);
  if (course !== undefined) query.set(COURSE, course);
  return `${COURSES_PATH}${query.size === 0 ? "" : `?${query.toString()}`}`;
}

/**
 * Where the list was left: the Course opened from it, and how far it was scrolled. It is in the history
 * entry of the list and is carried along by every page opened from there, so that back, "All courses"
 * and a reload in between all return to it.
 */
type ListLeft = { course: string; top: number };

export function listLeft(): ListLeft | undefined {
  return (window.history.state as { listLeft?: ListLeft } | null)?.listLeft;
}

export const leaveListAt = (listLeft: ListLeft): void => window.history.replaceState({ listLeft }, "");

/** Goes to a page of this screen, as `InAppLink` does, with where the list was left. */
export function goTo(url: string): void {
  window.history.pushState(window.history.state, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
