import { t, type Language } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { isYearLong, missingLessonType } from "./courses.ts";
import type { Offering } from "./catalog.ts";
import { inLessonOrder, lessonTypeName } from "./lessonType.ts";
import type { PickChange, TrayEntry } from "./picks.ts";

/** "5 credits". */
export const creditsSaid = (language: Language, count: number): string =>
  count === 1 ? t(language, "courseCreditsOne") : t(language, "courseCredits", { count });

/** Whether every Offering the Course has here is given over the year. */
export const isYearLongCourse = (offerings: readonly Offering[]): boolean =>
  offerings.length > 0 && offerings.every(isYearLong);

export function YearLongTag({ language }: { language: Language }): React.JSX.Element {
  return (
    <span className="tag is-plain" data-year-long="">
      {t(language, "trayYearLong")}
    </span>
  );
}

export type CourseListProps = {
  language: Language;
  /** The Tray as the server derived it (#283). */
  tray: readonly TrayEntry[];
  offeringsOf: (courseNumber: string) => readonly Offering[];
  /** Whether what the Catalog has is known, without which "not in it" is not. */
  catalogKnown: boolean;
  /** The Courses a Clash touches. */
  clashing: ReadonlySet<string>;
  /** The Picks that have moved or are gone (#586). */
  changes: readonly PickChange[];
  /** The Course name to show; its number when nothing can name it. */
  nameOf: (courseNumber: string) => string;
  onOpen: (courseNumber: string) => void;
};

/**
 * The Tray's Courses (#484; docs/design.md, "Grid and Picks"): one row each, with the Groups picked and
 * the one thing it still needs. It decides nothing: what each needs is the server's derivation
 * (`trayEntries` in `core`), and pressing a row opens the Course.
 */
export function CourseList({ language, tray, offeringsOf, catalogKnown, clashing, changes, nameOf, onOpen }: CourseListProps): React.JSX.Element {
  return (
    <ul className="card-list">
      {tray.map((entry) => {
        const picked = inLessonOrder(entry.chips).filter((chip) => chip.groupNumber !== undefined);
        const changed = changes.filter((change) => change.courseNumber === entry.courseNumber);
        return (
          <li
            key={entry.courseNumber}
            className="tray-entry"
            data-course={entry.courseNumber}
            data-complete={entry.complete === null ? "unknown" : String(entry.complete)}
          >
            <button type="button" onClick={() => onOpen(entry.courseNumber)} className="card-row">
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{whole(nameOf(entry.courseNumber))}</span>{" "}
                {isYearLongCourse(offeringsOf(entry.courseNumber)) && <YearLongTag language={language} />}
                {/* a Group that is gone is said below, so with it alone "nothing picked" would contradict */}
                {(picked.length > 0 || changed.length === 0) && (
                  <span className="block text-sm text-ink-soft">
                    {picked.length === 0
                      ? t(language, "trayNothingPicked")
                      : picked.map((chip) => `${lessonTypeName(chip.lessonType, language)} ${chip.groupNumber}`).join(", ")}
                  </span>
                )}
                {changed.map(({ kind, lessonType, groupNumber }) => (
                  <span key={`${lessonType} ${groupNumber}`} className="block text-sm text-warn" data-pick-change={kind}>
                    {t(language, kind === "moved" ? "trayPickMoved" : "trayPickGone", {
                      group: `${lessonTypeName(lessonType, language)} ${groupNumber}`,
                    })}
                  </span>
                ))}
              </span>
              <Needs language={language} entry={entry} catalogKnown={catalogKnown} clashes={clashing.has(entry.courseNumber)} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** What the Course still needs, the first that holds: the Catalog, a Clash to settle, a Lesson Type to pick. */
function Needs({
  language,
  entry,
  catalogKnown,
  clashes,
}: {
  language: Language;
  entry: TrayEntry;
  catalogKnown: boolean;
  clashes: boolean;
}): React.JSX.Element | null {
  if (!entry.known && catalogKnown) return <span className="tag is-plain">{t(language, "trayNotInCatalog")}</span>;
  if (clashes) return <span className="tag is-clash">{t(language, "trayClash")}</span>;
  const missing = missingLessonType(entry);
  if (missing !== undefined) {
    return <span className="tag is-warn">{t(language, "trayPick", { lessonType: inSentence(language, missing) })}</span>;
  }
  return entry.complete === true ? (
    <span className="tag is-ok">
      <span aria-hidden="true">✓</span>
      <span className="sr-only">{t(language, "trayReady")}</span>
    </span>
  ) : null;
}

/** A Lesson Type inside a sentence: "pick: tirgul". */
export const inSentence = (language: Language, lessonType: string): string =>
  lessonTypeName(lessonType, language).toLowerCase();
