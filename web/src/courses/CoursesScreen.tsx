import { memo, useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.ts";
import type { ScreenDefinition, ScreenProps } from "../AppShell.tsx";
import { keepOverUnreachable, useEditing } from "../editing.ts";
import { t, type Language } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { onPlainClick } from "../route.ts";
import { TimeField } from "../TimeField.tsx";
import { academicYearOf, semesterOf } from "../timetable/calendar.ts";
import type { CatalogState } from "../timetable/CatalogPane.tsx";
import { courseName, type Offering, type Semester } from "../timetable/catalog.ts";
import { isYearLongCourse, YearLongTag } from "../timetable/CourseList.tsx";
import { groupCount } from "../timetable/CoursePicker.tsx";
import { inLessonOrder, lessonTypeName } from "../timetable/lessonType.ts";
import { fetchOfferings } from "../timetable/offerings.ts";
import { SEMESTERS, semesterSaid } from "../timetable/SemesterMenu.tsx";
import { pageUrl, type SemesterInUrl } from "../timetable/variantUrl.ts";
import { fetchCatalogs } from "../workspace/imports.ts";
import { CatalogUnserved } from "./CatalogUnserved.tsx";
import { CoursePage, nothingEdited } from "./CoursePage.tsx";
import { asksOfGroups, departmentOf, findCourses, knownFilters, NO_FILTERS, type Filters, type FoundCourse } from "./search.ts";
import { COURSES_PATH, coursesUrl, DAYS, goTo, leaveListAt, listLeft, placeInUrl, type CoursesPlace } from "./url.ts";

/**
 * The Courses screen (`docs/design.md`, "Screens"): the Courses of one Semester of an Academic Year there
 * is a Catalog for, found by a search and by filters about their Groups (#564). A Course found opens its
 * page in the same screen (`./CoursePage.tsx`, #565). It is to look at, and saves nothing. What is shown
 * is in the URL (`./url.ts`), and which Courses match is `./search.ts`'s.
 */
export function CoursesScreen(props: ScreenProps): React.JSX.Element {
  const { language, tokenHeld, today, workspaceChanges, stepRereads, notices } = props;
  const [place, setPlace] = useState(() => placeInUrl(pageUrl()));
  /** How often the address was changed by something other than this screen. */
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    // the URL of a screen that is being left for is not this one's to read
    const follow = (): void => {
      if (window.location.pathname !== COURSES_PATH) return;
      setPlace(placeInUrl(pageUrl()));
      setVisit((visits) => visits + 1);
    };
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, []);

  const changes = workspaceChanges + stepRereads;
  const catalogs = useEditing(readCatalogs, changes, nothingEdited, keepOverUnreachable).answer;
  const years = catalogs.kind === "served" ? catalogs.held : undefined;
  const { academicYear, semester } = semesterShown(
    place.at,
    { academicYear: academicYearOf(today), semester: semesterOf(today) },
    years,
  );
  // one object while the Semester is one, so that the list is not drawn again for it
  const at = useMemo(() => ({ academicYear, semester }), [academicYear, semester]);
  const asked = `${academicYear}/${semester}`;
  const listed = catalogs.kind !== "loading";
  // which years there are decides the Semester, so nothing is asked of one before that is known
  const askCatalog = useCallback(
    async () => ({ ...(listed ? await fetchOfferings(api, { academicYear, semester }) : LOADING), asked }),
    [listed, academicYear, semester, asked],
  );
  const read = useEditing<CatalogState & { asked: string }>(askCatalog, changes, nothingEdited).answer;
  // the answer of the Semester before is not shown under the name of this one
  const catalog: CatalogState = "asked" in read && read.asked === asked ? read : LOADING;

  /** What the next change is made on: one a press made in a time field is drawn a moment later (#588). */
  const latest = useRef(place);
  useLayoutEffect(() => {
    latest.current = place;
  }, [place]);
  /** Shows another Semester or other filters, in place of the history entry: typing is no place to go back to. */
  const show = (next: { at?: SemesterInUrl; filters?: Partial<Filters> }): void => {
    const shown = { ...latest.current, at, ...next, filters: { ...latest.current.filters, ...next.filters } };
    latest.current = shown;
    setPlace(shown);
    try {
      window.history.replaceState(null, "", coursesUrl(shown));
    } catch {
      // a browser may refuse a write for each of many letters: a reload then opens the last one kept
    }
  };

  return (
    <main className="flex-1 px-4 pb-6">
      <div className="mx-auto max-w-[760px] pt-6 wrap-break-word">
        <p role="status" className="note mb-4 empty:hidden">
          {notices}
        </p>
        {place.course === undefined ? (
          <CoursesList
            language={language}
            tokenHeld={tokenHeld}
            years={years ?? []}
            at={at}
            filters={place.filters}
            visit={visit}
            catalog={catalog}
            onShow={show}
          />
        ) : (
          <CoursePage
            key={place.course}
            language={language}
            tokenHeld={tokenHeld}
            changes={changes}
            courseNumber={place.course}
            at={at}
            place={place}
            catalog={catalog}
          />
        )}
      </div>
    </main>
  );
}

