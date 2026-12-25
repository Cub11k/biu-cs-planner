import { t, type Language } from "../i18n/strings.ts";
import { missingLessonType, type NamedClash } from "./courses.ts";
import { inSentence } from "./CourseList.tsx";
import { lessonTypeName } from "./lessonType.ts";
import type { TrayEntry, VariantWarning } from "./picks.ts";

export type WeekLineProps = {
  language: Language;
  /** The Tray, or `undefined` while it is not read, when nothing can be said of it. */
  tray: readonly TrayEntry[] | undefined;
  /** Whether what the Catalog has is known, without which what a Course misses is not. */
  catalogKnown: boolean;
  /** The Course that is open, which the entry for several Courses goes on from. */
  open: string | undefined;
  clashes: readonly NamedClash[];
  variantWarnings: readonly VariantWarning[];
  nameOf: (courseNumber: string) => string;
  onOpen: (courseNumber: string) => void;
};

/**
 * The line under the week (#484): its Warnings, each opening the Course it is about, and never a
 * refusal. The Courses that need a Group are one entry however many they are, so that a new Variant
 * keeps it to a line. A live region, since a Clash found is the answer to a click.
 */
export function WeekLine({ language, tray, catalogKnown, open, clashes, variantWarnings, nameOf, onOpen }: WeekLineProps): React.JSX.Element {
  const groupSaid = ({ courseNumber, lessonType, number }: NamedClash["group"]): string =>
    `${nameOf(courseNumber)} ${lessonTypeName(lessonType, language)} ${number}`;
  const need = (tray ?? []).flatMap((entry) => {
    const lessonType = missingLessonType(entry);
    return lessonType === undefined ? [] : [{ courseNumber: entry.courseNumber, lessonType }];
  });
  const first = need[(need.findIndex(({ courseNumber }) => courseNumber === open) + 1) % need.length];
  const quiet = clashes.length === 0 && variantWarnings.length === 0 && first === undefined;
  return (
    <div role="group" aria-label={t(language, "weekLine")} aria-live="polite" className="week-line">
      {clashes.map((clash) => (
        <button
          key={clash.key}
          type="button"
          data-clash={clash.key}
          onClick={() => onOpen(clash.group.courseNumber)}
          className="text-red-pen"
        >
          {"group" in clash.with
            ? t(language, "clashWithGroup", { group: groupSaid(clash.group), other: groupSaid(clash.with.group) })
            : t(language, "clashWithBlocked", {
                group: groupSaid(clash.group),
                label: clash.with.label || t(language, "blockedUnlabelled"),
              })}
        </button>
      ))}
      {/* a Warning about the Variants and never a refusal: the edit that made it went through */}
      {variantWarnings.map((warning) => (
        <span key={`${warning.kind}:${"name" in warning ? warning.name : ""}`} className="text-warn">
          {variantWarningSaid(language, warning)}
        </span>
      ))}
      {first !== undefined && (
        <button type="button" data-needs-group={need.length} onClick={() => onOpen(first.courseNumber)} className="text-warn">
          {need.length > 1
            ? t(language, "weekNeedGroups", { count: need.length })
            : t(language, "weekNeedsGroup", {
                course: nameOf(first.courseNumber),
                lessonType: inSentence(language, first.lessonType),
              })}
        </button>
      )}
      {quiet && tray !== undefined && tray.length > 0 && (
        <AllSet language={language} catalogKnown={catalogKnown} known={tray.every((entry) => entry.complete === true)} />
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
