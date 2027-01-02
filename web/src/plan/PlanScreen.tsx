import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { unauthorizedSaid, type ScreenDefinition, type ScreenProps } from "../AppShell.tsx";
import { keepOverUnreachable, useEditing } from "../editing.ts";
import { LANGUAGES, t, type Language, type StringKey } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { localized, namesFor, type Names } from "../progress/names.ts";
import { academicYearOf, academicYearSpan } from "../timetable/calendar.ts";
import { WorkspaceLink } from "../WorkspaceLink.tsx";
import { columnCredits, gradeOf, planYears, retakeSemester, semestersOf, type PlanYear } from "./columns.ts";
import {
  addAttempt,
  fetchChoices,
  fetchPlan,
  fetchProgramNames,
  moveAttempt,
  planFromSuggestedLayout,
  removeAttempt,
  updateAttempt,
  type Attempt,
  type AttemptWarning,
  type Choices,
  type CourseFacts,
  type Grade,
  type LayoutSummary,
  type LayoutUnavailable,
  type PlanRefusal,
  type PlanResult,
  type PlanWarning,
  type Semester,
  type SemesterAt,
  type StateWarning,
  type Status,
} from "./plan.ts";
import { readCourses, useRead } from "./useRead.ts";

/**
 * The Plan screen (#292, #482, `docs/design.md` "Screens"): the student's Attempts laid out across
 * Semesters (ADR-0009), a column per Semester grouped by year, from their Cohort onward.
 * Summer is collapsed unless it holds an Attempt or a Warning, or the student opens it. Each Attempt is a card:
 * its Course, and its grade, its status or its Warning mark when it has one. It drags to another
 * column, and pressing it opens the one editor at the card, over the columns rather than among them:
 * the Warnings in words, the status, the grade, "Move to" for a student without a pointer, a retake
 * and remove. A Course is added at the column it goes to, by number or name. And New Plan from
 * Suggested Layout (#293), offered always: it only adds the Courses the student does not have, so
 * running it on a filled Plan is harmless, and its summary says what it did. A double major chooses
 * which Program's layout it follows, the first by default (#352).
 *
 * **Every change is one request, one guarded save and one undo step**, and the screen shows the
 * Plan the server answers with — never one it worked out itself. That includes a column's credit
 * total, which is the server's too (#352): the number the credit-load check judges, so a column and
 * its Warning cannot disagree (`columnCredits`). **Warnings are drawn where they point** — marked on
 * the card of the Attempt and said in its editor, on the column of the Semester, above the columns for
 * a Program — and none blocks a drag or an edit (CLAUDE.md).
 *
 * It reaches the domain only through the typed client (`./plan.ts`): the Plan, the Cohort the
 * columns start at, and the Course names and credits, which come from the Requirements Files and
 * the most recent Catalog (`GET /api/courses`) — never from a file this page reads.
 */

type PlanState = { kind: "loading" } | PlanResult;

/** Why the API would not serve or edit the Plan, in words the student can act on. */
const REFUSAL_STRING = {
  "workspace-not-ready": "workspaceNotReady",
  "state-file-unreadable": "planFileUnreadable",
  "state-file-changed": "planStale",
  "workspace-refused": "planFileRefused",
  "backup-refused": "planBackupRefused",
  "save-revision-unreadable": "saveUnconfirmed",
} as const satisfies Record<NonNullable<PlanRefusal>, StringKey>;

/** What New Plan from Suggested Layout needs, said rather than guessed (#293). */
const UNAVAILABLE_STRING = {
  "cohort-not-chosen": "planLayoutCohortNotChosen",
  "program-not-chosen": "planLayoutProgramNotChosen",
  "requirements-file-unavailable": "planLayoutFileUnavailable",
  "no-suggested-layout": "planLayoutNone",
} as const satisfies Record<LayoutUnavailable, StringKey>;

const STATUS_STRING = {
  planned: "planStatusPlanned",
  registered: "planStatusRegistered",
  passed: "planStatusPassed",
  failed: "planStatusFailed",
  exempt: "planStatusExempt",
  credited: "planStatusCredited",
} as const satisfies Record<Status, StringKey>;
const STATUSES = Object.keys(STATUS_STRING) as Status[];

/** Each status's hue, from the tokens the dark scheme redefines: written out so Tailwind sees them. */
const STATUS_MARK = {
  planned: "border-status-planned",
  registered: "border-status-registered bg-status-registered",
  passed: "border-status-passed bg-status-passed",
  failed: "border-status-failed bg-status-failed",
  exempt: "border-status-exempt bg-status-exempt",
  credited: "border-status-credited bg-status-credited",
} as const satisfies Record<Status, string>;

/** A Warning's amber, the token a Plan Diff has: a note in the margin, and never the red pen of a Clash. */
const NOTE = "bg-[color-mix(in_srgb,var(--plan-diff)_12%,var(--paper))] text-[var(--plan-diff)]";
const BUTTON = "rounded-lg border border-rule bg-paper px-3 py-1.5 text-ink disabled:opacity-50";
const FIELD = "min-w-0 rounded-lg border border-rule bg-paper px-2 py-1.5 text-ink";
const LINK = "rounded-sm text-ink-soft underline underline-offset-2 disabled:opacity-50";

const SEMESTER_STRING = {
  fall: "semesterFall",
  spring: "semesterSpring",
  summer: "semesterSummer",
} as const satisfies Record<Semester, StringKey>;

/** The State File's own Warnings this screen has words for; the rest are the Progress screen's. */
const STATE_WARNING_STRING = new Map<string, StringKey>([
  ["entry-dropped", "progressWarnEntryDropped"],
  ["cohort-unreadable", "progressWarnCohortUnreadable"],
]);

type AnyWarning = AttemptWarning | PlanWarning;

/** One Warning in words, and apart from them the Courses it assumes are passed, which can be many. */
type WarningWords = { said: string; assumes: string[] };

/** The most Courses a Warning's assumption lists in full; past it the first two stand for the rest (#474). */
const ASSUMED_IN_FULL = 3;

const keyOf = (at: SemesterAt): string => `${at.academicYear}-${at.semester}`;

function semesterSaid(language: Language, at: SemesterAt): string {
  return t(language, "planSemesterSaid", {
    semester: t(language, SEMESTER_STRING[at.semester]),
    year: t(language, "academicYear", academicYearSpan(at.academicYear)),
  });
}