const LOADING = { kind: "loading" } as const;
const NO_OFFERINGS: readonly Offering[] = [];

const readCatalogs = () => fetchCatalogs(api);

/**
 * The Semester asked for when its year has a Catalog, else today's when that year has one, else the
 * newest Catalog's. With no list of Catalogs to go by, `years` is `undefined` and nothing is ruled out.
 */
export function semesterShown(asked: SemesterInUrl | undefined, now: SemesterInUrl, years: readonly number[] | undefined): SemesterInUrl {
  if (asked !== undefined && years?.includes(asked.academicYear) !== false) return asked;
  if (years === undefined || years.length === 0 || years.includes(now.academicYear)) return now;
  return { academicYear: Math.max(...years), semester: now.semester };
}

const FIELD = "flex min-w-0 flex-col gap-0.5 text-sm";

function CoursesList({
  language,
  tokenHeld,
  years,
  at,
  filters,
  visit,
  catalog,
  onShow,
}: {
  language: Language;
  tokenHeld: boolean;
  years: readonly number[];
  visit: number;
  at: SemesterInUrl;
  filters: Filters;
  catalog: CatalogState;
  onShow: (next: { at?: SemesterInUrl; filters?: Partial<Filters> }) => void;
}): React.JSX.Element {
  const { academicYear, semester } = at;
  const searchBox = useRef<HTMLInputElement>(null);
  /** How often everything was cleared, which puts away what a time field refused. */
  const [cleared, setCleared] = useState(0);
  const semesterId = useId();
  const offerings = catalog.kind === "served" ? catalog.offerings : NO_OFFERINGS;
  const departments = useMemo(() => [...new Set(offerings.map((offering) => departmentOf(offering.courseNumber)))].sort(), [offerings]);
  const lessonTypes = useMemo(
    () => [...new Set(inLessonOrder(offerings.flatMap((offering) => offering.groups)).map((group) => group.lessonType))],
    [offerings],
  );
  // a long list is drawn after the letter typed, and given up for the next one
  const drawn = useDeferredValue(filters);
  const known = useMemo(() => knownFilters(drawn, offerings), [drawn, offerings]);
  const found = useMemo(() => findCourses(offerings, semester, known), [offerings, semester, known]);
  const semesterName = semesterSaid(language, academicYear, semester);
  // what this Semester ignores there is nothing to clear of
  const inForce = catalog.kind === "served" ? knownFilters(filters, offerings) : filters;

  const set = (next: Partial<Filters>): void => onShow({ filters: next });
  const choice = (name: "department" | "lessonType" | "day", label: string, options: readonly (readonly [string, string])[]) => (
    <label className={FIELD}>
      {label}
      <select
        data-filter={name}
        value={options.some(([value]) => value === filters[name]) ? filters[name] : ""}
        onChange={(event) => set({ [name]: event.target.value })}
        className="field"
      >
        <option value="">{t(language, "coursesAny")}</option>
        {options.map(([value, said]) => (
          <option key={value} value={value}>
            {said}
          </option>
        ))}
      </select>
    </label>
  );
  const time = (name: "from" | "until", label: string) => (
    <TimeField
      key={name}
      source={`${visit} ${cleared}`}
      language={language}
      label={label}
      data-filter={name}
      value={filters[name]}
      onChange={(time) => set({ [name]: time })}
      className="text-sm [&_.field]:mt-0.5"
    />
  );

  return (
    <>
      <h1 className="text-[22px] font-semibold">{t(language, "courses")}</h1>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-6">
        <label className={`${FIELD} col-span-2`} htmlFor={semesterId}>
          {t(language, "coursesSemester")}
          <select
            id={semesterId}
            data-courses-semester=""
            value={`${academicYear}/${semester}`}
            onChange={(event) => {
              const [year, which] = event.target.value.split("/");
              onShow({ at: { academicYear: Number(year), semester: which as Semester } });
            }}
            className="field"
          >
            {[...new Set([...years, academicYear])]
              .sort((a, b) => b - a)
              .flatMap((year) =>
                SEMESTERS.map((which) => (
                  <option key={`${year}/${which}`} value={`${year}/${which}`}>
                    {semesterSaid(language, year, which)}
                  </option>
                )),
              )}
          </select>
        </label>
        <label className={`${FIELD} col-span-2 sm:col-span-4`}>
          {t(language, "catalogSearch")}
          <input
            ref={searchBox}
            type="search"
            data-filter="search"
            value={filters.search}
            onChange={(event) => set({ search: event.target.value })}
            className="field"
          />
        </label>
        <div className="col-span-2 grid grid-cols-2 gap-3 sm:col-span-6 sm:grid-cols-5">
          {choice("department", t(language, "coursesDepartment"), departments.map((each) => [each, each]))}
          {choice("lessonType", t(language, "coursesLessonType"), lessonTypes.map((each) => [each, lessonTypeName(each, language)]))}
          {choice("day", t(language, "blockedDay"), DAYS.map((day) => [day, t(language, day)]))}
          {time("from", t(language, "blockedStart"))}
          {time("until", t(language, "blockedEnd"))}
        </div>
      </div>

      <div className="mt-4 mb-2 flex min-h-6 flex-wrap items-baseline gap-x-4">
        <p role="status" data-courses-count="">
          {catalog.kind !== "served"
            ? null
            : offerings.length === 0
              ? whole(t(language, "coursesNone", { semester: semesterName }))
              : found.length === 0
                ? t(language, "catalogEmpty")
                : found.length === 1
                  ? t(language, "progressCoursesOne")
                  : t(language, "progressCoursesMany", { count: found.length })}
        </p>
        {Object.values(inForce).some((value) => value !== "") && (
          <button
            type="button"
            data-courses-clear=""
            onClick={() => {
              // the press takes the button away, and focus would fall to the top of the page
              searchBox.current?.focus();
              onShow({ filters: NO_FILTERS });
              setCleared(cleared + 1);
            }}
            className="link-button"
          >
            {t(language, "coursesClear")}
          </button>
        )}
      </div>
      <CatalogUnserved language={language} tokenHeld={tokenHeld} catalog={catalog} academicYear={academicYear} />
      {found.length > 0 && <FoundCourses language={language} at={at} filters={drawn} groupsAsked={asksOfGroups(known)} found={found} />}
    </>
  );
}

