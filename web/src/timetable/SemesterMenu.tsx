import { DIRECTION, t, type Language, type StringKey } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { academicYearSpan } from "./calendar.ts";
import type { Semester } from "./catalog.ts";
import { Menu } from "./Menu.tsx";

export const SEMESTERS: readonly Semester[] = ["fall", "spring", "summer"];

export const SEMESTER_STRING = {
  fall: "semesterFall",
  spring: "semesterSpring",
  summer: "semesterSummer",
} as const satisfies Record<Semester, StringKey>;

/** "Semester B, 2026-27". */
export const semesterSaid = (language: Language, academicYear: number, semester: Semester): string =>
  t(language, "semesterShown", {
    semester: t(language, SEMESTER_STRING[semester]),
    year: t(language, "academicYear", academicYearSpan(academicYear)),
  });

export type SemesterMenuProps = {
  language: Language;
  academicYear: number;
  semester: Semester;
  /** Showing another Semester, or another Academic Year: view state, never a State File edit. */
  onShow: (academicYear: number, semester: Semester) => void;
};

/**
 * Which Semester the Timetable is of, and the menu that changes it (#484, #418): the year's three
 * Semesters, and a step to the year either side. A year with no Catalog is the side pane's to say, not
 * a reason to stop here. A step leaves the menu open, since the Semester is often chosen next.
 */
export function SemesterMenu({ language, academicYear, semester, onShow }: SemesterMenuProps): React.JSX.Element {
  // an arrow that points back in the reading direction
  const [back, forward] = DIRECTION[language] === "rtl" ? ["→", "←"] : ["←", "→"];
  return (
    <Menu
      name="semester"
      openerClass="semester-opener"
      opener={
        <>
          <span data-semester-shown={semester}>{whole(semesterSaid(language, academicYear, semester))}</span>{" "}
          <span aria-hidden="true">▾</span>
        </>
      }
    >
      {(close) => (
        <>
          {SEMESTERS.map((each) => (
            <button
              key={each}
              type="button"
              data-semester={each}
              aria-current={each === semester ? "true" : undefined}
              onClick={() => {
                close();
                if (each !== semester) onShow(academicYear, each);
              }}
              className="menu-item"
            >
              {t(language, SEMESTER_STRING[each])}
            </button>
          ))}
          <div role="group" aria-label={t(language, "yearControl")} className="menu-section flex items-center gap-1">
            <button
              type="button"
              data-year-step="previous"
              aria-label={t(language, "yearPrevious")}
              onClick={() => onShow(academicYear - 1, semester)}
              className="icon-button"
            >
              {back}
            </button>
            <span data-year-shown="" className="flex-1 text-center">
              {whole(t(language, "academicYear", academicYearSpan(academicYear)))}
            </span>
            <button
              type="button"
              data-year-step="next"
              aria-label={t(language, "yearNext")}
              onClick={() => onShow(academicYear + 1, semester)}
              className="icon-button"
            >
              {forward}
            </button>
          </div>
        </>
      )}
    </Menu>
  );
}