function gradeSaid(language: Language, grade: Grade | undefined): string {
  if (grade === undefined) return "";
  if (grade.kind === "numeric") return String(grade.value);
  return t(language, grade.passed ? "planGradePass" : "planGradeFail");
}

/** The words a pass and a fail are typed as, in every language, so either is understood. */
const GRADE_WORDS = {
  pass: LANGUAGES.map((language) => t(language, "planGradePass")),
  fail: LANGUAGES.map((language) => t(language, "planGradeFail")),
};

/** One Warning in words, its values filled from the fields its kind carries and named as `names` has them. */
function warningWords(
  language: Language,
  warning: AnyWarning,
  attempts: ReadonlyMap<string, Attempt>,
  names: Names,
): WarningWords {
  const list = (courseNumbers: readonly string[]): string => listed(language, courseNumbers.map(names.course));
  const assumes = (reliesOn: readonly string[]): string[] =>
    reliesOn.flatMap((id) => {
      const attempt = attempts.get(id);
      return attempt === undefined ? [] : [names.course(attempt.courseNumber)];
    });
  const only = (said: string): WarningWords => ({ said, assumes: [] });
  switch (warning.kind) {
    case "prerequisite-unmet":
      return {
        said: t(language, "planWarnPrerequisite", { courses: list(warning.missing) }),
        assumes: assumes(warning.reliesOn),
      };
    case "prerequisite-grade-below":
      return {
        said: t(language, "planWarnPrerequisiteGrade", {
          course: names.course(warning.prerequisite),
          grade: warning.grade,
          minGrade: warning.minGrade,
        }),
        assumes: assumes(warning.reliesOn),
      };
    case "prerequisite-manual":
      return only(t(language, "planWarnPrerequisiteManual", { text: localized(language, warning.text) ?? "" }));
    case "offering-pattern":
      return only(t(language, "planWarnOfferingPattern"));
    case "year-long-split":
      return only(t(language, "planWarnYearLongSplit"));
    case "credit-load":
      return only(t(language, "planWarnCreditLoad", { credits: warning.credits, limit: warning.limit }));
    case "requirements-missing":
      return only(
        t(language, "planWarnRequirementsMissing", {
          program: names.program(warning.target.requirementsFile),
          requirements: warning.requirementIds
            .map((id) => names.requirement(id, warning.target.requirementsFile))
            .join(t(language, "progressRequirementSeparator")),
        }),
      );
    case "deadline-missed":
      return {
        said: t(language, "planWarnDeadline", {
          name: localized(language, warning.name) ?? t(language, "planWarnDeadlineUnnamed"),
          courses: list(warning.missing),
        }),
        assumes: assumes(warning.reliesOn),
      };
    case "attempt-duplicate":
      return only(t(language, "planWarnDuplicate", { course: names.course(warning.courseNumber) }));
    case "grade-out-of-range":
      return only(t(language, "planWarnGradeRange", { value: warning.value }));
    case "grade-not-completed":
      return only(t(language, "planWarnGradeNotCompleted"));
    case "attempt-before-cohort":
      return only(t(language, "planWarnBeforeCohort"));
    default:
      // a kind a newer server sends that this build has no sentence for
      return only(t(language, "planWarnOther"));
  }
}

const listed = (language: Language, items: readonly string[]): string =>
  items.join(t(language, "progressListSeparator"));

/** What a Warning assumes, in one sentence: every Course, or the first two and how many more. */
function assumingSaid(language: Language, assumes: readonly string[]): string {
  if (assumes.length <= ASSUMED_IN_FULL) return t(language, "planWarnAssuming", { courses: listed(language, assumes) });
  return t(language, "planWarnAssumingMore", {
    courses: listed(language, assumes.slice(0, 2)),
    count: assumes.length - 2,
  });
}

/** One Warning as it is read: its sentence, and what it assumes, folded when that is long (#474). */
function WarningSaid({
  language,
  words,
  opens,
}: {
  language: Language;
  words: WarningWords;
  /** Whether a fold can be opened here; it is said folded where it cannot. */
  opens: boolean;
}): React.JSX.Element {
  const { said, assumes } = words;
  return (
    <>
      {whole(said)}
      {assumes.length === 0 ? null : !opens || assumes.length <= ASSUMED_IN_FULL ? (
        whole(` ${assumingSaid(language, assumes)}`)
      ) : (
        <details data-warning-assumes>
          <summary className="cursor-pointer">{whole(assumingSaid(language, assumes))}</summary>
          {whole(listed(language, assumes.slice(2)))}
        </details>
      )}
    </>
  );
}

/** A served Plan, worked out into what the columns draw: for the Plan screen, and for its pane on the Overview (#488). */
export type PlanShown = {
  served: Extract<PlanResult, { kind: "served" }>;
  /** `null` when none is chosen, and `undefined` when it could not be read. */
  cohort: Choices["cohort"] | undefined;
  names: Names;
  courses: ReadonlyMap<string, CourseFacts>;
  years: PlanYear[];
  /** Every column, in order. */
  semesters: SemesterAt[];
  onCard: (id: string) => WarningWords[];
  onColumn: (at: SemesterAt) => WarningWords[];
  /**
   * What has nowhere else to be drawn: a Program's Warnings, and one about an Attempt or a Semester
   * no column shows — a deadline at the end of a Semester past the last column — so none is lost.
   */
  above: WarningWords[];
};

export function planShown({
  language,
  served,
  courses,
  cohort,
  today,
  extraYears = 0,
}: {
  language: Language;
  served: PlanShown["served"];
  courses: readonly CourseFacts[];
  cohort: PlanShown["cohort"];
  today: Date;
  extraYears?: number;
}): PlanShown {
  const { attempts } = served;
  const names = namesFor(language, courses, served.programNames);
  const byId = new Map(attempts.map((attempt) => [attempt.id, attempt]));
  const warnings: AnyWarning[] = [...served.attemptWarnings, ...served.planWarnings];
  const said = (which: (target: AnyWarning["target"]) => boolean): WarningWords[] =>
    warnings.filter(({ target }) => which(target)).map((warning) => warningWords(language, warning, byId, names));
  const years = planYears({ cohort, attempts, thisYear: academicYearOf(today), extraYears });
  const semesters = years.flatMap(semestersOf);
  const shownKeys = new Set(semesters.map(keyOf));
  return {
    served,
    cohort,
    names,
    courses: new Map(courses.map((course) => [course.courseNumber, course])),
    years,
    semesters,
    onCard: (id) => said((target) => target.kind === "attempt" && target.id === id),
    onColumn: (at) => said((target) => target.kind === "semester" && keyOf(target) === keyOf(at)),
    above: said(
      (target) =>
        target.kind === "program" ||
        (target.kind === "attempt" && !byId.has(target.id)) ||
        (target.kind === "semester" && !shownKeys.has(keyOf(target))),
    ),
  };
}

