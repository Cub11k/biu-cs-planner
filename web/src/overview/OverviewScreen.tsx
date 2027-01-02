import { useCallback, useLayoutEffect, useState } from "react";
import { api } from "../api.ts";
import type { ScreenDefinition, ScreenProps } from "../AppShell.tsx";
import { keepOverUnreachable, useEditing } from "../editing.ts";
import { t } from "../i18n/strings.ts";
import { PLAN_SCREEN, PlanEmpty, planOnceCohortRead, planShown, PlanWarnings, PlanYears, readPlan, unreadSaid, useChoices } from "../plan/PlanScreen.tsx";
import type { CourseFacts, PlanResult } from "../plan/plan.ts";
import { readCourses, useRead } from "../plan/useRead.ts";
import { isolated, namesFor } from "../progress/names.ts";
import { ProgramCredits, ProgramSection, RequirementRow } from "../progress/ProgramView.tsx";
import {
  programTitle,
  PROGRESS_SCREEN,
  progressWarnings,
  readProgress,
  statusSaid,
  Unevaluated,
  useRequirementsFiles,
} from "../progress/ProgressScreen.tsx";
import { standingOf, type EvaluatedProgram, type ProgramProgress } from "../progress/progress.ts";
import { Warnings } from "../progress/said.tsx";
import { academicYearOf, academicYearSpan, semesterOf } from "../timetable/calendar.ts";
import { CatalogAccount, catalogKnown, type CatalogState } from "../timetable/CatalogPane.tsx";
import { courseNameIn } from "../timetable/catalog.ts";
import { namedClashes } from "../timetable/courses.ts";
import { ExamTimeline } from "../timetable/ExamTimeline.tsx";
import { fetchOfferings } from "../timetable/offerings.ts";
import { fetchTimetable } from "../timetable/picks.ts";
import { SemesterMenu } from "../timetable/SemesterMenu.tsx";
import { WeekUnread } from "../timetable/TimetableNotices.tsx";
import { keepReadWeek } from "../timetable/TimetableScreen.tsx";
import { useExams } from "../timetable/useExams.ts";
import { keepVariantInUrl, pageUrl, semesterInUrl, timetableUrl, type SemesterInUrl } from "../timetable/variantUrl.ts";
import { blockedTiles, clashingGroups, hourRange, tilesFor, weekGroups } from "../timetable/week.ts";
import { HOUR_PX, WeekGrid } from "../timetable/WeekGrid.tsx";
import { WeekLine } from "../timetable/WeekLine.tsx";
import { Pane } from "./Pane.tsx";

/**
 * The Overview (#488, `docs/design.md` "Screens"): the week, the exams, the Plan and Progress at once,
 * to look at. Nothing here edits. Each pane reads what its screen reads, says for itself when it
 * could not, draws it with that screen's components, and is one link to that screen (`./Pane.tsx`).
 *
 * The Semester chosen is view state, kept in the URL as the Timetable keeps its own, so that coming
 * back finds it. Choosing one reads and never writes.
 */
export function OverviewScreen(props: ScreenProps): React.JSX.Element {
  const { language, today, workspaceChanges, stepRereads, onRevision, notices } = props;
  const [shown, setShown] = useState<SemesterInUrl>(
    () => semesterInUrl(pageUrl()) ?? { academicYear: academicYearOf(today), semester: semesterOf(today) },
  );
  const { academicYear, semester } = shown;
  const changes = workspaceChanges + stepRereads;
  const plan = useEditing(readPlan, changes, nothingEdited, keepOverUnreachable);
  const courses = useRead(changes, readCourses, []);

  // an undo is based on the revision of the Plan shown: every pane is of the same file, and the
  // Plan's read is the one that no choice of a Semester starts again
  const { answer } = plan;
  useLayoutEffect(() => {
    onRevision(
      answer.kind === "served" && answer.version !== undefined
        ? { version: answer.version, answer, semester: { academicYear, semester } }
        : undefined,
    );
  }, [answer, academicYear, semester, onRevision]);

  return (
    <main className="overview">
      <h1 className="sr-only">{t(language, "overview")}</h1>
      <div role="status" className="overview-notices empty:hidden">
        {notices}
      </div>
      <div className="overview-column">
        <SemesterMenu
          language={language}
          {...shown}
          onShow={(year, which) => {
            const next = { academicYear: year, semester: which };
            keepVariantInUrl(pageUrl(), next, undefined);
            setShown(next);
          }}
        />
        {/* keyed as the Timetable's is, so a Semester never shows under the name of another */}
        <SemesterPanes key={`${academicYear}/${semester}`} {...props} at={shown} changes={changes} />
      </div>
      <div className="overview-column">
        <PlanPane {...props} plan={plan.answer} kept={plan.kept > 0} courses={courses} changes={changes} />
        <ProgressPane {...props} courses={courses} changes={changes} />
      </div>
    </main>
  );
}

