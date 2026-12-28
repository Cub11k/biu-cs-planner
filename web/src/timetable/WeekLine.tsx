import { useState } from "react";
import { t, type Language } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { Pressable } from "../Pressable.tsx";
import { missingLessonType, type NamedClash } from "./courses.ts";
import { inSentence } from "./CourseList.tsx";
import { listed } from "./ExamTimeline.tsx";
import { clashDays, dateSaid, examGaps, type ExamsState } from "./exams.ts";
import { lessonTypeName } from "./lessonType.ts";
import type { TrayEntry, VariantWarning } from "./picks.ts";

export type WeekLineProps = {
  language: Language;
  /** The Tray, or `undefined` while it is not read, when nothing can be said of it. */
  tray: readonly TrayEntry[] | undefined;
  /** Whether what the Catalog has is known, without which what a Course misses is not. */
  catalogKnown: boolean;
  /** The Course that is open, which the entry for several Courses goes on from. */
  open?: string | undefined;
  clashes: readonly NamedClash[];
  /** The exam period, or `undefined` while the Tray is not read. */
  exams: ExamsState | undefined;
  variantWarnings: readonly VariantWarning[];
  nameOf: (courseNumber: string) => string;
  /** Without it, and `onExams`, the entries are said and open nothing. */
  onOpen?: (courseNumber: string) => void;
  /** Goes to the Exam Timeline. */
  onExams?: () => void;
};

/**
 * The line under the week (#484): its Warnings, each opening the Course or the Exam Timeline it is
 * about (#485), and that the Exams could not be read. An edit's refusal is never here. The Courses that need a Group are one entry however many they are, so that a new Variant
 * keeps it to a line. A live region, since a Clash found is the answer to a click.
 *
 * On a phone it stays in sight over the week, so several entries are the first and how many there are,
 * until they are opened (#499). The style sheet is what folds them, and only at that width.
 */
export function WeekLine({ language, tray, catalogKnown, open, clashes, exams, variantWarnings, nameOf, onOpen, onExams }: WeekLineProps): React.JSX.Element {
  const groupSaid = ({ courseNumber, lessonType, number }: NamedClash["group"]): string =>
    `${nameOf(courseNumber)} ${lessonTypeName(lessonType, language)} ${number}`;
  const need = (tray ?? []).flatMap((entry) => {
    const lessonType = missingLessonType(entry);
    return lessonType === undefined ? [] : [{ courseNumber: entry.courseNumber, lessonType }];
  });
  const first = need[(need.findIndex(({ courseNumber }) => courseNumber === open) + 1) % need.length];
  const period = exams?.kind === "served" ? exams.period : undefined;
  const examClashes = period === undefined ? [] : clashDays(period);
  const tight = period === undefined ? 0 : examGaps(period).filter((gap) => gap.tight).length;
  const ready = (tray ?? []).every((entry) => entry.complete === true);
  const quiet =
    clashes.length === 0 &&
    variantWarnings.length === 0 &&
    first === undefined &&
    examClashes.length === 0 &&
    tight === 0 &&
    // "nothing clashes" is said of the Exams too, so not before they are read (#184)
    (!ready || period !== undefined || exams?.kind === "none-picked");
  const [unfolded, setUnfolded] = useState(false);
  const count =
    clashes.length +
    examClashes.length +
    variantWarnings.length +
    [first !== undefined, tight > 0, exams?.kind === "unread"].filter(Boolean).length;
  // drawn to be looked at alone, as on the Overview, it is not over the week and has nothing to press
  const folds = count > 1 && onOpen !== undefined;
  return (
    <div
      role="group"
      aria-label={t(language, "weekLine")}
      aria-live="polite"
      className={`week-line ${folds && !unfolded ? "is-folded" : ""}`}
    >
      {folds && (
        <button type="button" data-week-line-fold="" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)} className="link-button">
          {unfolded ? t(language, "weekLineFold") : t(language, "weekLineUnfold", { count })}
        </button>
      )}
      {clashes.map((clash) => (
        <Pressable
          key={clash.key}
          data-clash={clash.key}
          onClick={onOpen && (() => onOpen(clash.group.courseNumber))}
          className="text-red-pen"
        >
          {whole(
            "group" in clash.with
              ? t(language, "clashWithGroup", { group: groupSaid(clash.group), other: groupSaid(clash.with.group) })
              : t(language, "clashWithBlocked", {
                  group: groupSaid(clash.group),
                  label: clash.with.label || t(language, "blockedUnlabelled"),
                }),
          )}
        </Pressable>
      ))}
      {examClashes.map((day) => (
        <Pressable key={day.date} data-exam-clash={day.date} onClick={onExams} className="text-red-pen">
          {whole(
            t(language, "weekExamClash", {
              date: dateSaid(language, day.date),
              courses: listed(language, day.sittings.map((sitting) => nameOf(sitting.courseNumber))),
            }),
          )}
        </Pressable>
      ))}
      {/* a Warning about the Variants and never a refusal: the edit that made it went through */}
      {variantWarnings.map((warning) => (
        <span key={`${warning.kind}:${"name" in warning ? warning.name : ""}`} className="text-warn">
          {variantWarningSaid(language, warning)}
        </span>
      ))}
      {first !== undefined && (
        <Pressable data-needs-group={need.length} onClick={onOpen && (() => onOpen(first.courseNumber))} className="text-warn">
          {whole(
            need.length > 1
              ? t(language, "weekNeedGroups", { count: need.length })
              : t(language, "weekNeedsGroup", {
                  course: nameOf(first.courseNumber),
                  lessonType: inSentence(language, first.lessonType),
                }),
          )}
        </Pressable>
      )}
      {period !== undefined && tight > 0 && (
        <Pressable data-exam-gaps={tight} onClick={onExams} className="text-warn">
          {tight === 1
            ? t(language, "weekExamGapsOne", { spacing: period.spacingDays })
            : t(language, "weekExamGaps", { count: tight, spacing: period.spacingDays })}
        </Pressable>
      )}
      {exams?.kind === "unread" && (
        <Pressable data-exams-unread="" onClick={onExams} className="text-ink-soft">
          {t(language, "examsUnread")}
        </Pressable>
      )}
      {quiet && tray !== undefined && tray.length > 0 && (
        <AllSet language={language} catalogKnown={catalogKnown} known={ready} />
      )}
    </div>
  );
}

/** With nothing to warn of: that all is well, or that nobody can say so. */
function AllSet({ language, catalogKnown, known }: { language: Language; catalogKnown: boolean; known: boolean }): React.JSX.Element {
  return known ? (
    <span className="text-ok">{t(language, "weekAllSet")}</span>
  ) : (
    <span className="text-ink-soft">{t(language, catalogKnown ? "weekMissingUnknown" : "weekMissingNoCatalog")}</span>
  );
}

/** What a Variant Warning says. The name is the student's own text and is shown as written. */
function variantWarningSaid(language: Language, warning: VariantWarning): string {
  switch (warning.kind) {
    case "variant-name-not-unique":
      return t(language, "variantNameNotUnique", { name: warning.name });
    case "primary-variant-not-unique":
      return t(language, "variantPrimaryNotUnique");
    // only a hand-edited file holds two (#297): marking one clears the others
    case "registered-variant-not-unique":
      return t(language, "variantRegisteredNotUnique");
  }
}