/** The Warnings about no one card or column, above them all. */
export function PlanWarnings({ language, shown, opens = true }: { language: Language; shown: PlanShown; opens?: boolean }): React.JSX.Element {
  const { served, above } = shown;
  return (
    <ul data-plan-warnings className={`mb-3 space-y-1 rounded-lg px-3.5 py-2.5 text-sm empty:hidden ${NOTE}`}>
      {served.programWarnings.some((warning) => warning.kind === "requirements-unlisted") ? (
        <li data-plan-unlisted>{t(language, "planWarnUnlisted")}</li>
      ) : null}
      {served.stateWarnings
        .filter((warning: StateWarning) => STATE_WARNING_STRING.has(warning.kind))
        .map((warning, index) => (
          <li key={`state:${index}`}>
            {t(language, STATE_WARNING_STRING.get(warning.kind)!, {
              at: typeof (warning as { at?: unknown }).at === "string" ? (warning as { at: string }).at : "",
            })}
          </li>
        ))}
      {above.map((words, index) => (
        <li key={`plan:${index}`}>
          <WarningSaid language={language} words={words} opens={opens} />
        </li>
      ))}
    </ul>
  );
}

/**
 * That no Cohort is chosen or it could not be read, and that the Plan has no Course yet. The first two are
 * about where the columns start, so without `columns` they are not said (#562).
 */
export function PlanEmpty({
  language,
  shown: { cohort, served },
  columns = true,
}: {
  language: Language;
  shown: PlanShown;
  columns?: boolean;
}): React.JSX.Element {
  return (
    <>
      {columns && cohort === null && <p className="mb-3 text-sm text-ink-soft">{t(language, "planNoCohort")}</p>}
      {columns && cohort === undefined && <p className="mb-3 text-sm text-ink-soft">{t(language, "planCohortUnread")}</p>}
      {served.attempts.length === 0 && <p className="mb-3 text-sm text-ink-soft">{t(language, "planEmpty")}</p>}
    </>
  );
}

/** What a card draws of its Attempt. */
type FaceProps = {
  language: Language;
  attempt: Attempt;
  course: CourseFacts | undefined;
  /** Its number and name together. */
  name: string;
  warnings: readonly WarningWords[];
};

/**
 * The Plan's columns: the Semesters by year (`planYears`), and a card per Attempt in its own. What edits
 * them is handed in; without it they are drawn and hold no control (#488).
 */
