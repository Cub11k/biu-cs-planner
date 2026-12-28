import { useId, useState } from "react";
import { t, type Language } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { courseName, type Offering } from "./catalog.ts";
import { isYearLongCourse, YearLongTag } from "./CourseList.tsx";
import { lessonTypeName } from "./lessonType.ts";
import type { GroupPick } from "./picks.ts";

export type CoursePickerProps = {
  language: Language;
  offerings: readonly Offering[];
  /**
   * Every Pick in the Variant, so a Course can show what is already chosen for it, or `undefined`
   * while they are not read — which the list says once, above itself, rather than drawing every
   * row as a Course with nothing picked (#119, #184).
   */
  picks: readonly GroupPick[] | undefined;
  /** Showing the Course, which saves nothing. */
  onOpen: (courseNumber: string) => void;
  /** The Courses already added to the Tray, whose Add control has nothing left to do. */
  added: ReadonlySet<string>;
  /**
   * Adding a Course to the Tray of the Variant shown (#283), or `undefined` for *not now* — the
   * State File has not been read, so there is no revision to base the save on.
   */
  onAdd: ((courseNumber: string) => void) | undefined;
};

/**
 * The Catalog search inside "Add a course" (#484): a row opens the Course to look at, which saves
 * nothing, and its Add puts it in the Tray. A Course is listed once however many Offerings it has in
 * this Semester, since opening it shows the Groups of them all (#459).
 */
export function CoursePicker({
  language,
  offerings,
  picks,
  onOpen,
  added,
  onAdd,
}: CoursePickerProps): React.JSX.Element {
  const [search, setSearch] = useState("");
  const searchId = useId();
  const courses = new Map<string, Offering[]>();
  for (const offering of offerings) {
    courses.set(offering.courseNumber, [...(courses.get(offering.courseNumber) ?? []), offering]);
  }
  const matches = [...courses].filter(([, given]) => given.some((offering) => matchesSearch(offering, search)));

  return (
    <div className="flex flex-col gap-3">
      <label className="sr-only" htmlFor={searchId}>
        {t(language, "catalogSearch")}
      </label>
      <input
        id={searchId}
        type="search"
        data-autofocus=""
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder={t(language, "catalogSearch")}
        className="field w-full"
      />

      {picks === undefined && (
        <p data-picks-unread className="text-sm text-ink-soft">
          {t(language, "catalogPicksUnread")}
        </p>
      )}

      {matches.length === 0 ? (
        <p className="text-ink-soft">{t(language, "catalogEmpty")}</p>
      ) : (
        <ul className="card-list">
          {matches.map(([courseNumber, given]) => {
            const name = courseName(given[0]!, language);
            const chosen = picks === undefined ? undefined : picked(picks, courseNumber, language);
            return (
              <li key={courseNumber} data-catalog-course={courseNumber} className="flex items-center pe-3">
                <button type="button" onClick={() => onOpen(courseNumber)} className="card-row min-w-0 flex-1">
                  <span className="min-w-0">
                    <span className="font-semibold">{whole(name)}</span>{" "}
                    {isYearLongCourse(given) && <YearLongTag language={language} />}
                    <span className="block text-sm text-ink-soft">
                      {whole(courseNumber)} ·{" "}
                      {groupCount(language, given.reduce((sum, offering) => sum + offering.groups.length, 0))}
                    </span>
                    {chosen === undefined ? null : (
                      <span className="block text-sm text-ink-soft">
                        {t(language, "pickedLabel")} {chosen}
                      </span>
                    )}
                  </span>
                </button>
                {/* the word and never the course number, so this row still names its Course once */}
                <button
                  type="button"
                  data-tray-add={courseNumber}
                  disabled={onAdd === undefined || added.has(courseNumber)}
                  aria-label={t(language, "trayAddCourse", { course: name })}
                  onClick={() => onAdd?.(courseNumber)}
                  className="button"
                >
                  {t(language, "trayAdd")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * What is picked for one Course, as "Lecture 01 · Tirgul 03", or nothing when it has no
 * Pick. One Pick per Lesson Type, so there is one entry per Lesson Type chosen — a Lesson
 * Type with no Pick is simply absent, and naming the one still missing is the Course list's.
 */
function picked(
  picks: readonly GroupPick[],
  courseNumber: string,
  language: Language,
): string | undefined {
  const mine = picks.filter((pick) => pick.courseNumber === courseNumber);
  if (mine.length === 0) return undefined;

  return mine
    .map((pick) => `${lessonTypeName(pick.lessonType, language)} ${pick.groupNumber}`)
    .join(" · ");
}

/** One Group is not "1 groups", and Hebrew's singular is a different word again. */
function groupCount(language: Language, count: number): string {
  return count === 1
    ? t(language, "groupsCountOne")
    : t(language, "groupsCount", { count });
}

/** Course number or either name; the student types whichever they remember. */
function matchesSearch(offering: Offering, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (needle === "") return true;

  return [offering.courseNumber, offering.nameHebrew, offering.nameEnglish ?? ""].some((field) =>
    field.toLowerCase().includes(needle),
  );
}