/** `useEditing` is asked for its reading alone here: nothing is ever sent. */
const nothingEdited = (): void => undefined;

type PaneProps = ScreenProps & { changes: number };

/** The Week and the Exams of one Semester's primary Variant, which are one read of the Timetable. */
function SemesterPanes({ language, tokenHeld, changes, at }: PaneProps & { at: SemesterInUrl }): React.JSX.Element {
  const { academicYear, semester } = at;
  // no Variant is named, which is what asks for the primary one
  const askTimetable = useCallback(() => fetchTimetable(api, { academicYear, semester }), [academicYear, semester]);
  const askCatalog = useCallback(() => fetchOfferings(api, { academicYear, semester }), [academicYear, semester]);
  const { answer: timetable, kept } = useEditing(askTimetable, changes, nothingEdited, keepReadWeek);
  const catalog: CatalogState = useEditing(askCatalog, changes, nothingEdited).answer;
  const exams = useExams(timetable, catalog, at);
  const [hourPx, setHourPx] = useState(LEAST_HOUR_PX);

  const offerings = catalog.kind === "served" ? catalog.offerings : [];
  const nameOf = (courseNumber: string): string => courseNameIn(offerings, courseNumber, language);
  const served = timetable.kind === "served" ? timetable : undefined;
  const unread = timetable.kind === "served" || timetable.kind === "loading" ? undefined : timetable;
  const groups = weekGroups({ offering: undefined, picks: served?.picks, changes: served?.pickChanges ?? [], nameOf, semester });
  const { startHour, endHour } = hourRange([...tilesFor(groups, semester), ...blockedTiles(served?.blockedTimes ?? [], semester)]);
  const hours = endHour - startHour;
  const variant =
    served === undefined || served.variants.length === 0
      ? undefined
      : t(language, "overviewVariant", { name: isolated(served.variantName) });
  const unreadSaid = unread && <WeekUnread language={language} tokenHeld={tokenHeld} timetable={unread} link={false} />;
  const stale = kept > 0 && <p className={STALE}>{t(language, "picksReadStale")}</p>;

  return (
    <>
      <Pane
        language={language}
        name="week"
        title={t(language, "viewWeek")}
        beside={variant}
        href={timetableUrl(at, "week")}
        entries=".tile, .blocked-block, .week-line > *"
        // the whole week, its hours as tall as there is room for; before there is one, all the room is spare
        onSpare={
          served && ((px) => setHourPx((now) => Math.max(LEAST_HOUR_PX, Math.min(HOUR_PX, Math.floor(now + px / hours)))))
        }
      >
        {unreadSaid}
        {served !== undefined && (
          <>
            {stale}
            {catalog.kind !== "loading" && catalog.kind !== "served" && (
              <div className="px-3.5 pb-2 text-sm">
                <CatalogAccount
                  language={language}
                  tokenHeld={tokenHeld}
                  catalog={catalog}
                  academicYear={t(language, "academicYear", academicYearSpan(academicYear))}
                  link={false}
                />
              </div>
            )}
            <WeekLine
              language={language}
              tray={served.tray}
              catalogKnown={catalogKnown(catalog)}
              clashes={namedClashes(served.clashes)}
              changes={served.pickChanges}
              semester={semester}
              exams={exams}
              variantWarnings={served.variantWarnings}
              nameOf={nameOf}
            />
            {served.picks.length === 0 && <p className="px-3.5 pb-2 text-ink-soft">{t(language, "picksNone")}</p>}
            <WeekGrid
              language={language}
              semester={semester}
              groups={groups}
              blockedTimes={served.blockedTimes}
              clashing={clashingGroups(served.clashes)}
              hourPx={hourPx}
            />
          </>
        )}
      </Pane>
      <Pane
        language={language}
        name="exams"
        title={t(language, "viewExams")}
        beside={variant}
        href={timetableUrl(at, "exams")}
        entries="[data-exam-sitting], [data-exam-unpublished]"
      >
        {unreadSaid}
        {served !== undefined && (
          <>
            {stale}
            <ExamTimeline language={language} state={exams} nameOf={nameOf} />
          </>
        )}
      </Pane>
    </>
  );
}

/** Under this an hour has no room for the line that names a Course. */
const LEAST_HOUR_PX = 20;

const STALE = "mb-2 px-3.5 text-sm text-warn";

