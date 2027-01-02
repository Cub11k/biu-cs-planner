import { useEffect, useId, useRef } from "react";
import { t, type Language } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { isUntimedIn, meetingsInSemester, type Offering, type Semester } from "./catalog.ts";
import { isYearLong, newTimesClashWith, timesSaid } from "./courses.ts";
import { creditsSaid, isYearLongCourse, YearLongTag } from "./CourseList.tsx";
import { listed } from "./ExamTimeline.tsx";
import { focusWhenLost } from "./focus.ts";
import { inLessonOrder, lessonSlot, lessonTypeName } from "./lessonType.ts";
import type { PickChange, TrayEntry } from "./picks.ts";
import { PlanLink } from "./PlanLink.tsx";
import { groupKey, offeringGroupKey, type BusyWith, type WeekGroup } from "./week.ts";

export type CoursePanelProps = {
  language: Language;
  semester: Semester;
  courseNumber: string;
  name: string;
  /** Every Offering the Course has in this Semester; none when the Catalog does not have it. */
  offerings: readonly Offering[];
  /** Whether the Catalog was read, without which "not in it" is not known. */
  catalogRead: boolean;
  /** Its Tray entry, or `undefined` when it is not in the Tray and the student is only looking. */
  entry: TrayEntry | undefined;
  /** Whether the Tray was read at all, without which "only looking" is not known. */
  trayRead: boolean;
  /** The Course's Groups as the week draws them. */
  groups: readonly WeekGroup[];
  onPick: (group: WeekGroup) => void;
  /** The Group pointed at, by `offeringGroupKey`, here or on the week, and pointing at one. */
  highlighted: string | undefined;
  onHighlight: (offeringGroupKey: string | undefined) => void;
  nameOf: (courseNumber: string) => string;
  /** Recording a moved Pick at its Group's new times (#586), or `undefined` for *not now*. */
  onNewTimes: ((group: WeekGroup) => void) | undefined;
  onBack: () => void;
  /** Adding it and taking it out, or `undefined` for *not now*: there is no revision to base it on. */
  onAdd: (() => void) | undefined;
  onRemove: (() => void) | undefined;
};

/**
 * One Course in place of the list (#484): its Groups by Lesson Type, each with its time, who teaches it
 * and in words what it Clashes with. Opening it saves nothing. The same Groups are on the week, and
 * pressing one here is pressing it there.
 */