/** The Courses found, each a link to its page. Drawn again only when what is found is. */
const FoundCourses = memo(function FoundCourses({
  language,
  at,
  filters,
  groupsAsked,
  found,
}: {
  language: Language;
  at: SemesterInUrl;
  filters: Filters;
  groupsAsked: boolean;
  found: readonly FoundCourse[];
}): React.JSX.Element {
  const list = useRef<HTMLUListElement>(null);
  // back from a Course's page, the list is where it was left and the focus is on that Course
  useLayoutEffect(() => {
    const left = listLeft();
    if (left === undefined) return;
    window.scrollTo(0, left.top);
    [...list.current!.querySelectorAll("a")].find((link) => link.dataset.course === left.course)?.focus({ preventScroll: true });
  }, []);
  return (
    <ul ref={list} className="card-list">
      {found.map(({ courseNumber, offerings, groups, matching }) => {
        const url = coursesUrl({ at, filters, course: courseNumber });
        return (
          <li key={courseNumber}>
            <a
              href={url}
              data-course={courseNumber}
              onClick={onPlainClick(() => {
                leaveListAt({ course: courseNumber, top: window.scrollY });
                // by the filters of the address: a time this very press took is not drawn here yet (#588)
                goTo(coursesUrl({ at, filters: placeInUrl(pageUrl()).filters, course: courseNumber }));
              })}
              className="card-row"
            >
              <span className="min-w-0">
                <span className="font-semibold">{whole(courseName(offerings[0]!, language))}</span>{" "}
                {isYearLongCourse(offerings) && <YearLongTag language={language} />}
                <span className="block text-sm text-ink-soft">
                  {whole(courseNumber)} ·{" "}
                  {groupsAsked
                    ? t(language, "coursesGroupsMatching", { count: matching, total: groups })
                    : groupCount(language, groups)}
                </span>
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
});

/** The Courses screen's entry in the registry: after Progress, at `/courses`. */
export const COURSES_SCREEN: ScreenDefinition = {
  path: COURSES_PATH,
  label: "courses",
  plainLink: true,
  render: (props) => <CoursesScreen {...props} />,
};