/** The Plan: its Semesters, and a card per Course. */
function PlanPane({
  language,
  tokenHeld,
  today,
  changes,
  plan: answer,
  kept,
  courses,
}: PaneProps & { plan: { kind: "loading" } | PlanResult; kept: boolean; courses: readonly CourseFacts[] }): React.JSX.Element {
  const choices = useChoices(changes);
  const plan = planOnceCohortRead(answer, choices);
  const cohort = choices === "unread" ? undefined : choices?.cohort;
  const shown = plan.kind === "served" ? planShown({ language, served: plan, courses, cohort, today }) : undefined;
  /** The Plan screen has its columns without a Course too, to add one in. */
  const hasColumns = shown !== undefined && shown.served.attempts.length > 0;
  return (
    <Pane
      language={language}
      name="plan"
      title={t(language, "plan")}
      href={PLAN_SCREEN.path}
      entries="[data-attempt], [data-plan-warnings] li, [data-column-warnings] li"
    >
      <div className="px-3.5 pb-3">
        {kept && <p className={STALE}>{t(language, "readStale")}</p>}
        {plan.kind !== "served" && <p>{unreadSaid(language, plan, tokenHeld)}</p>}
        {shown !== undefined && (
          <>
            <PlanWarnings language={language} shown={shown} opens={false} />
            <PlanEmpty language={language} shown={shown} columns={hasColumns} />
            {hasColumns && <PlanYears language={language} shown={shown} heading="h3" className="grid-cols-1" />}
          </>
        )}
      </div>
    </Pane>
  );
}

const isEvaluated = (program: ProgramProgress): program is EvaluatedProgram => program.status === "evaluated";

/** Progress: every Program's credits first, then what each still has to choose. */
function ProgressPane({
  language,
  tokenHeld,
  workspaceChanges,
  changes,
  courses,
}: PaneProps & { courses: readonly CourseFacts[] }): React.JSX.Element {
  const { answer: progress, kept } = useEditing(readProgress, changes, nothingEdited, keepOverUnreachable);
  const files = useRequirementsFiles(workspaceChanges);
  const served = progress.kind === "served" ? progress : undefined;
  const programs = served?.programs ?? [];
  const names = namesFor(language, courses, served?.programNames ?? []);
  const evaluated = programs.filter(isEvaluated);
  const left = evaluated.map((program) => ({
    program,
    nodes: program.progress.requirements.filter((node) => standingOf(node) === "missing"),
  }));
  return (
    <Pane
      language={language}
      name="progress"
      title={t(language, "progress")}
      href={PROGRESS_SCREEN.path}
      entries="[data-credits-bar], [data-requirement], [data-progress-warnings] li"
    >
      <div className="px-3.5 pb-3">
        {kept > 0 && <p className={STALE}>{t(language, "readStale")}</p>}
        {served === undefined && <p>{statusSaid(language, progress, tokenHeld)}</p>}
        {served?.stoppedEarly === true && <p className={STALE}>{t(language, "progressStoppedEarly")}</p>}
        {served !== undefined && programs.length === 0 && <p>{t(language, "progressNoProgram")}</p>}
        {programs.map((program, index) => (
          <div key={`${program.requirementsFile}:${index}`} data-program={program.requirementsFile} className="mb-3">
            {isEvaluated(program) ? (
              <ProgramCredits
                language={language}
                program={program}
                heading="h3"
                title={programTitle(language, names, files, program)}
              />
            ) : (
              <Unevaluated language={language} program={program} heading="h3" />
            )}
          </div>
        ))}
        {served !== undefined && <Warnings language={language} names={names} warnings={progressWarnings(served)} />}
        {evaluated.map((program, index) => (
          <Warnings
            key={`${program.requirementsFile}:${index}`}
            language={language}
            names={names}
            warnings={program.progress.warnings}
            about={program.requirementsFile}
          />
        ))}
        {evaluated.length > 0 && evaluated.length === programs.length && left.every(({ nodes }) => nodes.length === 0) && <p>{t(language, "overviewNothingLeft")}</p>}
        {left.map(({ program, nodes }, index) =>
          nodes.length === 0 ? null : (
            <ProgramSection
              key={`${program.requirementsFile}:${index}`}
              which="missing"
              heading="h3"
              title={
                programs.length === 1
                  ? t(language, "progressStillToChoose")
                  : t(language, "overviewStillToChooseOf", { program: programTitle(language, names, files, program) })
              }
            >
              {nodes.map((node) => (
                <RequirementRow key={node.id} language={language} program={program} node={node} names={names} />
              ))}
            </ProgramSection>
          ),
        )}
      </div>
    </Pane>
  );
}

/** The Overview's entry in the registry: first in the navigation, at `/overview`. */
export const OVERVIEW_SCREEN: ScreenDefinition = {
  path: "/overview",
  label: "overview",
  render: (props) => <OverviewScreen {...props} />,
};