export function CoursePanel(props: CoursePanelProps): React.JSX.Element {
  const { language, semester, courseNumber, name, offerings, entry, groups } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  // the row, the tile or the dialog that opened it is gone or elsewhere, and this is what it asked for
  useEffect(() => heading.current?.focus(), [courseNumber]);
  /** The Group whose new times were taken, whose button leaves with the answer. */
  const took = useRef<string>(undefined);
  useEffect(() => {
    const taken = groups.find((group) => groupKey(group) === took.current);
    if (took.current === undefined || taken?.change?.kind === "moved") return;
    focusWhenLost(document.querySelector<HTMLElement>(`[data-group="${CSS.escape(took.current)}"]`), heading.current);
    took.current = undefined;
  }, [groups]);
  const lessonTypes = [...new Set(inLessonOrder(groups).map((group) => group.lessonType))];
  const credits = offerings[0]?.credits;
  const yearLong = isYearLongCourse(offerings);
  // of a Course given both over the year and in one Semester, which Groups are which is said on each
  const mixed = !yearLong && offerings.some(isYearLong);
  const yearLongGroups = new Set(
    mixed
      ? offerings.filter(isYearLong).flatMap((each) => each.groups.map((group) => groupKey({ courseNumber, ...group })))
      : [],
  );
  return (
    <section data-course-panel={courseNumber} aria-labelledby="course-panel-name" className="flex flex-col">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <button type="button" data-course-back="" onClick={props.onBack} className="link-button">
          {t(language, "courseBack")}
        </button>
        {/* one here only because the Plan has it is the Plan's to take out (ADR-0008) */}
        {entry !== undefined && !entry.origins.every((why) => why === "planned") && (
          <button
            type="button"
            data-tray-remove={courseNumber}
            disabled={props.onRemove === undefined}
            onClick={props.onRemove}
            className="link-button text-sm"
          >
            {t(language, "trayRemove")}
          </button>
        )}
      </div>
      <h2 id="course-panel-name" ref={heading} tabIndex={-1} className="text-lg font-semibold">
        {whole(name)} {yearLong && <YearLongTag language={language} />}
      </h2>
      <p className="text-sm text-ink-soft">
        <bdi>{whole(courseNumber)}</bdi>
        {credits?.known === true &&
          credits.total !== undefined &&
          `, ${yearLong ? t(language, "courseCreditsYear", { count: credits.total }) : creditsSaid(language, credits.total)}`}
      </p>
      {props.trayRead && entry === undefined && (
        <div className="note mt-2.5">
          <p>{t(language, "courseLooking")}</p>
          <button
            type="button"
            data-tray-add={courseNumber}
            disabled={props.onAdd === undefined}
            onClick={() => {
              // the press takes the button away, and focus would fall to the top of the page
              heading.current?.focus();
              props.onAdd?.();
            }}
            className="button is-main"
          >
            {t(language, "courseAdd")}
          </button>
        </div>
      )}
      {entry !== undefined && entry.origins.every((why) => why === "planned") && (
        <p className="note mt-2.5" data-from-plan="">
          {t(language, "courseFromPlan")} <PlanLink language={language} />
        </p>
      )}
      {props.catalogRead && offerings.length === 0 && (
        <p className="mt-3 text-ink-soft">{t(language, "trayChipsUnknown")}</p>
      )}
      {lessonTypes.map((lessonType) => (
        <section key={lessonType} aria-label={lessonTypeName(lessonType, language)}>
          <h3 className="mt-4 mb-2 font-semibold">{lessonTypeName(lessonType, language)}</h3>
          <ul className="card-list">
            {groups
              .filter((group) => group.lessonType === lessonType)
              .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
              .map((group, index, all) => {
                const key = offeringGroupKey(group);
                return (
                  <li key={`${key}|${all.slice(0, index).filter((other) => offeringGroupKey(other) === key).length}`}>
                    <button
                      type="button"
                      data-group={groupKey(group)}
                      data-lesson-slot={lessonSlot(group.lessonType)}
                      // a toggle and not a radio: pressing the one picked takes the Pick back, and
                      // `mixed` while the Picks are unread, as on the week (#111)
                      aria-pressed={group.picked ?? "mixed"}
                      aria-busy={group.picked === undefined}
                      onClick={() => props.onPick(group)}
                      onMouseEnter={() => props.onHighlight(key)}
                      onMouseLeave={() => props.onHighlight(undefined)}
                      onFocus={() => props.onHighlight(key)}
                      onBlur={() => props.onHighlight(undefined)}
                      className={`group-row ${key === props.highlighted ? "is-highlighted" : ""}`}
                    >
                      <span aria-hidden="true" className="group-dot" />
                      <span className="min-w-0">
                        <span className="font-semibold">
                          <Times language={language} group={group} semester={semester} />
                        </span>{" "}
                        {(group.semesters === undefined ? yearLongGroups.has(groupKey(group)) : mixed && isYearLong({ semesters: group.semesters })) && <YearLongTag language={language} />}
                        <span className="block text-sm text-ink-soft">
                          {/* a lecturer's name comes in Hebrew, whatever the direction of the line */}
                          {group.lecturers?.map((lecturer) => (
                            <span key={lecturer}>
                              <bdi>{lecturer}</bdi>,{" "}
                            </span>
                          ))}
                          {t(language, "groupNumber", { number: group.number })}
                        </span>
                        {group.clashesWith !== undefined && group.clashesWith.length > 0 && (
                          <span className="block text-sm text-red-pen" data-clashes-with="">
                            {whole(
                              t(language, "groupClashes", {
                                what: group.clashesWith.map((busy) => busySaid(language, busy)).join("; "),
                              }),
                            )}
                          </span>
                        )}
                        {group.change !== undefined && (
                          <span className="block text-sm text-warn" data-pick-change={group.change.kind}>
                            {t(language, group.change.kind === "moved" ? "pickMoved" : "pickGone")}
                          </span>
                        )}
                      </span>
                    </button>
                    {group.change !== undefined && (
                      <ChangedNote
                        language={language}
                        semester={semester}
                        change={group.change}
                        nameOf={props.nameOf}
                        others={groups.some((other) => other.lessonType === group.lessonType && other !== group)}
                        onNewTimes={
                          props.onNewTimes &&
                          (() => {
                            took.current = groupKey(group);
                            props.onNewTimes?.(group);
                          })
                        }
                      />
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </section>
  );
}

/** Under a changed Pick (#586): the old times and the new ones, what those would Clash with, and what can be done. */
function ChangedNote({
  language,
  semester,
  change,
  nameOf,
  others,
  onNewTimes,
}: {
  language: Language;
  semester: Semester;
  change: PickChange;
  nameOf: (courseNumber: string) => string;
  /** Whether there is another Group of its Lesson Type to choose. */
  others: boolean;
  onNewTimes: (() => void) | undefined;
}): React.JSX.Element {
  const timesId = useId();
  if (change.kind === "gone") {
    return (
      <p className="note m-2" data-change-note="">
        {t(language, others ? "pickGoneWhatNow" : "pickGoneNoOther")}
      </p>
    );
  }
  const clashes = newTimesClashWith(language, change, nameOf);
  return (
    <div className="note m-2" data-change-note="">
      <p id={timesId}>{whole(t(language, "pickMovedTimes", timesSaid(language, change, semester)))}</p>
      {clashes.length > 0 && (
        <p>{whole(t(language, "pickMovedClashes", { what: listed(language, clashes) }))}</p>
      )}
      <button type="button" data-new-times="" aria-describedby={timesId} disabled={onNewTimes === undefined} onClick={onNewTimes} className="button">
        {t(language, "pickUseNewTimes")}
      </button>
    </div>
  );
}

const busySaid = (language: Language, busy: BusyWith): string =>
  "label" in busy
    ? busy.label || t(language, "blockedUnlabelled")
    : t(language, "groupClashesWith", { course: busy.courseName, lessonType: lessonTypeName(busy.lessonType, language) });

/** "Monday 16:00–19:00", every Meeting it has in this Semester. */
export function Times({
  language,
  group,
  semester,
}: {
  language: Language;
  group: Pick<WeekGroup, "meetings">;
  semester: Semester;
}): React.JSX.Element {
  if (isUntimedIn(group, semester)) return <>{t(language, "noFixedTime")}</>;
  return (
    <>
      {meetingsInSemester(group, semester).map((meeting, index) => (
        <span key={index}>
          {index > 0 && ", "}
          {t(language, meeting.day)}{" "}
          {/* isolated, as on the week: a dash between two times is bidi-neutral */}
          <bdi dir="ltr">
            {meeting.start}–{meeting.end}
          </bdi>
        </span>
      ))}
    </>
  );
}
