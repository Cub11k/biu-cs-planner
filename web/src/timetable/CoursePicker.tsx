import { useId, useState } from "react";
import { t, type Language } from "../i18n/strings.ts";
import { courseName, type Offering } from "./catalog.ts";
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
  selected: string | undefined;
  onSelect: (courseNumber: string) => void;
  /** The Courses already added to the Tray, whose Add control has nothing left to do. */
  added?: ReadonlySet<string>;
  /**
   * Adding a Course to the Tray of the Variant shown (#283), or `undefined` for *not now* — the
   * State File has not been read, so there is no revision to base the save on.
   */
  onAdd?: ((courseNumber: string) => void) | undefined;
};

/**
 * This year's Catalog for the Semester: searching it, looking at a Course's Groups on the week,
 * and adding a Course to the Tray.
 *
 * It sits under the Tray in the same column (#283, Layout E), which absorbed what this used to
 * stand in for: the Tray is the working set, and this is where a Course joins it. Choosing a
 * Course here still shows its Groups on the week, so a student can look before adding — and
 * picking one puts the Course in the Tray anyway, because a Course with a Pick always is.
 */
export function CoursePicker({
  language,
  offerings,
  picks,
  selected,
  onSelect,
  added = new Set<string>(),
  onAdd,
}: CoursePickerProps): React.JSX.Element {
  const [search, setSearch] = useState("");
  const searchId = useId();
  // by its place in the Catalog and not its course number: a Course can have two Offerings in one
  // Semester, and rows sharing a key are left in the list by React with a handler of an old render (#459)
  const matches = [...offerings.entries()].filter(([, offering]) => matchesSearch(offering, search));

  return (
    <div className="flex h-full flex-col gap-3">
      <h2 className="text-sm font-semibold">{t(language, "catalogHeading")}</h2>

      <label className="sr-only" htmlFor={searchId}>
        {t(language, "catalogSearch")}
      </label>
      <input
        id={searchId}
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder={t(language, "catalogSearch")}
        className="rounded-sm border border-rule bg-paper px-2 py-1 text-sm"
      />

      {picks === undefined && (
        <p data-picks-unread className="text-sm text-pencil">
          {t(language, "catalogPicksUnread")}
        </p>
      )}

      {matches.length === 0 ? (
        <p className="text-sm text-pencil">{t(language, "catalogEmpty")}</p>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-auto">
          {matches.map(([place, offering]) => {
            const chosen = picks === undefined ? undefined : picked(picks, offering.courseNumber, language);
            return (
            <li key={place} className="flex items-start gap-1">
              <button
                type="button"
                aria-pressed={offering.courseNumber === selected}
                onClick={() => onSelect(offering.courseNumber)}
                // `border-s-3` and not a box shadow: the marked edge has to be the start
                // edge, which is the right one in Hebrew.
                className={`min-w-0 flex-1 rounded-sm border bg-paper px-2.5 py-2 text-start text-sm ${
                  offering.courseNumber === selected ? "border-s-3 border-ink" : "border-rule"
                }`}
              >
                <span className="block font-medium">{courseName(offering, language)}</span>
                <span className="block text-xs text-pencil">
                  {offering.courseNumber} · {groupCount(language, offering.groups.length)}
                </span>
                {chosen === undefined ? null : (
                  <span className="mt-0.5 block text-xs font-medium text-ink-soft">
                    {t(language, "pickedLabel")} {chosen}
                  </span>
                )}
              </button>
              {/* the word and never the course number, so this row still names its Course once */}
              <button
                type="button"
                data-tray-add={offering.courseNumber}
                disabled={onAdd === undefined || added.has(offering.courseNumber)}
                aria-label={t(language, "trayAddCourse", { course: courseName(offering, language) })}
                onClick={() => onAdd?.(offering.courseNumber)}
                className="variant-action text-xs"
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
 * Type with no Pick is simply absent, and naming the ones still missing is the Tray's chip
 * per Lesson Type (docs/design.md, "Grid and Picks") rather than this line.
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
