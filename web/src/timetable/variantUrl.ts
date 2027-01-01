/**
 * The open Variant tab, kept in the URL so a reload opens it again (#325; #281's user story 15).
 *
 * View state and nothing more: not a State File edit, and not a Device Preference — a second tab
 * or a bookmark opens the Variant its own URL names. The query carries the name and its position,
 * the position being what tells two Variants of one name apart (#322), and the Academic Year and
 * Semester the tabs above the week chose (#418) — so a reload opens that Semester, and a Variant
 * is looked for only in the Semester it was shown in (#345's item 3): one Semester's "B" is not
 * another's. Beside them are whether the Exams are shown, which a link from the Overview asks for (#488),
 * and whether as the Exam Calendar (#573). The Overview keeps its own Semester in the same names.
 *
 * **The Launch Token comes first.** `claimToken` in `../main.tsx` takes the token out of the
 * fragment before anything renders, and keeps the query as it was (`../token.ts`); this reads the
 * query only once the page mounts, and writes it with `replaceState`, keeping the path and any
 * fragment left, so neither can undo the other (ADR-0004).
 *
 * Every touch of the browser is wrapped: a URL that cannot be read or written leaves the page on
 * the primary, which is where a Semester opens anyway.
 */

import type { Semester } from "./catalog.ts";

/** What a URL can name: a Variant by name, and the position of the one meant among those of it. */
export type VariantInUrl = { name: string; position: number | undefined };

/** Which Timetable a URL names: a Semester of an Academic Year. */
export type SemesterInUrl = { academicYear: number; semester: Semester };

export type VariantUrlBrowser = {
  location: Pick<Location, "pathname" | "search" | "hash">;
  history: Pick<History, "replaceState">;
};

const NAME = "variant";
const POSITION = "position";
const YEAR = "year";
const SEMESTER = "semester";
const VIEW = "view";
const EXAMS_AS = "exams";
const CALENDAR = "calendar";
const SEMESTERS: readonly string[] = ["fall", "spring", "summer"] satisfies Semester[];

/** The page's own URL; none outside a browser. */
export const pageUrl = (): VariantUrlBrowser | undefined => (typeof window === "undefined" ? undefined : window);

/** The Semester the URL names, or `undefined` when it names none this page can read. */
export function semesterInUrl(browser: VariantUrlBrowser | undefined): SemesterInUrl | undefined {
  try {
    if (browser === undefined) return undefined;
    const query = new URLSearchParams(browser.location.search);
    const year = Number(query.get(YEAR) ?? Number.NaN);
    const semester = query.get(SEMESTER);
    if (!Number.isInteger(year) || year < 1000 || year > 9999 || semester === null) return undefined;
    return SEMESTERS.includes(semester) ? { academicYear: year, semester: semester as Semester } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The Variant the URL names for the Semester `at`, or `undefined` for none — the primary. A Variant
 * the URL stored with another Semester is not this Semester's to open. A URL that names no Semester
 * is read as naming `today`'s, which is the Semester such a URL opens on: a bookmark from before the
 * Semester was kept (#418) still opens its Variant (#428).
 */
export function variantInUrl(
  browser: VariantUrlBrowser | undefined,
  at: SemesterInUrl,
  today: SemesterInUrl,
): VariantInUrl | undefined {
  try {
    if (browser === undefined) return undefined;
    const stored = semesterInUrl(browser) ?? today;
    if (stored.academicYear !== at.academicYear || stored.semester !== at.semester) return undefined;
    const query = new URLSearchParams(browser.location.search);
    const name = query.get(NAME);
    if (name === null || name.trim() === "") return undefined;
    const position = Number(query.get(POSITION) ?? Number.NaN);
    return { name, position: Number.isInteger(position) && position >= 0 ? position : undefined };
  } catch {
    return undefined;
  }
}

/** The Timetable of a Semester, on the Variant named or its primary one, as the week or in its Exams view (#488). */
export function timetableUrl({ academicYear, semester }: SemesterInUrl, view: "week" | "exams", variant?: VariantInUrl): string {
  const query = new URLSearchParams({ [YEAR]: String(academicYear), [SEMESTER]: semester });
  if (variant !== undefined) query.set(NAME, variant.name);
  if (variant?.position !== undefined) query.set(POSITION, String(variant.position));
  if (view === "exams") query.set(VIEW, view);
  return `/?${query.toString()}`;
}

/** Whether the URL opens the Timetable in its Exams view, as the Overview's link to it does. */
export function examsInUrl(browser: VariantUrlBrowser | undefined): boolean {
  try {
    return browser !== undefined && new URLSearchParams(browser.location.search).get(VIEW) === "exams";
  } catch {
    return false;
  }
}

/** Whether the URL has the Exams as the Exam Calendar rather than the Exam Timeline (#573). */
export function calendarInUrl(browser: VariantUrlBrowser | undefined): boolean {
  try {
    return browser !== undefined && new URLSearchParams(browser.location.search).get(EXAMS_AS) === CALENDAR;
  } catch {
    return false;
  }
}

/** Puts what the panel shows into the URL. The Exam Calendar stays there beside the week, for the Exams to open on. */
export function keepViewInUrl(browser: VariantUrlBrowser | undefined, view: "week" | "exams", calendar: boolean): void {
  try {
    if (browser === undefined) return;
    const { pathname, search, hash } = browser.location;
    const query = new URLSearchParams(search);
    if (view === "exams") query.set(VIEW, view);
    else query.delete(VIEW);
    if (calendar) query.set(EXAMS_AS, CALENDAR);
    else query.delete(EXAMS_AS);
    browser.history.replaceState(null, "", `${pathname}?${query.toString()}${hash}`);
  } catch {
    // as below: a reload opens what the URL had, and nothing else is lost
  }
}

/**
 * Puts the Semester and the Variant shown into the URL — no Variant while none is shown yet —
 * replacing the history entry rather than adding one: showing a tab is not a place the back button
 * should step through.
 */
export function keepVariantInUrl(
  browser: VariantUrlBrowser | undefined,
  at: SemesterInUrl,
  shown: VariantInUrl | undefined,
): void {
  try {
    if (browser === undefined) return;
    const { pathname, search, hash } = browser.location;
    const query = new URLSearchParams(search);
    query.set(YEAR, String(at.academicYear));
    query.set(SEMESTER, at.semester);
    if (shown === undefined) query.delete(NAME);
    else query.set(NAME, shown.name);
    if (shown?.position === undefined) query.delete(POSITION);
    else query.set(POSITION, String(shown.position));
    const next = `?${query.toString()}`;
    if (next === search) return;
    browser.history.replaceState(null, "", `${pathname}${next}${hash}`);
  } catch {
    // a URL that cannot be written costs the reload its tab, and nothing else
  }
}