export function PlanYears({
  language,
  shown,
  heading: Heading = "h2",
  className,
  summers,
  onMove,
  card,
  foot,
}: {
  language: Language;
  shown: PlanShown;
  /** A year's; its Semesters' are the next one down. */
  heading?: "h2" | "h3";
  /** How the years stand beside one another. */
  className: string;
  /** The empty Summers the student opened, by Academic Year, and opening one; without it an empty Summer is left out. */
  summers?: { open: ReadonlySet<number>; onToggle: (academicYear: number) => void };
  /** A card was dropped on a column. */
  onMove?: (id: string, to: SemesterAt) => void;
  /** One Attempt's card; `atEnd` is of the second of two columns. */
  card?: (attempt: Attempt, face: FaceProps, atEnd: boolean) => React.ReactNode;
  /** At the foot of a column. */
  foot?: (at: SemesterAt, atEnd: boolean) => React.ReactNode;
}): React.JSX.Element {
  const { served, names, courses, years, onCard, onColumn } = shown;
  const { attempts } = served;
  return (
    <div className={`grid items-start gap-4 ${className}`}>
      {years.map((year) => {
        const { academicYear, studyYear } = year;
        const semesters = semestersOf(year);
        const said =
          studyYear === undefined
            ? t(language, "academicYear", academicYearSpan(academicYear))
            : t(language, "planStudyYear", { year: studyYear });
        // the years before a Spring Cohort can end short of their Summer
        const summer = semesters.find(({ semester }) => semester === "summer");
        // a Summer holding an Attempt or a Warning about it is open, so neither is hidden
        const collapsible =
          summer !== undefined &&
          !attempts.some((attempt) => keyOf(attempt) === keyOf(summer)) &&
          onColumn(summer).length === 0;
        const summerOpen = summer !== undefined && summers?.open.has(summer.academicYear) === true;
        return (
          <section
            key={studyYear === undefined ? academicYear : `study-${studyYear}`}
            data-year={studyYear === undefined ? academicYear : undefined}
            data-study-year={studyYear}
            aria-label={said}
          >
            <div className="mx-0.5 mb-2 flex items-baseline justify-between gap-2">
              <Heading className="font-semibold">{whole(said)}</Heading>
              {!collapsible || summers === undefined ? null : (
                <button
                  type="button"
                  data-summer-toggle={summer.academicYear}
                  aria-expanded={summerOpen}
                  aria-label={t(language, summerOpen ? "planSummerHideOf" : "planSummerShowOf", {
                    semester: semesterSaid(language, summer),
                  })}
                  onClick={() => summers.onToggle(summer.academicYear)}
                  className={`text-sm ${LINK}`}
                >
                  {t(language, summerOpen ? "planSummerHide" : "planSummerShow")}
                </button>
              )}
            </div>
            <div className="grid gap-2.5 md:grid-cols-2">
              {semesters
                .filter(({ semester }) => semester !== "summer" || !collapsible || summerOpen)
                .map((at, index) => {
                  // what opens in the second of two columns grows back over the first, so it stays on screen
                  const atEnd = index % 2 === 1;
                  return (
                    <Column
                      key={at.semester}
                      language={language}
                      at={at}
                      yearSaid={studyYear !== undefined}
                      heading={Heading === "h2" ? "h3" : "h4"}
                      total={columnCredits(served.semesterCredits, at)}
                      warnings={onColumn(at)}
                      onDrop={onMove && ((id) => onMove(id, at))}
                    >
                      {attempts
                        .filter((attempt) => keyOf(attempt) === keyOf(at))
                        .map((attempt) => {
                          const { id, courseNumber } = attempt;
                          const face: FaceProps = {
                            language,
                            attempt,
                            course: courses.get(courseNumber),
                            name: names.course(courseNumber),
                            warnings: onCard(id),
                          };
                          return (
                            <article key={id} data-attempt={id} data-status={attempt.status} aria-label={face.name} className="relative">
                              {card === undefined ? <CardFace {...face} /> : card(attempt, face, atEnd)}
                            </article>
                          );
                        })}
                      {foot?.(at, atEnd)}
                    </Column>
                  );
                })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export const readPlan = (): Promise<PlanResult> => fetchPlan(api);
const readChoices = (): Promise<Choices | undefined> => fetchChoices(api);

/** The student's Cohort and Programs: `undefined` until the first read has answered, `"unread"` while none could be had. */
export const useChoices = (changes: number): Choices | "unread" | undefined =>
  useRead<Choices | "unread" | undefined>(changes, readChoices, undefined, "unread");

/** One object, so that an effect about the Plan on screen does not run again for each draw. */
const LOADING: PlanState = { kind: "loading" };

/** The Plan to draw: still loading until the Cohort's first read has answered, since the columns are grouped by it (#558). */
export const planOnceCohortRead = (plan: PlanState, choices: ReturnType<typeof useChoices>): PlanState =>
  plan.kind === "served" && choices === undefined ? LOADING : plan;

const readProgramNames = () => fetchProgramNames(api);

/**
 * Which Program's Suggested Layout the action follows, for a student with two (#352). Each is said by its own
 * name, which is read here since nothing else waits for it (#562), and by its file name until then or
 * when no readable file gives one (#361).
 */
function LayoutProgram({
  language,
  changes,
  programs,
  ...select
}: { language: Language; changes: number; programs: readonly string[] } & React.ComponentProps<"select">): React.JSX.Element {
  const names = useRead(changes, readProgramNames, undefined);
  return (
    <label className="flex items-center gap-2 text-ink-soft">
      <span>{t(language, "planLayoutProgram")}</span>
      <select data-plan-layout-program className={FIELD} {...select}>
        {programs.map((program) => (
          <option key={program} value={program}>
            {localized(language, names?.[program]) ?? program}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PlanScreen({
  language,
  tokenHeld,
  today,
  workspaceChanges,
  stepRereads,
  steps,
  onEdited,
  onActed,
  onRevision,
  notices,
}: ScreenProps): React.JSX.Element {
  const editing = useEditing(readPlan, workspaceChanges + stepRereads, onEdited, keepOverUnreachable);
  /** No edit may be sent: one is in flight, or the revision on screen is spent (#377). */
  const sending = editing.sending || editing.spent;
  const changes = workspaceChanges + stepRereads + editing.rereads;
  const chosen = useChoices(changes);
  const plan = planOnceCohortRead(editing.answer, chosen);
  const choices = chosen === "unread" ? undefined : chosen;
  const cohort = choices?.cohort;
  const programs = choices?.programs ?? [];
  /** Whose Suggested Layout the action follows when the student has two Programs (#352); page state. */
  const [layoutProgram, setLayoutProgram] = useState<string | undefined>(undefined);
  // the first Program until the student picks another, and again if the one picked is gone
  const layoutFrom = layoutProgram !== undefined && programs.includes(layoutProgram) ? layoutProgram : programs[0];
  const courseList = useRead(changes, readCourses, []);

  /** That the last edit did nothing, kept as its key so a language switch re-says it; retired by the next act or a step. */
  const [refused, setRefused] = useState<StringKey | undefined>(undefined);
  /** New Plan from Suggested Layout's account of what it just did (#293). */
  const [summary, setSummary] = useState<LayoutSummary | undefined>(undefined);
  /** The empty Summers the student opened, by Academic Year: page state, never stored. */
  const [openSummers, setOpenSummers] = useState<ReadonlySet<number>>(new Set());
  const [extraYears, setExtraYears] = useState(0);
  /**
   * The one thing open over the columns (#482): a card's editor by its Attempt, or a column's add form
   * by `addAt`. Page state, kept here so that a moved card stays open.
   */
  const [open, setOpen] = useState<string | undefined>(undefined);
  /** Whether the last press began in what is open: text selected out of a field ends beside it, and is no press there. */
  const pressedInside = useRef(false);
  /** Where to put focus back once the edit in flight is answered: the control, else the card, else its column, else the first one. */
  const editedWith = useRef<string[] | undefined>(undefined);

  useEffect(() => {
    if (steps > 0) {
      setRefused(undefined);
      setSummary(undefined);
    }
  }, [steps]);

  // the revision a press of undo is based on, heard before the browser paints (`TimetablePane`)
  useLayoutEffect(() => {
    onRevision(
      plan.kind === "served" && plan.version !== undefined && !sending ? { version: plan.version, answer: plan } : undefined,
    );
  }, [plan, sending, onRevision]);

  // sending disables the control an edit was made with, a move redraws its card in another column and
  // a remove takes it away: each drops the focus, which is put back unless the student has moved it
  useLayoutEffect(() => {
    if (sending || editedWith.current === undefined) return;
    const places = editedWith.current;
    editedWith.current = undefined;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    for (const place of places) {
      const found = document.querySelector<HTMLElement>(place);
      if (found !== null) return found.focus();
    }
  }, [sending]);

  /** The student acted, which retires every account of what happened before. */
  const acted = (): void => {
    onActed();
    setRefused(undefined);
    setSummary(undefined);
  };

  /** One edit on the Plan on screen; the hook takes its answer, and this says what the student is owed. */
  const send = (edit: (basedOn: string | undefined) => Promise<PlanResult>, onSaved?: () => void): void => {
    const sent = editing.send(edit, (answer) => {
      if (answer.kind === "served" || answer.kind === "no-view") onSaved?.();
      switch (answer.kind) {
        case "served":
          if (answer.summary !== undefined) setSummary(answer.summary);
          return;
        case "unavailable":
          setRefused(UNAVAILABLE_STRING[answer.reason]);
          return;
        case "refused":
          setRefused(answer.reason === undefined ? "planNotDone" : REFUSAL_STRING[answer.reason]);
          return;
        case "no-view":
          setRefused("editSavedRereading");
          return;
        case "unreadable-answer":
          setRefused("planAnswerUnreadable");
          return;
        case "unauthorized":
          setRefused(tokenHeld ? "tokenRetired" : "tokenMissing");
          return;
        case "unreachable":
          setRefused("apiUnreachable");
          return;
      }
    });
    if (!sent) return;
    editedWith.current = focusedOn(open);
    acted();
  };

  const served = plan.kind === "served" ? plan : undefined;
  const shown = served && planShown({ language, served, courses: courseList, cohort, today, extraYears });
  const move = (id: string, to: SemesterAt): void => {
    const attempt = served?.attempts.find((held) => held.id === id);
    if (attempt === undefined || keyOf(attempt) === keyOf(to)) return;
    send((basedOn) => moveAttempt(api, id, to, basedOn));
  };

  /** Shuts what is open, and gives the focus back to what opened it. */
  const close = (): void => {
    document.querySelector<HTMLElement>(`[data-plan-opens="${CSS.escape(open ?? "")}"]`)?.focus();
    setOpen(undefined);
  };
  /** Shuts one card's or column's own, once what it was open for is saved, and never what was opened since. */
  const done = (id: string) => (): void => setOpen((now) => (now === id ? undefined : now));
  const toggle = (id: string): void => setOpen(open === id ? undefined : id);

  return (
    // its own scroller with a kept gutter, so an editor that reaches past the end moves no column
    <main
      className="min-h-0 flex-[1_1_0px] overflow-y-auto px-4 pb-6 [scrollbar-gutter:stable]"
      onPointerDown={(event) => {
        pressedInside.current = (event.target as Element).closest("[data-plan-popover]") !== null;
      }}
      onClick={(event) => {
        if (!pressedInside.current && !(event.target as Element).closest("[data-plan-popover], [data-plan-opens]")) setOpen(undefined);
      }}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
        <h1 className="text-[1.375rem] font-semibold">{t(language, "plan")}</h1>
        <p className="text-sm text-ink-soft">{t(language, "planHint")}</p>
        <div className="ms-auto flex flex-wrap items-center gap-2 text-sm">
          {programs.length < 2 ? null : (
            <LayoutProgram
              language={language}
              changes={changes}
              programs={programs}
              value={layoutFrom}
              disabled={served === undefined || sending}
              onChange={(event) => setLayoutProgram(event.target.value)}
            />
          )}
          <button
            type="button"
            data-plan-layout
            disabled={served === undefined || sending}
            onClick={() =>
              // one Program needs no naming: the route follows the first when none is named
              send((basedOn) => planFromSuggestedLayout(api, basedOn, programs.length < 2 ? undefined : layoutFrom))
            }
            className={BUTTON}
          >
            {t(language, "planLayoutAction")}
          </button>
        </div>
      </div>

      {/* every account of what just happened, the shell's and this screen's; the region stays, so it is heard, and
          stays in view of a card far down, but for the layout's account, which can fill a phone */}
      <div role="status" className={summary === undefined ? "sticky top-0 z-10" : undefined}>
        <div data-plan-strip className={`mb-3 flex flex-wrap gap-x-4 gap-y-1 rounded-lg px-3.5 py-2.5 text-sm empty:hidden ${NOTE}`}>
          {editing.kept > 0 && served !== undefined && <span data-plan-stale>{t(language, "readStale")}</span>}
          {refused === undefined ? null : <span data-plan-refused>{t(language, refused)}</span>}
          {summary === undefined ? null : <SummarySaid language={language} summary={summary} names={shown?.names ?? namesFor(language, courseList, [])} />}
          {notices}
        </div>
      </div>

      {plan.kind !== "served" && (
        <div role="status" data-plan-unread className="grid justify-items-start gap-2 px-2 py-7">
          <p>{unreadSaid(language, plan, tokenHeld)}</p>
          {plan.kind === "refused" && <WorkspaceLink language={language} />}
        </div>
      )}
      {shown !== undefined && (
        <>
          <PlanWarnings language={language} shown={shown} />
          <PlanEmpty language={language} shown={shown} />

          <PlanYears
            language={language}
            shown={shown}
            className="min-[1100px]:grid-cols-3"
            summers={{
              open: openSummers,
              onToggle: (academicYear) => {
                const next = new Set(openSummers);
                if (!next.delete(academicYear)) next.add(academicYear);
                setOpenSummers(next);
              },
            }}
            onMove={move}
            card={(attempt, face, atEnd) => (
              <Card
                {...face}
                open={open === attempt.id}
                atEnd={atEnd}
                onToggle={() => toggle(attempt.id)}
                onClose={close}
                semesters={shown.semesters}
                disabled={sending}
                onStatus={(status) => send((basedOn) => updateAttempt(api, attempt.id, { status }, basedOn))}
                onGrade={(grade) => send((basedOn) => updateAttempt(api, attempt.id, { grade }, basedOn))}
                onNotAGrade={acted}
                onMove={(to) => move(attempt.id, to)}
                onRetake={() =>
                  send((basedOn) =>
                    addAttempt(
                      api,
                      { courseNumber: attempt.courseNumber, ...retakeSemester(attempt), status: "planned" },
                      basedOn,
                    ),
                  )
                }
                onRemove={() => send((basedOn) => removeAttempt(api, attempt.id, basedOn), done(attempt.id))}
              />
            )}
            foot={(at, atEnd) => {
              const adding = addAt(at);
              const label = t(language, "planAddCourseTo", { semester: semesterSaid(language, at) });
              return (
                <div className="relative">
                  <button
                    type="button"
                    data-plan-opens={adding}
                    aria-expanded={open === adding}
                    aria-label={label}
                    onClick={() => toggle(adding)}
                    className="w-full rounded-lg p-2 text-start text-ink-soft hover:bg-hint aria-expanded:bg-hint"
                  >
                    {t(language, "planAddCourse")}
                  </button>
                  {open === adding && (
                    <Popover language={language} label={label} atEnd={atEnd} onClose={close}>
                      <AddCourse
                        language={language}
                        label={label}
                        courses={courseList}
                        disabled={sending}
                        onAdd={(courseNumber) =>
                          send(
                            (basedOn) => addAttempt(api, { courseNumber, ...at, status: "planned" }, basedOn),
                            done(adding),
                          )
                        }
                      />
                    </Popover>
                  )}
                </div>
              );
            }}
          />
          <button
            type="button"
            data-plan-add-year
            onClick={() => setExtraYears((count) => count + 1)}
            className={`mt-4 text-sm ${BUTTON}`}
          >
            {t(language, "planAddYear")}
          </button>
        </>
      )}
    </main>
  );
}

/** What is said where the columns would be, while there are none. */
export function unreadSaid(language: Language, plan: Exclude<PlanState, { kind: "served" }>, tokenHeld: boolean): string {
  switch (plan.kind) {
    case "loading":
      return t(language, "planLoading");
    case "refused":
      return t(language, plan.reason === undefined ? "planFileUnreadable" : REFUSAL_STRING[plan.reason]);
    case "unauthorized":
      return unauthorizedSaid(language, tokenHeld);
    case "unreachable":
      return t(language, "apiUnreachable");
    // the other two answer an edit alone, and a read answered with one is not a Plan
    case "unreadable-answer":
    case "unavailable":
    case "no-view":
      return t(language, "planAnswerUnreadable");
  }
}

/** New Plan from Suggested Layout's summary: how many it created, and each Course it skipped and why. */
function SummarySaid({
  language,
  summary,
  names,
}: {
  language: Language;
  summary: LayoutSummary;
  names: Names;
}): React.JSX.Element {
  return (
    <span data-plan-summary className="flex flex-wrap items-center gap-x-2">
      <span>
        {summary.created.length === 0
          ? t(language, "planLayoutNothing")
          : t(language, "planLayoutCreated", { count: summary.created.length })}
      </span>
      {summary.skipped.length === 0 ? null : (
        <span>
          {t(language, "planLayoutSkipped")}{" "}
          {summary.skipped.map((skipped, index) => (
            <span key={`${skipped.courseNumber}:${index}`} data-plan-skipped={skipped.courseNumber}>
              {index === 0 ? "" : t(language, "progressListSeparator")}
              {whole(
                t(language, skipped.reason === "attempted" ? "planLayoutSkippedAttempted" : "planLayoutSkippedTwice", {
                  course: names.course(skipped.courseNumber),
                }),
              )}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

/** The media type a dragged card carries: an Attempt's id, and nothing a drop elsewhere would read. */
const DRAGGED = "application/x-biu-attempt";

/** What `open` holds while a column's add form is: no Attempt's id reads like it. */
const addAt = (at: SemesterAt): string => `add:${keyOf(at)}`;

/** One Semester: its name, its credit total, its Warnings, and the cards dropped on it. */
function Column({
  language,
  at,
  yearSaid,
  heading: Heading,
  total,
  warnings,
  onDrop,
  children,
}: {
  language: Language;
  at: SemesterAt;
  /** Whether it names its Academic Year, which the heading over it does not when that is a study year. */
  yearSaid: boolean;
  heading: "h3" | "h4";
  /** What the column adds up to, as the Plan answer serves it. */
  total: { credits: number; unknown: number };
  warnings: readonly WarningWords[];
  /** Without it nothing can be dropped here, and the column is no stop for the focus either. */
  onDrop: ((id: string) => void) | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  const [over, setOver] = useState(false);
  const { credits, unknown } = total;
  return (
    <section
      data-semester={keyOf(at)}
      // where focus goes when the card it was on is removed
      tabIndex={onDrop && -1}
      aria-label={semesterSaid(language, at)}
      onDragOver={(event) => {
        if (onDrop === undefined || !event.dataTransfer.types.includes(DRAGGED)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        const id = event.dataTransfer.getData(DRAGGED);
        if (id === "" || onDrop === undefined) return;
        event.preventDefault();
        onDrop(id);
      }}
      className={`min-w-0 rounded-lg border bg-paper p-1.5 text-sm ${over ? "border-ink" : "border-rule"}`}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-2 px-2 py-1.5 text-ink-soft">
        <Heading className="font-semibold">
          {yearSaid ? whole(semesterSaid(language, at)) : t(language, SEMESTER_STRING[at.semester])}
        </Heading>
        <span data-column-credits>
          {t(language, "planColumnCredits", { credits })}
          {unknown === 0 ? "" : `${t(language, "planColumnJoin")}${t(language, "planColumnUnknown", { count: unknown })}`}
        </span>
      </header>
      {warnings.length === 0 ? null : (
        <ul data-column-warnings className={`mx-1 mb-1 space-y-1 rounded-lg px-2.5 py-2 ${NOTE}`}>
          {warnings.map((words, index) => (
            <li key={index}>
              <WarningSaid language={language} words={words} opens={onDrop !== undefined} />
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}

/**
 * Where the focus is, as selectors to find it by after an edit: the control, what opened it, its
 * column, the Summer's button when its only card is gone and it collapsed, and the first column when
 * the card's own went with it (#558).
 */
function focusedOn(open: string | undefined): string[] | undefined {
  const control = document.activeElement;
  const name = control?.getAttributeNames().find((attribute) => /^data-(attempt|plan)-/.test(attribute));
  if (control === null || name === undefined) return undefined;
  const column = control.closest<HTMLElement>("section[data-semester]")?.dataset.semester ?? "";
  return [
    `[${name}="${CSS.escape(control.getAttribute(name)!)}"]`,
    `[data-plan-opens="${CSS.escape(open ?? "")}"]`,
    `section[data-semester="${column}"]`,
    `[data-summer-toggle="${column.split("-")[0]}"]`,
    "section[data-semester]",
  ];
}

/**
 * What opens at a card or a column: over the columns, so none of them moves, and at the bottom of a
 * phone's screen. It follows what opened it in the page, so Tab goes into it, and Escape shuts it.
 */
function Popover({
  language,
  label,
  atEnd,
  onClose,
  children,
}: {
  language: Language;
  label: string;
  /** Lined up with the end of what opened it rather than the start. */
  atEnd: boolean;
  onClose: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // in braces: a newer browser answers with a promise, which React would call as the clean-up
    box.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const shut = useRef(onClose);
  shut.current = onClose;
  // on the document, because the focus is on nothing while the edit it was made with is saved; a key
  // pressed in the shell's own controls is theirs
  useEffect(() => {
    const pressed = (event: KeyboardEvent): void => {
      const { activeElement } = document;
      if (event.key === "Escape" && (activeElement === document.body || activeElement?.closest("main"))) shut.current();
    };
    document.addEventListener("keydown", pressed);
    return () => document.removeEventListener("keydown", pressed);
  }, []);
  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      data-plan-popover
      className={`absolute top-full z-20 mt-1 w-82 scroll-m-4 rounded-xl border border-rule bg-paper p-3.5 shadow-lg max-md:fixed max-md:inset-x-2 max-md:top-auto max-md:bottom-2 max-md:max-h-[75dvh] max-md:w-auto max-md:overflow-y-auto ${atEnd ? "end-0" : "start-0"}`}
    >
      <button
        type="button"
        data-plan-close
        aria-label={t(language, "planClose")}
        onClick={onClose}
        className="float-end ms-2 size-8 rounded-lg text-lg leading-none text-ink-soft hover:bg-hint"
      >
        <span aria-hidden>×</span>
      </button>
      {children}
    </div>
  );
}

/**
 * What a card shows of an Attempt (#482): its Course, and its grade, its status or its Warning mark
 * when it has one. A mark stands for the status by hue, so the word is always there for a screen
 * reader, and shown unless the card says as much without it: planned, or passed with a grade.
 */
function CardFace({ language, attempt, course, warnings }: FaceProps): React.JSX.Element {
  const title = localized(language, course?.name);
  const plain = attempt.status === "planned" || (attempt.status === "passed" && attempt.grade !== undefined);
  return (
    // the padding is in here because Firefox drags a button by its content alone
    <span data-card-face className="flex items-baseline gap-2 p-2 leading-tight">
      <span
        aria-hidden
        data-status-mark
        title={t(language, STATUS_STRING[attempt.status])}
        className={`size-2.5 shrink-0 rounded-full border-2 ${STATUS_MARK[attempt.status]}`}
      />
      <span className="min-w-0 flex-1 wrap-anywhere">
        {title === undefined ? <bdi>{whole(attempt.courseNumber)}</bdi> : <span data-course-name>{whole(title)}</span>}
        {warnings.length === 0 ? null : (
          <>
            {" "}
            <span
              role="img"
              data-card-warned
              aria-label={t(language, "planCardWarned", {
                warnings: warnings
                  .map(({ said, assumes }) => (assumes.length === 0 ? said : `${said} ${assumingSaid(language, assumes)}`))
                  .join(" "),
              })}
              className={`inline-block rounded-full px-2 text-xs leading-5 font-semibold ${NOTE}`}
            >
              !
            </span>
          </>
        )}
        <span data-status-badge className={plain ? "sr-only" : "block text-xs text-ink-soft"}>
          {t(language, STATUS_STRING[attempt.status])}
        </span>
      </span>
      {attempt.grade === undefined ? null : (
        <span data-card-grade className="text-ink-soft">
          {gradeSaid(language, attempt.grade)}
        </span>
      )}
    </span>
  );
}

/** One Attempt's card on the Plan screen (#482): pressing it opens its editor, and it drags. */
function Card({
  open,
  atEnd,
  onToggle,
  onClose,
  language,
  attempt,
  course,
  name,
  warnings,
  ...edits
}: FaceProps & {
  open: boolean;
  atEnd: boolean;
  onToggle: () => void;
  onClose: () => void;
} & EditorProps): React.JSX.Element {
  // reset when the grade the file holds says something else, not on every re-read's new object, so a
  // re-read prompted by another tab does not wipe a grade half typed on this card
  const held = gradeSaid(language, attempt.grade);
  const [grade, setGrade] = useState(held);
  useEffect(() => setGrade(held), [held]);
  return (
    <>
      <button
        type="button"
        data-plan-opens={attempt.id}
        aria-expanded={open}
        draggable={!edits.disabled}
        onDragStart={(event) => {
          event.dataTransfer.setData(DRAGGED, attempt.id);
          event.dataTransfer.effectAllowed = "move";
        }}
        onClick={onToggle}
        className="block w-full rounded-lg text-start hover:bg-hint aria-expanded:bg-hint"
      >
        <CardFace language={language} attempt={attempt} course={course} name={name} warnings={warnings} />
      </button>
      {open && (
        <Popover language={language} label={name} atEnd={atEnd} onClose={onClose}>
          <p className="font-semibold">{localized(language, course?.name) ?? <bdi>{whole(attempt.courseNumber)}</bdi>}</p>
          <p className="text-ink-soft">
            <bdi>{whole(attempt.courseNumber)}</bdi>
            {t(language, "progressListSeparator")}
            <span data-card-credits>
              {course?.credits === undefined
                ? t(language, "planCardNoCredits")
                : t(language, "planCardCredits", { credits: course.credits })}
            </span>
          </p>
          {warnings.length === 0 ? null : (
            <ul data-card-warnings className="mt-3 space-y-2">
              {warnings.map((words, index) => (
                <li key={index} className={`rounded-lg px-2.5 py-2 ${NOTE}`}>
                  <WarningSaid language={language} words={words} opens />
                </li>
              ))}
            </ul>
          )}
          <Editor language={language} attempt={attempt} grade={grade} onType={setGrade} {...edits} />
        </Popover>
      )}
    </>
  );
}

type EditorProps = {
  semesters: readonly SemesterAt[];
  disabled: boolean;
  onStatus: (status: Status) => void;
  onGrade: (grade: Grade | null) => void;
  /** Something typed as a grade was not one, and nothing was sent. */
  onNotAGrade: () => void;
  onMove: (to: SemesterAt) => void;
  onRetake: () => void;
  onRemove: () => void;
};

/** Every edit that can be made to one Attempt. */
function Editor({
  language,
  attempt,
  grade,
  onType,
  semesters,
  disabled,
  onStatus,
  onGrade,
  onNotAGrade,
  onMove,
  onRetake,
  onRemove,
}: EditorProps & {
  language: Language;
  attempt: Attempt;
  /** The grade as typed. */
  grade: string;
  onType: (text: string) => void;
}): React.JSX.Element {
  const ids = useId();
  const [refusedGrade, setRefusedGrade] = useState<string | undefined>(undefined);
  /** What was set as a grade and is not one, for as long as the field still says it. */
  const notAGrade = refusedGrade === grade ? refusedGrade : undefined;
  const hasResult = attempt.status === "passed" || attempt.status === "failed";
  return (
    <div className="mt-3 grid gap-3">
      <div role="group" aria-label={t(language, "planStatus")} className="grid grid-cols-2 gap-1.5">
        {STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            data-attempt-status={status}
            aria-pressed={attempt.status === status}
            disabled={disabled}
            onClick={() => {
              if (status !== attempt.status) onStatus(status);
            }}
            className="flex items-center gap-2 rounded-lg border border-rule px-2.5 py-1.5 text-start hover:bg-hint disabled:opacity-50 aria-pressed:border-ink aria-pressed:bg-hint aria-pressed:font-semibold"
          >
            <span aria-hidden className={`size-2.5 shrink-0 rounded-full border-2 ${STATUS_MARK[status]}`} />
            {t(language, STATUS_STRING[status])}
          </button>
        ))}
      </div>
      {/* and on any Attempt holding a grade, or the Warning about one with no result could not be cleared */}
      {(hasResult || attempt.grade !== undefined) && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const typed = gradeOf(grade, GRADE_WORDS);
            setRefusedGrade(typed === undefined ? grade : undefined);
            if (typed === undefined) onNotAGrade();
            else onGrade(typed);
          }}
        >
          <div className="grid grid-cols-[5rem_1fr] items-center">
            <label htmlFor={`${ids}-grade`} className="text-ink-soft">
              {t(language, "planGrade")}
            </label>
            <span className="flex gap-2">
              <input
                id={`${ids}-grade`}
                data-attempt-grade={attempt.id}
                value={grade}
                disabled={disabled}
                aria-invalid={notAGrade !== undefined}
                aria-describedby={notAGrade === undefined ? undefined : `${ids}-not`}
                onChange={(event) => onType(event.target.value)}
                className={`w-20 ${FIELD}`}
              />
              <button type="submit" data-attempt-grade-set={attempt.id} disabled={disabled} className={BUTTON}>
                {t(language, "planGradeSet")}
              </button>
            </span>
          </div>
          {notAGrade === undefined ? null : (
            <p id={`${ids}-not`} role="alert" data-attempt-not-a-grade className="mt-2 text-[var(--not-saved)]">
              {t(language, "planGradeNotAGrade", {
                text: notAGrade,
                pass: t(language, "planGradePass"),
                fail: t(language, "planGradeFail"),
              })}
            </p>
          )}
        </form>
      )}
      {/* the keyboard's drag: every column a card could be dropped on, this one selected */}
      <label className="grid grid-cols-[5rem_1fr] items-center">
        <span className="text-ink-soft">{t(language, "planMoveTo")}</span>
        <select
          data-attempt-move={attempt.id}
          value={keyOf(attempt)}
          disabled={disabled}
          onChange={(event) => {
            const to = semesters.find((at) => keyOf(at) === event.target.value);
            if (to !== undefined) onMove(to);
          }}
          className={FIELD}
        >
          {semesters.map((at) => (
            <option key={keyOf(at)} value={keyOf(at)}>
              {semesterSaid(language, at)}
            </option>
          ))}
        </select>
      </label>
      <div className="flex justify-between gap-2 border-t border-rule-soft pt-3">
        {hasResult && (
          <button type="button" data-attempt-retake={attempt.id} disabled={disabled} onClick={onRetake} className={LINK}>
            {t(language, "planRetake")}
          </button>
        )}
        <button
          type="button"
          data-attempt-remove={attempt.id}
          disabled={disabled}
          onClick={onRemove}
          className={`ms-auto ${LINK}`}
        >
          {t(language, "planRemove")}
        </button>
      </div>
    </div>
  );
}

/**
 * Adding a Course to a Semester, by its number or its name: what is typed is matched against the
 * Courses the Workspace knows — a number, a name in either language, or an offered entry — and
 * anything else is taken as the course number it was typed as, since a Course no file knows yet is
 * still a Course the student may plan. What was typed stays when the Course is not added.
 */
function AddCourse({
  language,
  label,
  courses,
  disabled,
  onAdd,
}: {
  language: Language;
  label: string;
  courses: readonly CourseFacts[];
  disabled: boolean;
  onAdd: (courseNumber: string) => void;
}): React.JSX.Element {
  const ids = useId();
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // opened to be typed in; `Popover` has already scrolled it into view
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  const offered = (course: CourseFacts): string => {
    const name = localized(language, course.name);
    return name === undefined ? course.courseNumber : `${course.courseNumber} ${name}`;
  };
  const resolve = (typed: string): string => {
    const folded = typed.toLocaleLowerCase();
    const match = courses.find(
      (course) =>
        course.courseNumber === typed ||
        offered(course).toLocaleLowerCase() === folded ||
        course.name?.he.toLocaleLowerCase() === folded ||
        course.name?.en?.toLocaleLowerCase() === folded,
    );
    return match?.courseNumber ?? typed;
  };
  return (
    <form
      data-plan-add
      onSubmit={(event) => {
        event.preventDefault();
        const typed = text.trim();
        if (typed !== "") onAdd(resolve(typed));
      }}
    >
      <label htmlFor={`${ids}-course`} className="font-semibold">
        {whole(label)}
      </label>
      <div className="mt-3 flex gap-2">
        <input
          id={`${ids}-course`}
          ref={input}
          data-plan-add-course
          list={`${ids}-courses`}
          value={text}
          placeholder={t(language, "planAddCourseHint")}
          onChange={(event) => setText(event.target.value)}
          className={`flex-1 ${FIELD}`}
        />
        <datalist id={`${ids}-courses`}>
          {courses.map((course) => (
            <option key={course.courseNumber} value={offered(course)} />
          ))}
        </datalist>
        <button type="submit" data-plan-add-submit disabled={disabled || text.trim() === ""} className={BUTTON}>
          {t(language, "planAddSubmit")}
        </button>
      </div>
    </form>
  );
}

/** The Plan screen's entry in the registry: after the Timetable, at `/plan`. */
export const PLAN_SCREEN: ScreenDefinition = {
  path: "/plan",
  label: "plan",
  render: (props) => <PlanScreen {...props} />,
};
