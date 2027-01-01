import { useEffect, useRef, useState } from "react";
import { t, type Language } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { Pressable } from "../Pressable.tsx";
import { groupSaid as groupNamed, missingLessonType, newTimesClashWith, timesSaid, type NamedClash } from "./courses.ts";
import { inSentence } from "./CourseList.tsx";
import { listed } from "./ExamTimeline.tsx";
import { clashDays, dateSaid, examGaps, type ExamsState } from "./exams.ts";
import type { Semester } from "./catalog.ts";
import type { PickChange, TrayEntry, VariantWarning } from "./picks.ts";

export type WeekLineProps = {
  language: Language;
  /** The Tray, or `undefined` while it is not read, when nothing can be said of it. */
  tray: readonly TrayEntry[] | undefined;
  /** Whether what the Catalog has is known, without which what a Course misses is not. */
  catalogKnown: boolean;
  /** The Course that is open, which the entry for several Courses goes on from. */
  open?: string | undefined;
  clashes: readonly NamedClash[];
  /** The Picks that have moved or are gone (#586), and the Semester shown, which their times are of. */
  changes: readonly PickChange[];
  semester: Semester;
  /** The exam period, or `undefined` while the Tray is not read. */
  exams: ExamsState | undefined;
  variantWarnings: readonly VariantWarning[];
  nameOf: (courseNumber: string) => string;
  /** Without it, and `onExams`, the entries are said and open nothing. */
  onOpen?: (courseNumber: string) => void;
  /** Goes to the Exam Timeline or the Exam Calendar, whichever was shown last. */
  onExams?: () => void;
};

/**
 * The line under the week (#484): its Warnings, each opening the Course or the Exams it is
 * about (#485), and that the Exams could not be read. An edit's refusal is never here. The Courses that need a Group are one entry however many they are, so that a new Variant
 * keeps it to a line. A live region, since a Clash found is the answer to a click.
 *
 * On a phone it stays in sight over the week, so several entries are the first and how many there are,
 * until they are opened (#499). The style sheet is what folds them, and only at that width. One that
 * comes while they are folded is said in a live region beside the line (`useNews`).
 */
export function WeekLine({ language, tray, catalogKnown, open, clashes, changes, semester, exams, variantWarnings, nameOf, onOpen, onExams }: WeekLineProps): React.JSX.Element {
  const groupSaid = (group: NamedClash["group"]): string => groupNamed(language, group, nameOf);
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
    changes.length === 0 &&
    variantWarnings.length === 0 &&
    first === undefined &&
    examClashes.length === 0 &&
    tight === 0 &&
    // "nothing clashes" is said of the Exams too, so not before they are read (#184)
    (!ready || period !== undefined || exams?.kind === "none-picked");
  const entries = numbered([
    ...clashes.map((clash) => ({
      about: [clash.group, clash.with],
      said:
        "group" in clash.with
          ? t(language, "clashWithGroup", { group: groupSaid(clash.group), other: groupSaid(clash.with.group) })
          : t(language, "clashWithBlocked", {
              group: groupSaid(clash.group),
              label: clash.with.label || t(language, "blockedUnlabelled"),
            }),
      className: "text-red-pen",
      onClick: onOpen && (() => onOpen(clash.group.courseNumber)),
      data: { "data-clash": clash.key },
    })),
    ...examClashes.map((day) => ({
      about: [day.date, day.sittings.map((sitting) => sitting.courseNumber)],
      ofExams: true,
      said: t(language, "weekExamClash", {
        date: dateSaid(language, day.date),
        courses: listed(language, day.sittings.map((sitting) => nameOf(sitting.courseNumber))),
      }),
      className: "text-red-pen",
      onClick: onExams,
      data: { "data-exam-clash": day.date },
    })),
    ...changes.map((change) => {
      const group = groupSaid({ ...change, number: change.groupNumber });
      const clashesThen = change.kind === "moved" ? newTimesClashWith(language, change, nameOf) : [];
      return {
        about: [change.kind, change.courseNumber, change.lessonType, change.groupNumber],
        said: [
          change.kind === "gone"
            ? t(language, "weekPickGone", { group })
            : t(language, "weekPickMoved", { group, after: timesSaid(language, change, semester).after }),
          ...(clashesThen.length === 0 ? [] : [t(language, "pickMovedClashes", { what: listed(language, clashesThen) })]),
        ].join(" "),
        className: "text-warn",
        onClick: onOpen && (() => onOpen(change.courseNumber)),
        data: { "data-pick-change": change.kind },
      };
    }),
    // a Warning about the Variants and never a refusal: the edit that made it went through
    ...variantWarnings.map((warning) => ({
      about: warning,
      said: variantWarningSaid(language, warning),
      className: "text-warn",
    })),
    ...(first === undefined
      ? []
      : [
          {
            // one entry whatever it counts and names, which opening a Course alone can change
            about: "needs-group",
            said:
              need.length > 1
                ? t(language, "weekNeedGroups", { count: need.length })
                : t(language, "weekNeedsGroup", {
                    course: nameOf(first.courseNumber),
                    lessonType: inSentence(language, first.lessonType),
                  }),
            className: "text-warn",
            onClick: onOpen && (() => onOpen(first.courseNumber)),
            data: { "data-needs-group": need.length },
          },
        ]),
    ...(period === undefined || tight === 0
      ? []
      : [
          {
            about: ["exam-gaps", tight],
            ofExams: true,
            said:
              tight === 1
                ? t(language, "weekExamGapsOne", { spacing: period.spacingDays })
                : t(language, "weekExamGaps", { count: tight, spacing: period.spacingDays }),
            className: "text-warn",
            onClick: onExams,
            data: { "data-exam-gaps": tight },
          },
        ]),
    ...(exams?.kind === "unread"
      ? [
          {
            about: "exams-unread",
            ofExams: true,
            said: t(language, "examsUnread"),
            className: "text-ink-soft",
            onClick: onExams,
            data: { "data-exams-unread": "" },
          },
        ]
      : []),
  ]);
  const [unfolded, setUnfolded] = useState(false);
  // drawn to be looked at alone, as on the Overview, it is not over the week and has nothing to press
  const folds = entries.length > 1 && onOpen !== undefined;
  const [news, setNews] = useNews(entries, {
    folded: folds && !unfolded,
    trayRead: tray !== undefined,
    examsRead: exams !== undefined && exams.kind !== "loading",
  });
  return (
    <>
      <div
        role="group"
        aria-label={t(language, "weekLine")}
        aria-live="polite"
        className={`week-line ${folds && !unfolded ? "is-folded" : ""}`}
      >
        {folds && (
          <button
            type="button"
            data-week-line-fold=""
            aria-expanded={unfolded}
            onClick={() => {
              setUnfolded(!unfolded);
              setNews([]);
            }}
            className="link-button"
          >
            {unfolded ? t(language, "weekLineFold") : t(language, "weekLineUnfold", { count: entries.length })}
          </button>
        )}
        {entries.map(({ id, said, className, onClick, data }) => (
          <Pressable key={id} onClick={onClick} className={className} {...data}>
            {whole(said)}
          </Pressable>
        ))}
        {quiet && tray !== undefined && tray.length > 0 && (
          <AllSet language={language} catalogKnown={catalogKnown} known={ready} />
        )}
      </div>
      {onOpen !== undefined && (
        // where the line is not folded, it says all of this itself
        <div data-week-line-news="" aria-live="polite" className="week-line-news sr-only">
          {entries.map(({ id, said }) => news.includes(id) && <p key={id}>{said}</p>)}
        </div>
      )}
    </>
  );
}

/** One entry of the line, and what it is about: what tells it from the others in any language, and once the names are read. */
type Entry = {
  about: unknown;
  /** It comes with the exam period, which is read after the Tray. */
  ofExams?: boolean;
  said: string;
  className: string;
  onClick?: (() => void) | undefined;
  data?: Record<`data-${string}`, string | number>;
};

/** The entries with an id each: two about the same, as over two Blocked Times of one label, are numbered. */
function numbered(entries: readonly Entry[]): Array<Entry & { id: string }> {
  const times = new Map<string, number>();
  return entries.map((entry) => {
    const about = JSON.stringify(entry.about);
    const nth = (times.get(about) ?? 0) + 1;
    times.set(about, nth);
    return { ...entry, id: `${about} ${nth}` };
  });
}

/**
 * The ids of the entries that came while the line was folded over them (#522), for a screen reader to be
 * told in words: the line itself says only the first, and how many there are. What was there when the
 * Tray, or the exam period, was first read is not news.
 */
function useNews(
  entries: ReadonlyArray<Entry & { id: string }>,
  { folded, trayRead, examsRead }: { folded: boolean; trayRead: boolean; examsRead: boolean },
): [readonly string[], (news: readonly string[]) => void] {
  const [news, setNews] = useState<readonly string[]>([]);
  /** What was in the line last, the exam period's as it was last read: it is read again for a Variant renamed. */
  const last = useRef<{ ids: readonly string[]; exams: readonly string[] | undefined } | undefined>(undefined);
  const ids = entries.map(({ id }) => id);
  useEffect(() => {
    const before = last.current;
    last.current = trayRead
      ? { ids, exams: examsRead ? entries.filter(({ ofExams }) => ofExams).map(({ id }) => id) : before?.exams }
      : undefined;
    const hidden = entries.slice(1);
    const came =
      before === undefined || !folded
        ? []
        : hidden.filter(({ id, ofExams }) => (ofExams ? before.exams : before.ids)?.includes(id) === false);
    // one that has gone, or is the first now, is the line's own to say when it comes again
    setNews((held) => (came.length > 0 ? came.map(({ id }) => id) : held.filter((id) => hidden.some((entry) => entry.id === id))));
    // the entries by their ids: folding the line, or another language, brings none
  }, [ids.join("\n"), trayRead, examsRead]);
  return [news, setNews];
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
