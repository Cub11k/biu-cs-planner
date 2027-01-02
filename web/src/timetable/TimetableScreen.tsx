import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { academicYearOf, academicYearSpan, semesterOf } from "./calendar.ts";
import { SEMESTER_STRING, SemesterMenu, semesterSaid } from "./SemesterMenu.tsx";
import { courseNameIn, type Semester } from "./catalog.ts";
import { fetchOfferings } from "./offerings.ts";
import {
  fetchTimetable,
  recordPick,
  removePick,
  takeNewTimes,
  type BlockedTime,
  type GroupPick,
  type PickSlot,
  type StateFileVersion,
  type TimetableQuery,
  type TimetableResult,
  type VariantShown,
} from "./picks.ts";
import {
  createVariant,
  deleteVariant,
  duplicateVariant,
  renameVariant,
  setPrimaryVariant,
} from "./variants.ts";
import { clashingGroups, isPicked, weekGroups, type WeekGroup } from "./week.ts";
import {
  AppShell,
  unauthorizedSaid,
  type AppShellProps,
  type ScreenDefinition,
  type ScreenProps,
} from "../AppShell.tsx";
import { CatalogAccount, catalogKnown, type CatalogState } from "./CatalogPane.tsx";
import { clashingCourses, movedPicks, namedClashes, semesterCredits } from "./courses.ts";
import { CourseList, creditsSaid } from "./CourseList.tsx";
import { CoursePanel } from "./CoursePanel.tsx";
import { CoursePicker } from "./CoursePicker.tsx";
import { Dialog } from "./Dialog.tsx";
import { REFUSAL_STRING, staleSaid, TimetableNotices, WeekUnread, type TimetableState } from "./TimetableNotices.tsx";
import { addToTray, removeFromTray } from "./tray.ts";
import { PlanDiffsPanel, planDiffKey } from "./PlanDiffsPanel.tsx";
import { applyPlanDiff, isActionable, type ActionablePlanDiff } from "./planDiffs.ts";
import { focusWhenLost } from "./focus.ts";
import { RegistrationConfirm } from "./RegistrationConfirm.tsx";
import {
  fetchRegistration,
  type MarkAnswer,
  markRegistered,
  unmarkRegistered,
  type RegistrationPreview,
} from "./registration.ts";
import { BlockedTimesEditor, type FormAnswer } from "./BlockedTimesEditor.tsx";
import {
  addBlockedTime,
  copyBlockedTimes,
  removeBlockedTime,
  replaceBlockedTime,
} from "./blockedTimes.ts";
import { shownTabIndex, VariantTabs, variantTabId } from "./VariantTabs.tsx";
import {
  calendarInUrl,
  examsInUrl,
  keepVariantInUrl,
  keepViewInUrl,
  pageUrl,
  semesterInUrl,
  variantInUrl,
  type SemesterInUrl,
} from "./variantUrl.ts";
import { WeekGrid } from "./WeekGrid.tsx";
import { WeekLine } from "./WeekLine.tsx";
import { DEFAULT_ORDER } from "./GeneratorOrder.tsx";
import { GeneratorPane, type MadeAnswer } from "./GeneratorPane.tsx";
import { fillVariant, generateVariant, type Candidate, type Candidates, type Order } from "./generator.ts";
import { ExamTimeline } from "./ExamTimeline.tsx";
import { useExams } from "./useExams.ts";

/**
 * A click waiting for the first Timetable answer, and the week it was made on.
 *
 * The query travels with it because the screen can be asked a different question while the
 * click waits — another Semester is what `useReloading` shows `loading` for — and one State
 * File holds every Semester, so its revision would happily accept a Pick saved into the
 * wrong one. A click is answered by the week it was made on or not at all.
 */
type HeldClick = { group: WeekGroup; query: TimetableQuery; tabsBefore: number };

/** A served Timetable answer: what an edit can be sent on. */
type Served = Extract<TimetableResult, { kind: "served" }>;

/**
 * An edit made while the re-read a refused (#334), unreadable or `no-view` answer (#440) asked for is
 * in flight, while an undo or redo or its re-read is (#455), or while earlier edits are still being sent
 * (#345, #566): sent on the answer that re-read, or the last of them, brings, or dropped and said so when it brings none. `madeOn` is the week on screen
 * when it was made, because an edit is about the Variant it was made on or about none.
 */
type HeldEdit = {
  madeOn: Served;
  /** Whether what the edit names is still there on `on`: it is dropped, and said so, when it is not. */
  still: (on: Served) => boolean;
  send: (on: Served) => Promise<TimetableResult | undefined>;
  drop: () => void;
};

/**
 * Whether two answers are about one Variant: by name, and by position while two share that name
 * (#322) — a Variant alone in its name is the same one wherever another writer moved it. A shared
 * name's position counts only while the list of names is unchanged: a Variant added, deleted or
 * moved may have put the namesake there.
 */
const sameVariant = (on: Served, madeOn: Served): boolean => {
  const names = (of: Served): string[] => of.variants.map((variant) => variant.name);
  const alone = (of: Served): boolean => names(of).filter((name) => name === madeOn.variantName).length <= 1;
  return (
    on.variantName === madeOn.variantName &&
    ((alone(on) && alone(madeOn)) ||
      (on.variantPosition === madeOn.variantPosition && JSON.stringify(names(on)) === JSON.stringify(names(madeOn))))
  );
};

/** The Blocked Time at `index` is still `was`: an edit names it by that index alone (#440, #453). */
const sameBlockedTime =
  (was: BlockedTime | undefined, index: number) =>
  (on: Served): boolean =>
    JSON.stringify(on.blockedTimes[index]) === JSON.stringify(was);

/** A Group among those of its slot: its number, and its Offering, as another may number one alike (#600). */
const inSlot = (number: string, semesters: GroupPick["semesters"]): string => JSON.stringify([number, semesters]);

/** The Group picked for this one's Course and Lesson Type, as `inSlot` names it. */
const pickedInSlot = (on: Served, group: WeekGroup): string | undefined => {
  const held = on.picks.find((pick) => pick.courseNumber === group.courseNumber && pick.lessonType === group.lessonType);
  return held && inSlot(held.groupNumber, held.semesters);
};

/** What the screen does about the Variant an edit that landed is about. */
type Follow = (about: VariantShown) => void;

/** The tab a student chose: a Variant's name, and its position for when two share it (#322). */
type VariantWanted = { name: string; position: number | undefined };

/** The button that opens the Catalog search, for the focus to come back to. */
const ADD_COURSE = "[data-add-course]";

/**
 * An edit the screen sends on the view on screen: given the week it was made on — its Semester
 * and the Variant shown — and that view's revision, it asks the API and answers with the
 * Timetable afterwards.
 */
type TimetableEdit = (query: TimetableQuery, basedOn: StateFileVersion) => Promise<TimetableResult>;

/**
 * Asks the API again whenever the Workspace changes, **without blanking what is on screen**.
 *
 * Every save moves the Workspace's change count — the watcher watches the root and filters
 * no filenames — so from the moment a Pick can be saved, the page that made it re-reads on
 * every edit. That reload is made idempotent rather than suppressed (#88): the answer
 * already on screen stays until the new one arrives, and only a first load, or a switch to
 * another Semester, shows `loading`, because then there is genuinely nothing to show.
 *
 * `load` is the question: memoise it on what it asks for, and a change to it is a change of
 * question rather than news about the folder.
 *
 * `keep` decides whether a fresh answer is **not** put on screen, the one on screen being kept
 * instead (#218). The count that comes back third is how many answers in a row were kept, `0`
 * once one is taken, so the screen can say what it is showing is the last it read. Fourth is the
 * answer on screen as of now, for a callback made by an earlier render. Fifth drops the read in
 * flight, for a caller that has learned the file moved after it was asked and is asking again.
 */
function useReloading<T>(
  load: () => Promise<T>,
  workspaceChanges: number,
  keep: (fresh: T, onScreen: { kind: "loading" } | T) => boolean = () => false,
): [
  { kind: "loading" } | T,
  (answer: T) => void,
  number,
  { readonly current: { kind: "loading" } | T },
  () => void,
] {
  const [answer, setAnswerState] = useState<{ kind: "loading" } | T>({ kind: "loading" });
  const [kept, setKept] = useState(0);
  /** What is on screen, for `keep` to compare a fresh answer with. */
  const onScreen = useRef<{ kind: "loading" } | T>({ kind: "loading" });
  const setAnswer = useCallback((next: { kind: "loading" } | T): void => {
    onScreen.current = next;
    setAnswerState(next);
    setKept(0);
  }, []);
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const shownFor = useRef<typeof load | undefined>(undefined);
  /**
   * Which answer the screen is showing. It has to be counted rather than flagged, because
   * a save is itself what moves the change count: the re-read it triggers can be sent
   * before the file is written and answer after the edit's own answer has already been
   * shown, and a bare "is this effect still current" flag would let that stale Variant
   * overwrite the new one. An answer older than what is on screen is dropped.
   */
  const shown = useRef(0);

  /** An answer from outside the effect — an edit's own — is the newest by definition. */
  const showAnswer = useCallback(
    (fresh: T): void => {
      shown.current += 1;
      setAnswer(fresh);
    },
    [setAnswer],
  );

  useEffect(() => {
    const mine = (shown.current += 1);
    if (shownFor.current !== load) setAnswer({ kind: "loading" });

    // `load` resolves rather than rejects for every answer the API can give, which is why
    // there is no `catch` here: a rejection would be a bug in the client, not an answer.
    void load().then((fresh) => {
      if (shown.current !== mine) return;
      shownFor.current = load;
      if (keepRef.current(fresh, onScreen.current)) setKept((count) => count + 1);
      else setAnswer(fresh);
    });

    return () => {
      // whatever this run asked for is no longer what the screen is waiting on
      shown.current += 1;
    };
  }, [load, workspaceChanges, setAnswer]);

  const dropRead = useCallback((): void => {
    shown.current += 1;
  }, []);

  return [answer, showAnswer, kept, onScreen, dropRead];
}

/**
 * Which re-read of the State File keeps the week on screen rather than replacing it (#218, ruled by
 * the maintainer on 2026-10-04, consistent with #184's ruling): **an answer nobody could read, over
 * a week the page had read.** The page learned nothing from it, so what it last read is still its
 * best account, and it stays with a sentence saying it is the last read (`picksReadStale`).
 *
 * **`refused` and `unauthorized` still replace the week**, and that difference is deliberate: from
 * those the page *did* learn something — the folder is not a Workspace or the file cannot be read,
 * or the Launch Token is retired — and a week drawn as if neither were so would be data shown as
 * known that the page now knows it cannot vouch for. `unreachable` replaces it too: a server that
 * is not there is something learned about everything the page could send. Unread data is never
 * drawn as known; read data is kept only with an account.
 */
export const keepReadWeek = (fresh: TimetableResult, onScreen: TimetableState): boolean =>
  fresh.kind === "unreadable-answer" && onScreen.kind === "served";

/**
 * The Timetable as the app opens it: the screen inside the app shell (`../AppShell.tsx`), which
 * holds the header — undo and redo, the scheme and the language — that this screen used to carry
 * itself (#294). It is the shell with this one screen, so whatever renders the Timetable alone
 * still gets the whole of what a student sees on it; `../App.tsx` renders the shell with every
 * screen that is built.
 */
export type TimetableScreenProps = Omit<AppShellProps, "screens">;

export function TimetableScreen(props: TimetableScreenProps): React.JSX.Element {
  return <AppShell screens={TIMETABLE_SCREENS} {...props} />;
}

/**
 * The Timetable's entry in the screen registry: the landing screen, at the root path. No subtitle:
 * the header used to name today's Semester, and the Semester shown is whichever the student chose
 * (#418), which the Semester menu says.
 */
export const TIMETABLE_SCREEN: ScreenDefinition = {
  path: "/",
  label: "timetable",
  render: (props) => <TimetablePane {...props} />,
};

const TIMETABLE_SCREENS: readonly ScreenDefinition[] = [TIMETABLE_SCREEN];

/**
 * The landing screen: the Semester menu (#418, #484), beside it and under it the Timetable of the
 * Semester it chose. It opens on the Semester the URL names, and on today's when it names none, as it
 * always did, and on the Exams only when the URL asks for them (#488).
 */
export function TimetablePane(props: ScreenProps): React.JSX.Element {
  const [shown, setShown] = useState<SemesterInUrl>(
    () => semesterInUrl(pageUrl()) ?? { academicYear: academicYearOf(props.today), semester: semesterOf(props.today) },
  );
  /** Kept over a change of Semester: a student comparing exam periods stays with them. */
  const [view, setView] = useState<TimetableView>(() => (examsInUrl(pageUrl()) ? "exams" : "week"));
  /** What "Suggest a week" ranks by, in order (#582): page state, kept over a change of Semester and never stored. */
  const [order, setOrder] = useState(DEFAULT_ORDER);
  /** Whether it suggests for Fall and Spring together (#584), kept as the order is. */
  const [together, setTogether] = useState(false);
  /** Whether the Exams are the Exam Calendar (#573), kept while the week is shown and over a change of Semester. */
  const [asCalendar, setAsCalendar] = useState(() => calendarInUrl(pageUrl()));
  const chooseView = (next: TimetableView, calendar = asCalendar): void => {
    keepViewInUrl(pageUrl(), next, calendar);
    setView(next);
    setAsCalendar(calendar);
  };
  const show = (academicYear: number, semester: Semester): void => {
    const next = { academicYear, semester };
    // the Semester goes into the URL at once, without a Variant: another Semester opens on its primary
    keepVariantInUrl(pageUrl(), next, undefined);
    setShown(next);
  };
  return (
    <div className="timetable">
      <SemesterMenu language={props.language} {...shown} onShow={show} />
      {/*
        Keyed by the Semester, so another Semester is a fresh mount (#418). Everything a Semester's
        Timetable holds — clicks held for the first read, edits held for a re-read, the Variant asked
        for, the confirmation open — is about that Semester, and none of it may be sent for, or drawn
        over, the next: an edit in flight when the Semester changes answers into the one it was made
        on, which is no longer mounted, and the one shown reads its own week.
      */}
      <SemesterTimetable
        key={`${shown.academicYear}/${shown.semester}`}
        {...props}
        {...shown}
        view={view}
        onView={chooseView}
        asCalendar={asCalendar}
        order={order}
        onOrder={setOrder}
        together={together}
        onTogether={setTogether}
      />
    </div>
  );
}

/** What the panel beside the Courses shows: the week, or the Exams in its place (#485). */
type TimetableView = "week" | "exams";

const VIEW_STRING = { week: "viewWeek", exams: "viewExams" } as const satisfies Record<TimetableView, StringKey>;

/**
 * The Timetable of one Semester of one Academic Year: its Variants, the Courses, and the week. Opening
 * a Course puts its Groups on the week as options and in the side pane as a list; pressing one in
 * either Picks it, and pressing its Pick removes it.
 *
 * It reaches the domain only through the typed client in ../api.ts, which is the only
 * thing on this side that knows the API contract (docs/design.md, "Architecture"). Undo and redo
 * are the shell's; this screen tells the shell which revision it is showing, and re-reads when a
 * step asks it to.
 */
function SemesterTimetable({
  academicYear,
  semester,
  language,
  tokenHeld,
  today,
  workspaceChanges,
  stepRereads,
  steps,
  steppedOn,
  onEdited,
  onActed,
  onRevision,
  notices,
  onUnsent,
  view,
  asCalendar,
  onView,
  order,
  onOrder,
  together,
  onTogether,
}: ScreenProps &
  SemesterInUrl & {
    view: TimetableView;
    asCalendar: boolean;
    /** As the Exam Timeline or the Exam Calendar, whichever was shown last, unless it is said which. */
    onView: (view: TimetableView, calendar?: boolean) => void;
    order: Order;
    onOrder: (order: Order) => void;
    together: boolean;
    onTogether: (together: boolean) => void;
  }): React.JSX.Element {
  /** The Course that is open: view state, and never a State File edit. */
  const [selected, setSelected] = useState<string | undefined>(undefined);
  /** The search that adds a Course is open. */
  const [adding, setAdding] = useState(false);
  /** The Group pointed at, in the side pane or on the week, which lights up on the week. */
  const [highlighted, setHighlighted] = useState<string | undefined>(undefined);
  const side = useRef<HTMLElement>(null);
  /** What has the focus once the Course is closed, whose panel had it. */
  const focusAfter = useRef<string | undefined>(undefined);
  const openCourse = (courseNumber: string): void => {
    setAdding(false);
    setSelected(courseNumber);
    // open already: its panel takes the focus again, so the press is seen to have been taken
    if (courseNumber === selected) side.current?.querySelector<HTMLElement>("[data-course-panel] h2")?.focus();
  };
  const closeCourse = (focus: string): void => {
    focusAfter.current = focus;
    setHighlighted(undefined);
    setSelected(undefined);
  };
  useEffect(() => {
    if (selected !== undefined || focusAfter.current === undefined) return;
    const wanted = side.current?.querySelector<HTMLElement>(focusAfter.current);
    (wanted ?? side.current?.querySelector<HTMLElement>(ADD_COURSE))?.focus();
    focusAfter.current = undefined;
  }, [selected]);
  /**
   * That a click was refused because the file had changed, and how many times this screen
   * has had to re-read for that reason.
   *
   * The notice stays until the next click is *made* rather than until the fresh week
   * arrives: it is the only account the student gets of a click that did nothing, and the
   * re-read it triggers lands in milliseconds.
   *
   * Cleared by the click and not by a later success, because more than one save can be in
   * flight at once — a held click draining while the student makes another — and a success
   * that cleared this would swallow the refusal of the click beside it, leaving a refused
   * click with no account at all. Whose refusal it was is not distinguished.
   *
   * Held as the sentence, because the refusal says what clicking again would now do (#104): still
   * possible, already done, or a conflict with what was saved since. The latest refusal's is said.
   */
  const [staleSave, setStaleSave] = useState<StringKey | undefined>(undefined);
  /**
   * That a click's answer arrived and could not be read, so whether it was saved is not known
   * (#231). Its own flag rather than the answer put on screen as the week, for the reason
   * `takeStep` gives for a step's: the arm is reached from the 200 as well as from the refusal,
   * so the click may have landed, and the page goes and looks rather than showing a blank week
   * in place of one it can re-read. The re-read would then replace an account held in
   * `timetable`, so the account is held here, and retired as `staleSave` is.
   *
   * Held as the sentence to say, because a second case shares everything else: a save refused as
   * `save-revision-unreadable` was made and its revision could not be read (#326), so it too may
   * have landed, and the page re-reads rather than replacing the week with a refusal.
   */
  const [unknownSave, setUnknownSave] = useState<StringKey | undefined>(undefined);
  /**
   * That an "apply to Plan" was refused because that Plan Diff is no longer there (#296): the Plan
   * or the Catalog moved since the page read it. Retired as `staleSave` is, by the next click.
   */
  const [planDiffStale, setPlanDiffStale] = useState(false);
  /** The other Semester a candidate made a Variant in (#584), and whether in that one only: neither is on screen. */
  const [madeIn, setMadeIn] = useState<{ semester: Semester; only: boolean } | undefined>(undefined);
  /**
   * A Pick refused `state-file-changed` that would still work on the file as it now is (#409): the
   * Group, whether the click asked for its removal, and the week it was made on. Offered as one
   * button beside `picksStaleStillPossible`, which re-sends it through the ordinary guarded save.
   * Only a Pick, and only `still-possible`, as ruled on #409's thread on 2026-12-19. It expires on the
   * next click, as `staleSave` does, and on showing another Variant, which is not the one it is for.
   */
  const [reapplyOffer, setReapplyOffer] = useState<
    { group: WeekGroup; remove: boolean; madeOn: Served } | undefined
  >(undefined);
  /**
   * The confirmation marking a Variant registered is asking (#297): which Variant, and what "apply
   * all" would do as read when it was pressed. Shown only while that Variant is still the one on
   * screen — a tab switched under it is a different question.
   */
  const [registering, setRegistering] = useState<
    { variant: string; preview: RegistrationPreview } | undefined
  >(undefined);
  const [rereads, setRereads] = useState(0);
  /**
   * The answer on screen when a click's answer could not show a week, was about a tab left since
   * (#451), or a step was answered (#455), while the re-read that asks for is still in flight (#231) — on screen, not the one the click was sent on, which a re-read
   * served before the save may have replaced with another answer at the same spent revision (#440).
   * The click may have spent the revision on screen, so this screen tells the shell it has no
   * revision to step from until a newer answer lands — a press sent on a revision the click may
   * have spent would come back `historyStale`. Held by identity, as `refusedOn` is.
   */
  const [awaitingFrom, setAwaitingFrom] = useState<TimetableState | undefined>(undefined);
  /**
   * Clicks made before the first Timetable answer arrived, in the order they were made.
   *
   * The Catalog and the Picks are asked for in parallel, so the week is clickable while the
   * State File has not been read. A click made then cannot be sent: it has no revision to
   * be based on, and `undefined` there is the claim that there is no State File at all —
   * which #90's guard refuses, leaving the student told a file changed that never did.
   *
   * So it is held. Of the three shapes #111 weighs this is the one that keeps the click:
   * the alternatives either drop it silently or spend a sentence saying it was dropped, and
   * a click on a Group is a small thing to have to make twice.
   */
  const [held, setHeld] = useState<readonly HeldClick[]>([]);
  /**
   * That a click was not saved and nothing else says why: a held one was dropped, or one was refused
   * with no reason (#436). Leaving the Semester or the screen is said by the shell instead (#440).
   */
  const [heldLost, setHeldLost] = useState(false);
  /** That a held click is in flight, so the drain below sends one at a time. */
  const sending = useRef(false);
  /**
   * The answer on screen when a held click's save was refused as stale, or answered with no week to
   * show, held by identity.
   *
   * A stale refusal leaves the week on screen alone — deliberately, so the student keeps a
   * week they can still read — and triggers a re-read. Until that re-read lands, the answer
   * on screen carries a revision the file has already moved past, and firing the next held
   * click at it would be sending a request that cannot succeed. So the drain waits for *any*
   * newer answer: by identity and not by revision, because a file reverted to the revision it
   * had is still news, and waiting for a different string would wait for ever.
   */
  const refusedOn = useRef<TimetableState | undefined>(undefined);
  /**
   * The answer on screen when a save was refused `state-file-changed`, while the re-read that refusal asked
   * for is still in flight (#334). The revision on screen is spent until that re-read lands, so an
   * edit made now would be refused again — the second click in PR #333's capture left 28 ms after
   * the re-read was answered and before it was drawn. So an edit made while this is the answer on
   * screen is held in `heldEdits`, and sent on whatever the re-read brings: the wait undo already
   * makes after a step (`steppedOn` in `../AppShell.tsx`, ADR-0013). Held by identity, as
   * `refusedOn` is.
   */
  const [rereadingFrom, setRereadingFrom] = useState<TimetableState | undefined>(undefined);
  /**
   * The answer on screen whose revision someone else's save spent: a click or a step was refused on it.
   * Unlike `rereadingFrom` it outlives a re-read that was kept, so undo stays off until a week is drawn (#455).
   */
  const [spentElsewhere, setSpentElsewhere] = useState<TimetableState | undefined>(undefined);
  const heldEdits = useRef<HeldEdit[]>([]);
  /** How many edits are held, so the screen can say so while they wait. */
  const [heldEditCount, setHeldEditCount] = useState(0);
  /**
   * Drains of `heldEdits` begun, and those whose last answer has been drawn (#345). An edit sent at once
   * is a drain of one (`sendNow`, #566). While one is in flight, an edit made now would go out on a
   * revision it is about to spend, so it is held too and sent after it. Begun is a ref, so a click sees a drain the moment it starts; done
   * is state, so the drain ends with the render that draws its last answer and not before.
   */
  const drainsBegun = useRef(0);
  const [drainsDone, setDrainsDone] = useState(0);
  /** Leaving this Semester or this screen drops what is not sent yet, and the shell says so (#111, #440). */
  const unsent = useRef<() => boolean>(() => false);
  /** The student left: what this screen would say about a click is the shell's to say. */
  const left = useRef(false);
  useEffect(() => {
    // a click on its way is sent, whatever becomes of it
    unsent.current = () => held.length > (sending.current ? 1 : 0) || heldEdits.current.length > 0;
  });
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      if (unsent.current()) onUnsent();
    };
  }, [onUnsent]);

  /**
   * The Variant tab the student chose, or `undefined` for the primary — which is what a Semester
   * opens on (#281). View state and never a State File edit.
   *
   * A ref rather than state, so that choosing a tab is a **re-read** of the same question and not
   * a new question: `useReloading` blanks the screen to `loading` for a new one, and a student
   * flicking between tabs should keep a week to look at until the next one arrives. What the
   * screen *shows* is never read from here — it is `timetable.variantName`, the Variant the
   * answer on screen is about — so a click made while the next tab is on its way still names the
   * Variant the student was looking at when they clicked.
   *
   * By name **and position** (#322): two Variants may share a name, and the position is what
   * reaches the second of them. The server honours the position only while the Variant there
   * carries the name.
   */
  const variantWanted = useRef<VariantWanted | undefined>(undefined);
  /** How many times the student chose a tab, so an edit's answer can tell they did since it was made (#451). */
  const tabsChosen = useRef(0);
  /**
   * Seeded once from the URL, so a reload opens the tab that was open (#325) — the server answers
   * with the primary when it no longer exists, and the page follows that answer below.
   */
  const seeded = useRef(false);
  if (!seeded.current) {
    seeded.current = true;
    variantWanted.current = variantInUrl(pageUrl(), { academicYear, semester }, {
      academicYear: academicYearOf(today),
      semester: semesterOf(today),
    });
  }
  /** The week, as the panel the Variant tabs control (#324). */
  const weekPanelId = useId();

  const askCatalog = useCallback(
    () => fetchOfferings(api, { academicYear, semester }),
    [academicYear, semester],
  );
  const askTimetable = useCallback(() => {
    const asked = variantWanted.current;
    return fetchTimetable(api, {
      academicYear,
      semester,
      variant: asked?.name,
      position: asked?.position,
    }).then((answer) => {
      // The tab asked for is gone — another window deleted or renamed it — and the server has
      // answered with the primary instead. The page follows the answer rather than going on
      // asking for a Variant no file holds, so the next new Variant of that name cannot steal
      // the screen. Only if nobody has chosen another tab since this read went out.
      if (
        answer.kind === "served" &&
        asked !== undefined &&
        answer.variantName !== asked.name &&
        variantWanted.current === asked
      ) {
        variantWanted.current = undefined;
      }
      return answer;
    });
  }, [academicYear, semester]);

  const [catalog]: [CatalogState, ...unknown[]] = useReloading(askCatalog, workspaceChanges);
  /** How many re-reads in a row came back unreadable over the week on screen, which stays (#218). */
  const [timetable, setTimetable, readsKept, onScreen, dropRead]: [
    TimetableState,
    (answer: TimetableResult) => void,
    number,
    { readonly current: TimetableState },
    () => void,
  ] = useReloading(askTimetable, workspaceChanges + rereads + stepRereads, keepReadWeek);
  /**
   * `readsKept` as of now, for the two waits below to note when they start: a wait ends with a
   * kept read only if the count rose **after** it began, since an earlier kept read may already
   * be on screen when a refusal starts a new one.
   */
  const readsKeptNow = useRef(readsKept);
  readsKeptNow.current = readsKept;
  /** `readsKept` when the current `state-file-changed` wait began (#334). */
  const keptWhenRereadBegan = useRef(0);
  /** `readsKept` when the held-click drain's `refusedOn` was set. */
  const keptWhenRefused = useRef(0);
  /** `readsKept` when `awaitingFrom` was set, to tell a kept re-read (#345, #440). */
  const keptWhenAwaitBegan = useRef(0);
  /**
   * Whether an edit made now has to wait for a `state-file-changed` re-read (#334): the answer
   * on screen when the refusal came is still there, **and** that re-read has not come back
   * unreadable and been kept (#218). Decided from this render, not from the effect below that ends
   * the wait: the render that draws a kept week comes before that effect, and a click landing
   * between the two used to be held and then dropped, though the re-read it waited for was over.
   */
  const waitingForReread =
    rereadingFrom !== undefined &&
    rereadingFrom === timetable &&
    readsKept <= keptWhenRereadBegan.current;
  /**
   * Whether an edit made now has to wait for the re-read an unreadable or `no-view` answer asked for
   * (#440): the answer on screen when it came is still there, so its revision may be spent, and that
   * re-read has not come back unreadable and been kept. The drain below sends it on what the
   * re-read brings, as it does for `waitingForReread`.
   */
  const waitingForAnswerReread =
    awaitingFrom !== undefined &&
    awaitingFrom === timetable &&
    readsKept <= keptWhenAwaitBegan.current;
  /**
   * An undo or redo is on its way (#455): it may spend the revision on screen, so an edit made now waits
   * for its answer, and then — when it moved the file, or may have — for the re-read it asked for. That
   * second wait is noted while rendering, before an effect could send anything on the spent revision, and
   * it is on what is on screen now: an older read may have been drawn since the press.
   */
  const stepInFlight = steppedOn !== undefined && steppedOn.why === undefined;
  /** What became of the last step, as of now, for a click held behind it. */
  const stepAnswered = useRef(steppedOn?.why);
  stepAnswered.current = steppedOn?.why;
  const [stepsReread, setStepsReread] = useState(stepRereads);
  if (stepsReread !== stepRereads) {
    setStepsReread(stepRereads);
    keptWhenAwaitBegan.current = readsKept;
    setAwaitingFrom(timetable);
    if (steppedOn?.why === "stale") setSpentElsewhere(timetable);
  }
  /**
   * Whether an edit made now is held: for a step or either re-read, or behind clicks and edits waiting
   * or being sent (#345).
   */
  const holding = (): boolean =>
    stepInFlight ||
    waitingForReread ||
    waitingForAnswerReread ||
    held.length > 0 ||
    heldEdits.current.length > 0 ||
    drainsBegun.current > drainsDone;

  /** Sends an edit that nothing holds, and holds the ones made before its answer is drawn. */
  const sendNow = (sent: Promise<TimetableResult>): Promise<TimetableResult> => {
    drainsBegun.current += 1;
    return sent.finally(() => setDrainsDone((count) => count + 1));
  };

  const offerings = catalog.kind === "served" ? catalog.offerings : [];
  /**
   * The Picks, or `undefined` for *not read yet* — which is not the same as a Variant with
   * no Picks in it. The week draws the difference and a click depends on it: an `[]` here
   * would draw a Pick as a pencil option and let a click remove it by trying to record it
   * (#111).
   */
  const picks = timetable.kind === "served" ? timetable.picks : undefined;
  /**
   * The Clashes, and `[]` — *nothing Clashes* — for every answer that is not served, which is a
   * claim no such answer makes. **It is true only because of an invariant** (#120, #184): a Clash
   * is drawn on a Pick and nowhere else, and no Group is drawn as a Pick from an answer that is not
   * served (`picks` above is `undefined`, so every tile is `is-unread`). Anything that draws a Group
   * from such an answer — a held click shown optimistically, an option's hatching, a Blocked Time —
   * has to make this `Clash[] | undefined` first; `unread.browser.test.tsx` fails if it does not.
   */
  const clashes = timetable.kind === "served" ? timetable.clashes : [];
  const variantWarnings = timetable.kind === "served" ? timetable.variantWarnings : [];
  /** The Course chosen, with the Groups of every Offering it has in this Semester (#459). */
  const chosenOfferings = offerings.filter((offering) => offering.courseNumber === selected);
  const chosen = chosenOfferings[0] && {
    ...chosenOfferings[0],
    groups: chosenOfferings.flatMap(({ groups, semesters }) => groups.map((group) => ({ ...group, semesters }))),
  };
  /** Which tab is shown, by position, or -1 while there is none. */
  const shownTab =
    timetable.kind === "served"
      ? shownTabIndex(timetable.variants, { name: timetable.variantName, position: timetable.variantPosition })
      : -1;

  /** A picked Course the Catalog no longer names shows its number, which it always has. */
  const nameOf = (courseNumber: string): string => courseNameIn(offerings, courseNumber, language);

  /**
   * What the screen does with the answer to any edit it sent — a Pick, and every Variant edit
   * after #281, which all answer with the Timetable and can all be refused the same ways.
   *
   * `follow` runs once the edit landed, on the answer's week or the Variant a `no-view` names (#451),
   * for an edit that moves which Variant the student is looking at: the one just made, renamed or made
   * primary, and the primary after a delete.
   *
   * `tabsBefore` is `tabsChosen` when the edit was made. A student who chose a tab since keeps it: the
   * answer is not followed, and a week of the tab they left is read again rather than drawn.
   */
  const settle = useCallback(
    (answer: TimetableResult, tabsBefore: number, follow?: Follow): TimetableResult => {
    // The revision on screen may be spent, so the undo buttons wait for a re-read, as they do after a
    // step, and so does an edit made before it lands (`waitingForAnswerReread`, #440).
    const readAgain = (): void => {
      keptWhenAwaitBegan.current = readsKeptNow.current;
      setAwaitingFrom(onScreen.current);
      dropRead();
      setRereads((count) => count + 1);
    };
    const chosenSince = tabsChosen.current !== tabsBefore;
    // Not saved, and answered after the student left, so nothing below is drawn. The one reason left
    // out may have saved.
    if (
      left.current &&
      (answer.kind === "unauthorized" ||
        (answer.kind === "refused" && answer.reason !== "save-revision-unreadable"))
    ) {
      onUnsent();
    }
    // The file is not what this page was showing, so the click was refused rather than
    // allowed to destroy whoever else's edit (#90). The week on screen is kept and
    // re-read: replacing it with the refusal would blank a week the student can still
    // see, and would throw away the revision the next click needs.
    if (answer.kind === "refused" && answer.reason === "state-file-changed") {
      setStaleSave(staleSaid(answer.reapply));
      // the latest refusal is the one said, and `save` offers it again only if it was a Pick (#409)
      setReapplyOffer(undefined);
      // and until the re-read lands, an edit made on this answer waits for it (#334)
      keptWhenRereadBegan.current = readsKeptNow.current;
      setRereadingFrom(onScreen.current);
      setSpentElsewhere(onScreen.current);
      dropRead();
      setRereads((count) => count + 1);
      return answer;
    }
    // An answer nobody could read, which is **not** the claim that nothing was written: the
    // arm is reached from the 200 as well as from the refusal (#231). So everything that
    // holds a revision goes and looks, as `takeStep` does for a step whose answer could not
    // be read (#206) — the week, the two buttons, and the header's switch — and the week on
    // screen is kept until the re-read replaces it. None of the three is a claim about
    // whether the click landed; all three are ways of finding out.
    //
    // An edit made before that re-read lands waits for it (`waitingForAnswerReread`, #440), as a
    // press waits after a step (`steppedOn`): the revision on screen may be spent.
    // A save that landed with no week to show (#414) is re-read the same way, and said as saved.
    if (
      answer.kind === "unreadable-answer" ||
      answer.kind === "no-view" ||
      (answer.kind === "refused" && answer.reason === "save-revision-unreadable")
    ) {
      setUnknownSave(
        answer.kind === "unreadable-answer"
          ? "picksSaveAnswerUnreadable"
          : answer.kind === "no-view"
            ? "editSavedRereading"
            : "saveUnconfirmed",
      );
      if (answer.kind === "no-view" && answer.variantName !== undefined && !chosenSince) {
        follow?.({ variantName: answer.variantName, variantPosition: answer.variantPosition });
      }
      readAgain();
      onEdited(answer.kind === "no-view" ? answer.warnings : undefined);
      return answer;
    }
    // A refusal with no reason is about the request and says nothing of the file (#436): the week it
    // was made on is still what was read, and the click was not saved.
    if (answer.kind === "refused" && answer.reason === undefined) {
      setHeldLost(true);
      return answer;
    }
    if (
      answer.kind === "served" &&
      chosenSince &&
      (answer.variantName !== variantWanted.current?.name || answer.variantPosition !== variantWanted.current.position)
    ) {
      readAgain();
      onEdited(answer.warnings);
      return answer;
    }
    if (answer.kind === "served") follow?.(answer);
    setTimetable(answer);
    // An edit makes an undo available and empties the redo stack, and a save's answer
    // does not carry the two flags. The change count reports it a poll later, which is
    // seconds of a greyed-out button the student has already earned — so it is asked for
    // here, and the poll's own answer is then the same one.
    //
    // `onEdited` is the same argument for the same reason: this write moved the file's
    // revision, and the header's language switch is holding its own.
    // the answer's Warnings, which the shell says once (#172)
    if (answer.kind === "served") onEdited(answer.warnings);
    return answer;
    },
    [setTimetable, onEdited, onUnsent, onScreen, dropRead],
  );

  /** The last Group this page picked, or may have, by Course and Lesson Type: not another writer's (#440). */
  const lastPicked = useRef(new Map<string, string>());

  /**
   * Picking, and un-picking. One call per click, which is what ADR-0013 makes one undo
   * entry, and the answer carries the Variant as it stands afterwards — so the screen shows
   * what the file holds rather than what it hoped the file would hold.
   *
   * `basedOn` and `query` are parameters rather than read from this render: a held click is
   * sent on the revision the *arriving* answer carries, and it belongs to the week it was
   * made on rather than the week now on screen (`HeldClick`). The week and the revision a
   * save claims still come from one read — that is the rule (docs/design.md, "External
   * edits") — it is just no longer always the read on screen at the moment of the click.
   *
   * The answer comes back as well as being shown, because the drain has to know whether this
   * revision was refused before it sends the next held click at the same one.
   */
  const save = useCallback(
    (
      group: WeekGroup,
      remove: boolean,
      basedOn: StateFileVersion,
      query: TimetableQuery,
      sentOn: TimetableState,
      tabsBefore: number,
    ): Promise<TimetableResult> => {
      const slot = { courseNumber: group.courseNumber, lessonType: group.lessonType };
      const done = remove
        ? removePick(api, query, slot, basedOn)
        : // the snapshot is taken from the Meetings the page was showing: a Pick carries the
          // Group's Meetings as they stood when it was made (GLOSSARY.md, "Pick")
          recordPick(
            api,
            query,
            {
              ...slot,
              groupNumber: group.number,
              semesters: group.semesters,
              meetings: [...group.meetings],
            } as GroupPick,
            basedOn,
          );

      return done.then((answer) => {
        settle(answer, tabsBefore);
        const mayHaveSaved = answer.kind !== "refused" || answer.reason === "save-revision-unreadable";
        if (!remove && mayHaveSaved) lastPicked.current.set(JSON.stringify(slot), inSlot(group.number, group.semesters));
        if (
          answer.kind === "refused" &&
          answer.reason === "state-file-changed" &&
          answer.reapply === "still-possible" &&
          sentOn.kind === "served"
        ) {
          setReapplyOffer({ group, remove, madeOn: sentOn });
        }
        return answer;
      });
    },
    [settle],
  );

  /**
   * A press of undo or redo in the shell is the account owed now, so whatever this screen said
   * about the last click is retired — as a press here used to retire it before the buttons moved
   * into the shell (#294).
   */
  useEffect(() => {
    if (steps === 0) return;
    setStaleSave(undefined);
    setReapplyOffer(undefined);
    setPlanDiffStale(false);
    setMadeIn(undefined);
    setUnknownSave(undefined);
    setHeldLost(false);
  }, [steps]);

  /** The tab shown goes into the URL, so a reload or a bookmark opens it again (#325). */
  const shownName = timetable.kind === "served" ? timetable.variantName : undefined;
  const shownPosition = timetable.kind === "served" ? timetable.variantPosition : undefined;
  useEffect(() => {
    if (shownName !== undefined) {
      keepVariantInUrl(pageUrl(), { academicYear, semester }, { name: shownName, position: shownPosition });
    }
  }, [shownName, shownPosition, academicYear, semester]);

  /**
   * Which revision the shell may step from: the one on screen, once the State File has been read
   * and no re-read an unreadable answer asked for is still on its way. `undefined` otherwise — a
   * served view's revision is `string | undefined`, and `undefined` is the claim that there is no
   * State File, which the server fails closed on (#111).
   *
   * A layout effect, so the shell hears it before the browser paints: the buttons are enabled in
   * the same frame as the week that makes them pressable, as they were while this screen drew them.
   */
  useLayoutEffect(() => {
    onRevision(
      timetable.kind === "served" &&
        timetable.version !== undefined &&
        awaitingFrom !== timetable &&
        spentElsewhere !== timetable
        ? { version: timetable.version, answer: timetable, semester: { academicYear, semester } }
        : undefined,
    );
  }, [timetable, awaitingFrom, spentElsewhere, onRevision, academicYear, semester]);

  /** Whatever became of the last click or press, the one being made now is the account owed. */
  const retireNotices = (): void => {
    setHeldLost(false);
    setStaleSave(undefined);
    setReapplyOffer(undefined);
    setPlanDiffStale(false);
    setMadeIn(undefined);
    setUnknownSave(undefined);
    onActed();
  };

  /**
   * Sends one edit on the view on screen, naming the Variant it shows. Not offered before the
   * State File has been read — there is no revision to base it on (#111) — which is why the
   * controls that call this are disabled until then.
   */
  const sendEdit = (
    edit: TimetableEdit,
    follow?: Follow,
    still?: HeldEdit["still"],
  ): Promise<TimetableResult | undefined> => {
    if (timetable.kind !== "served") return Promise.resolve(undefined);
    retireNotices();
    const tabsBefore = tabsChosen.current;
    const sendOn = (on: Served): Promise<TimetableResult> => {
      const query = { academicYear, semester, variant: on.variantName, position: on.variantPosition };
      return edit(query, on.version).then((answer) => settle(answer, tabsBefore, follow));
    };
    return holding() ? hold(timetable, sendOn, still) : sendNow(sendOn(timetable));
  };

  /**
   * Holds an edit until the re-read that `holding` waits for has landed (#334, #440),
   * and answers with what became of it once it is sent — or `undefined` if it is dropped.
   */
  const hold = (
    madeOn: Served,
    send: (on: Served) => Promise<TimetableResult | undefined>,
    still: HeldEdit["still"] = () => true,
  ): Promise<TimetableResult | undefined> => {
    // asked for by a read answered after the student left, when nothing drains the queue any more
    if (left.current) {
      onUnsent();
      return Promise.resolve(undefined);
    }
    return new Promise((resolve) => {
      heldEdits.current.push({
        madeOn,
        still,
        send: (on) => send(on).then((answer) => (resolve(answer), answer)),
        drop: () => resolve(undefined),
      });
      setHeldEditCount(heldEdits.current.length);
    });
  };

  /**
   * The held edits, once the answer they wait for is on screen: sent one after another, each on
   * the answer the one before it brought, because each save moves the revision. One that is
   * refused, or a re-read that brought no week, ends the queue, and the rest are dropped with
   * `picksHeldLost` rather than vanishing (#334). So is one made on a Variant no longer shown, or
   * naming something the answer no longer holds where it was (`still`).
   * Edits held while a drain is in flight are the next drain, on the answer the last one drew (#345).
   */
  useEffect(() => {
    if (timetable.kind === "loading" || stepInFlight || drainsBegun.current > drainsDone) return;
    if (rereadingFrom !== undefined) {
      // The re-read came back unreadable and the week on screen was kept (#218): no revision came
      // with it, so the held edits are not sent on the one they were waiting to leave — they are
      // reported as not sent, never re-sent on a state that may have changed.
      if (timetable === rereadingFrom && readsKept > keptWhenRereadBegan.current) {
        setRereadingFrom(undefined);
        const dropped = heldEdits.current.splice(0);
        setHeldEditCount(0);
        for (const edit of dropped) edit.drop();
        if (dropped.length > 0) setHeldLost(true);
        return;
      }
      if (timetable === rereadingFrom) return;
      setRereadingFrom(undefined);
    }
    // An edit's answer could not show its week (no view, unreadable): the revision on screen may be
    // spent, so edits held since wait for that re-read, and are dropped and said so if it is kept.
    if (awaitingFrom === timetable && heldEdits.current.length > 0) {
      if (readsKept <= keptWhenAwaitBegan.current) return;
      const dropped = heldEdits.current.splice(0);
      setHeldEditCount(0);
      for (const edit of dropped) edit.drop();
      setHeldLost(true);
      return;
    }
    // clicks held since before the first read go first: both queues at once would spend one revision
    if (held.length > 0) return;
    const waiting = heldEdits.current.splice(0);
    if (waiting.length === 0) return;
    setHeldEditCount(0);
    drainsBegun.current += 1;

    void waiting.reduce<Promise<TimetableState | undefined>>(
      (previous, next) =>
        previous.then((on) => {
          if (on?.kind !== "served" || !sameVariant(on, next.madeOn) || !next.still(on)) {
            next.drop();
            setHeldLost(true);
            if (left.current) onUnsent();
            return undefined;
          }
          return next.send(on);
        }),
      Promise.resolve(timetable),
    ).finally(() => setDrainsDone((count) => count + 1));
    // `heldEditCount`: an edit held by a callback of an earlier render may come after the re-read it
    // waits for was drawn, and nothing else would send it
  }, [timetable, rereadingFrom, readsKept, drainsDone, awaitingFrom, held, heldEditCount, stepInFlight, onUnsent]);

  /**
   * A form's edit, answered with whether it landed (#324): the Blocked Time form stays open, with
   * what the student typed, until the answer says the save went through, and says beside itself why
   * it did not. Anything but a served answer is not "landed" — an answer nobody could read may have
   * landed, and the form is then the student's to close.
   *
   * A form can be open while the file moves, so what it was opened on is checked before it is sent
   * as well as after a wait (`still`, #453).
   */
  const formEdit = async (edit: TimetableEdit, still: HeldEdit["still"] = () => true): Promise<FormAnswer> => {
    const gone = (): boolean => onScreen.current.kind === "served" && !still(onScreen.current);
    // nothing is sent, and what the screen said about the save before this one is over
    if (gone()) retireNotices();
    const answer = gone() ? undefined : await sendEdit(edit, undefined, still);
    if (answer?.kind === "served" || answer?.kind === "no-view") return { landed: true };
    if (answer !== undefined) return { landed: false, said: notSavedSaid(language, answer, tokenHeld) };
    return { landed: false, said: gone() ? t(language, "blockedChanged") : undefined };
  };

  /** Showing another tab: a re-read of the same question, never a State File edit. */
  const showVariant = (name: string, position: number): void => {
    variantWanted.current = { name, position };
    tabsChosen.current += 1;
    setReapplyOffer(undefined);
    setRereads((count) => count + 1);
  };

  /** After an edit that moves the student to a Variant, the page asks about that one from now on. */
  const followAnswer: Follow = (about) => {
    variantWanted.current = { name: about.variantName, position: about.variantPosition };
  };

  const variantEdits =
    timetable.kind === "served"
      ? {
          // with no name, for the server to give it the next free letter
          create: () => sendEdit((query, basedOn) => createVariant(api, query, undefined, basedOn), followAnswer),
          duplicate: () =>
            sendEdit((query, basedOn) => duplicateVariant(api, query, basedOn), followAnswer),
          rename: (name: string) =>
            sendEdit(
              async (query, basedOn) => {
                const answer = await renameVariant(api, query, query.variant ?? "", name, basedOn);
                // a student who pressed this tab meanwhile wants it still, under its new name (#451)
                const wanted = variantWanted.current;
                if (
                  (answer.kind === "served" || answer.kind === "no-view") &&
                  answer.variantName !== undefined &&
                  wanted?.name === query.variant &&
                  wanted?.position === query.position
                ) {
                  variantWanted.current = { name: answer.variantName, position: answer.variantPosition };
                }
                return answer;
              },
              followAnswer,
            ),
          makePrimary: () =>
            sendEdit(
              (query, basedOn) => setPrimaryVariant(api, query, query.variant ?? "", basedOn),
              followAnswer,
            ),
          // Marking registered asks first (#297): what "apply all" would change is read and shown,
          // and nothing is written until the student answers. With nothing to offer — no Plan Diff
          // to apply and nothing to register — there is no question, and the Variant is marked.
          markRegistered: () => {
            const on = timetable;
            retireNotices();
            void fetchRegistration(api, {
              academicYear,
              semester,
              variant: on.variantName,
              position: on.variantPosition,
            }).then((preview) => {
              const nothing =
                preview.kind === "served" &&
                preview.registers.length === 0 &&
                !preview.planDiffs.some(isActionable);
              if (!nothing) {
                setRegistering({ variant: on.variantName, preview });
                return;
              }
              // the Variant the preview was about, named outright: the student may have switched
              // tabs while it was read, and a mark is about the tab it was pressed on
              const pressedOn = { variant: on.variantName, position: on.variantPosition };
              void sendEdit(
                (query, basedOn) =>
                  markRegistered(api, { ...query, ...pressedOn }, pressedOn.variant, { applyDiffs: false }, basedOn).then(
                    (answer) => markAnswered(answer, query),
                  ),
                followAnswer,
              );
            });
          },
          unmarkRegistered: () =>
            sendEdit((query, basedOn) => unmarkRegistered(api, query, query.variant ?? "", basedOn)),
          // the answer is about the primary that is left, which is what no choice means
          remove: () =>
            sendEdit(
              (query, basedOn) => deleteVariant(api, query, query.variant ?? "", basedOn),
              () => {
                variantWanted.current = undefined;
              },
            ),
        }
      : undefined;

  /**
   * "Use this week" for one of the Generator's candidates (#445): an ordinary edit, and the
   * Variant made, or filled in (#583), is the one shown next. One the server would no longer make wrote nothing, so the
   * Timetable is read again in its place, as after a stale Plan Diff.
   *
   * It is sent on the revision the candidate was worked out from and not the one on screen, so a
   * candidate of a Tray edited since is refused as stale.
   */
  const onMakeGenerated = async (
    candidate: Candidate,
    { filling, version, other }: Candidates,
  ): Promise<MadeAnswer> => {
    let gone = false;
    const answer = await sendEdit(async (query) => {
      const made = await (filling
        ? fillVariant(api, query, candidate.choices, version)
        : generateVariant(api, query, candidate, t(language, "generatorVariantWord"), version));
      if (made.kind !== "candidate-gone") return made;
      gone = true;
      if (left.current) onUnsent();
      // about the tab wanted by now, which the student may have changed while this was on its way
      return askTimetable();
    }, followAnswer);
    if (gone) return "gone";
    if (answer?.kind !== "served" && answer?.kind !== "no-view") return "not-made";
    if (candidate.other !== undefined && other !== undefined) {
      setMadeIn({ semester: other.semester, only: candidate.choices.length === 0 });
    }
    return "made";
  };

  /** Adding a Course to the Tray, which also shows its Groups: it is there to be scheduled. */
  const onAddToTray =
    timetable.kind === "served"
      ? (courseNumber: string): void => {
          openCourse(courseNumber);
          sendEdit((query, basedOn) => addToTray(api, query, courseNumber, basedOn));
        }
      : undefined;

  /** Taking a Course out, with its Picks, which goes back to the list; its Groups leave the week with it. */
  const onRemoveFromTray =
    timetable.kind === "served"
      ? (courseNumber: string): void => {
          closeCourse(ADD_COURSE);
          sendEdit((query, basedOn) => removeFromTray(api, query, courseNumber, basedOn));
        }
      : undefined;

  /** "Use the new times" (#586), of one moved Pick or of every one of the Variant: one edit either way. */
  const onNewTimes =
    timetable.kind === "served"
      ? (slot?: PickSlot): void => void sendEdit((query, basedOn) => takeNewTimes(api, query, slot, basedOn))
      : undefined;

  const planDiffs = timetable.kind === "served" ? timetable.planDiffs : [];
  /** The Plan Diff whose apply was pressed, and where it was listed: its button leaves with it (#493). */
  const applied = useRef<{ key: string; index: number } | undefined>(undefined);
  useEffect(() => {
    if (applied.current === undefined || timetable.kind !== "served") return;
    const { key, index } = applied.current;
    if (timetable.planDiffs.some((diff) => planDiffKey(diff) === key)) return;
    applied.current = undefined;
    const rows = side.current?.querySelectorAll("[data-plan-diff-entry]");
    focusWhenLost(
      rows?.[Math.min(index, rows.length - 1)]?.querySelector<HTMLElement>("button"),
      side.current?.querySelector<HTMLElement>("#plan-diffs-heading"),
      side.current?.querySelector<HTMLElement>(ADD_COURSE),
    );
  }, [timetable]);

  /**
   * "Apply to Plan" for one Plan Diff (#296; ADR-0008), from the list under the Courses. One
   * request and one undo step; the answer is the Timetable afterwards, so the entry
   * leaves the screen because the server says the Plan Diff is gone, not because the page assumed it.
   * A Plan Diff the file no longer has is said so, and the Timetable is read again in its place.
   */
  const onApplyPlanDiff =
    timetable.kind === "served"
      ? (diff: ActionablePlanDiff): void => {
          applied.current = { key: planDiffKey(diff), index: planDiffs.indexOf(diff) };
          void sendEdit(async (query, basedOn) => {
            const answer = await applyPlanDiff(api, query, diff, basedOn);
            if (answer.kind !== "plan-diff-stale") return answer;
            setPlanDiffStale(true);
            if (left.current) onUnsent();
            return fetchTimetable(api, query);
          });
        }
      : undefined;

  const exams = useExams(timetable, catalog, { academicYear, semester });
  /** How often the line under the week went to the Exams, which have the focus each time. */
  const [examsAsked, setExamsAsked] = useState(0);
  useEffect(() => {
    if (examsAsked > 0) document.getElementById(weekPanelId)?.querySelector<HTMLElement>("[data-exam-timeline]")?.focus();
  }, [examsAsked, weekPanelId]);

  /**
   * The student's answer to the confirmation. "Apply all" is sent on the revision the preview was
   * read from, so what is applied is what was listed: a file that moved since is refused rather
   * than applied differently. "Only mark" touches no Plan, so it goes on the revision on screen.
   */
  const confirming =
    registering !== undefined && timetable.kind === "served" && timetable.variantName === registering.variant
      ? registering
      : undefined;
  // with no week to confirm over, it must not come back by itself with the next one
  if (registering !== undefined && timetable.kind !== "served") setRegistering(undefined);
  const answerRegistration = (applyDiffs: boolean): void => {
    const preview = registering?.preview;
    setRegistering(undefined);
    // "apply all" carries the digest of the list it showed (#355); without a served preview there
    // was no list, and the button is not offered
    const accepted = applyDiffs && preview?.kind === "served" ? preview : undefined;
    void sendEdit(
      (query, basedOn) =>
        markRegistered(
          api,
          query,
          query.variant ?? "",
          accepted === undefined ? { applyDiffs: false } : { applyDiffs: true, digest: accepted.digest },
          accepted === undefined ? basedOn : accepted.version,
        ).then((answer) => markAnswered(answer, query)),
      followAnswer,
    );
  };

  /**
   * A mark refused with nothing written (#355): "apply all" of a list that is no longer the one the
   * server would apply is said in the stale sentence a single apply uses, and a Variant the file
   * does not hold as a stale view. Either way the Timetable is read again in its place.
   */
  const markAnswered = (answer: MarkAnswer, query: TimetableQuery): TimetableResult | Promise<TimetableResult> => {
    if (left.current && (answer.kind === "plan-diff-stale" || answer.kind === "variant-not-found")) onUnsent();
    if (answer.kind === "plan-diff-stale") {
      setPlanDiffStale(true);
      return fetchTimetable(api, query);
    }
    if (answer.kind === "variant-not-found") {
      setStaleSave("picksStale");
      return fetchTimetable(api, query);
    }
    return answer;
  };

  /** The Blocked Time edits (#282): the Semester's, whichever Variant is shown. */
  const blockedEdits =
    timetable.kind === "served"
      ? {
          add: (range: Parameters<typeof addBlockedTime>[2]) =>
            formEdit((query, basedOn) => addBlockedTime(api, query, range, basedOn)),
          replace: (index: number, was: BlockedTime, range: Parameters<typeof addBlockedTime>[2]) =>
            formEdit(
              (query, basedOn) => replaceBlockedTime(api, query, index, range, basedOn),
              sameBlockedTime(was, index),
            ),
          remove: (index: number) =>
            void sendEdit(
              (query, basedOn) => removeBlockedTime(api, query, index, basedOn),
              undefined,
              sameBlockedTime(timetable.blockedTimes[index], index),
            ),
          copyTo: (target: Semester) =>
            void sendEdit((query, basedOn) =>
              copyBlockedTimes(api, query, { academicYear, semester: target }, basedOn),
            ),
        }
      : undefined;

  const onPick = (group: WeekGroup): void => {
    retireNotices();
    // the Variant on screen when the click was made, or — before the first answer — the one
    // being asked for, which is the one that answer will be about
    const query =
      timetable.kind === "served"
        ? { academicYear, semester, variant: timetable.variantName, position: timetable.variantPosition }
        : {
            academicYear,
            semester,
            variant: variantWanted.current?.name,
            position: variantWanted.current?.position,
          };

    if (timetable.kind !== "served") {
      setHeld((waiting) => [...waiting, { group, query, tabsBefore: tabsChosen.current }]);
      return;
    }
    // Only a served answer knows this, and `picked` is a `boolean` once it does. A click on
    // ink removes the Pick; a click on pencil records one — decided on the week it was made on,
    // and kept if it has to wait for a re-read (#334).
    sendPick(group, group.picked === true, query, timetable);
  };

  /** One Pick or its removal, on the week on screen, or held for the re-read it waits on (#334, #440). */
  const sendPick = (group: WeekGroup, remove: boolean, query: TimetableQuery, on: Served): void => {
    const tabsBefore = tabsChosen.current;
    const behindStep = stepInFlight || steppedOn?.on === timetable;
    if (holding()) {
      void hold(
        on,
        (next) =>
          // already so, by the click before it or another writer: nothing to send, as for `held` below
          isPicked(next.picks, group, offerings) !== remove
            ? Promise.resolve(next)
            : save(group, remove, next.version, { ...query, position: next.variantPosition }, next, tabsBefore),
        // over a Group another writer picked there since it is dropped, for the student to look first:
        // a Pick would replace it, and a removal, sent by Lesson Type, would remove it
        (next) => {
          const now = pickedInSlot(next, group);
          if (now === undefined || isPicked(next.picks, group, offerings)) return true;
          const { courseNumber, lessonType } = group;
          return (
            !remove &&
            // the Group an undo or redo the student pressed put back (#455)
            ((behindStep && stepAnswered.current === "moved") ||
              now === pickedInSlot(on, group) ||
              now === lastPicked.current.get(JSON.stringify({ courseNumber, lessonType })))
          );
        },
      );
      return;
    }
    void sendNow(save(group, remove, on.version, query, on, tabsBefore));
  };

  /**
   * The offer's button (#409): the refused Pick again, as the click it was. It is a click, so it
   * retires the offer with every other notice, and it goes through `sendPick` — the guarded save, one
   * undo entry, and refusable like any other.
   *
   * Offered only on the Variant the click was made on, and only while it would still do what was
   * clicked: a removal is sent by Lesson Type, so once a re-read shows another Group picked there,
   * sending it would remove a Pick the student never clicked.
   */
  const offered =
    reapplyOffer !== undefined &&
    timetable.kind === "served" &&
    sameVariant(timetable, reapplyOffer.madeOn) &&
    isPicked(timetable.picks, reapplyOffer.group, offerings) === reapplyOffer.remove
      ? { offer: reapplyOffer, on: timetable }
      : undefined;
  const onReapply =
    offered === undefined
      ? undefined
      : (): void => {
          retireNotices();
          const { offer, on } = offered;
          sendPick(
            offer.group,
            offer.remove,
            { academicYear, semester, variant: on.variantName, position: on.variantPosition },
            on,
          );
        };

  /**
   * The held clicks, sent once there is an answer to send them on.
   *
   * One per run rather than a loop: each send answers with the revision the next one has to
   * be based on, and each is its own call and so its own undo entry (ADR-0013). The answer
   * moves both `held` and `timetable`, which is what runs this effect again for the next.
   */
  useEffect(() => {
    const next = held[0];
    if (next === undefined || sending.current || stepInFlight) return;
    // The re-read that refusal asked for came back unreadable and the week was kept (#218): no
    // revision is coming for these clicks, so they are reported as not sent, never sent later on
    // whatever the next read happens to bring.
    if (refusedOn.current === timetable && readsKept > keptWhenRefused.current) {
      refusedOn.current = undefined;
      setHeld([]);
      setHeldLost(true);
      return;
    }
    // this revision has already been refused once; the re-read it triggered is what to wait for
    if (refusedOn.current === timetable) return;
    // the revision on screen is spent, by a step (#455) or by the click before this one when a tab was
    // chosen while it was out, so that its week was not drawn (#451): the re-read is what to wait for
    if (awaitingFrom === timetable) {
      if (readsKept <= keptWhenAwaitBegan.current) return;
      setHeld([]);
      setHeldLost(true);
      return;
    }

    // The screen is being asked about another week now, so the answer this click is waiting
    // for is never coming. It is dropped rather than sent on this week's revision, which one
    // State File would accept for a Pick in a Semester the student has left.
    if (next.query.academicYear !== academicYear || next.query.semester !== semester) {
      setHeld([]);
      setHeldLost(true);
      return;
    }

    // the first read is still in flight, which is what the click is waiting for
    if (timetable.kind === "loading") return;

    // The file cannot be read, so there is no revision to save on and no week to reconcile
    // against — and a click held for a file that may never arrive is worse than one lost.
    // It is dropped, and said so: a click that vanishes without a word is the failure this
    // ticket is about, and silence would only move it.
    if (timetable.kind !== "served") {
      setHeld([]);
      setHeldLost(true);
      return;
    }

    // The Variant it was made for was deleted or renamed before the first read: a Pick naming it would
    // bring it back (#454). With no Variant at all the first Pick makes one, which is what it is for.
    const { variant } = next.query;
    if (
      variant !== undefined &&
      timetable.variants.length > 0 &&
      !timetable.variants.some((held) => held.name === variant)
    ) {
      setHeld((waiting) => waiting.slice(1));
      setHeldLost(true);
      return;
    }

    // This click was made on a tile that showed neither ink nor pencil, because the page had
    // not read the file — so it asked for the Group to *be* a Pick, which is what a
    // `mixed` toggle offers and what clicking one means. If the file already holds exactly
    // this Pick then that is already so: there is nothing to send, and sending it anyway
    // would write a Pick over itself and spend an undo entry doing it.
    //
    // This is where reconciling stops: nothing here re-applies an edit the server
    // answered, and #104 only reports what clicking again would do. A held click was never sent, and it goes out on the revision the
    // first answer carries, so the guard has nothing to refuse it for.
    // Asked of the Variant the click is for alone: a tab chosen since shows another's Picks (#451).
    if (next.tabsBefore === tabsChosen.current && isPicked(timetable.picks, next.group, offerings)) {
      setHeld((waiting) => waiting.slice(1));
      return;
    }

    sending.current = true;
    const sentOn = timetable;
    void save(next.group, false, timetable.version, next.query, sentOn, next.tabsBefore).then((answer) => {
      sending.current = false;
      // This click is spent either way. A refused one is not re-sent — that is #104 — but the
      // rest of the queue must not be fired at the revision that refused it — nor at one an
      // unreadable answer may already have spent, which the re-read it triggered will settle.
      if (
        (answer.kind === "refused" &&
          (answer.reason === "state-file-changed" ||
            answer.reason === "save-revision-unreadable")) ||
        answer.kind === "unreadable-answer" ||
        answer.kind === "no-view"
      ) {
        keptWhenRefused.current = readsKeptNow.current;
        refusedOn.current = onScreen.current;
      }
      setHeld((waiting) => waiting.slice(1));
    });
  }, [held, timetable, save, academicYear, semester, readsKept, onScreen, awaitingFrom, stepInFlight, offerings]);

  // one spelling of the year on the whole screen: the row and the side pane disagreeing
  // about 2026-27 and 2027 reads as if a different year were the one missing
  const yearLabel = t(language, "academicYear", academicYearSpan(academicYear));

  const served = timetable.kind === "served" ? timetable : undefined;
  const unread = timetable.kind === "served" || timetable.kind === "loading" ? undefined : timetable;
  const offeringsOf = (courseNumber: string) => offerings.filter((offering) => offering.courseNumber === courseNumber);
  const named = namedClashes(clashes);
  const changes = served?.pickChanges ?? [];
  const moved = movedPicks(changes).length;
  const groups = weekGroups({ offering: chosen, picks, changes, nameOf, semester, blockedTimes: served?.blockedTimes ?? [] });
  const credits = served === undefined || served.tray.length === 0 ? undefined : semesterCredits(served.tray, offerings);
  const catalogAccount = (
    <CatalogAccount language={language} tokenHeld={tokenHeld} catalog={catalog} academicYear={yearLabel} />
  );

  const strip = (
    <TimetableNotices
      language={language}
      tokenHeld={tokenHeld}
      timetable={timetable}
      heldWaiting={held.length > 0}
      heldEditCount={heldEditCount}
      heldLost={heldLost}
      staleSave={staleSave}
      onReapply={onReapply}
      planDiffStale={planDiffStale}
      madeIn={
        madeIn &&
        t(language, madeIn.only ? "generatorMadeElsewhere" : "generatorMadeToo", {
          semester: t(language, SEMESTER_STRING[madeIn.semester]),
        })
      }
      unknownSave={unknownSave}
      readsKept={readsKept}
      undoWaitsForRead={
        readsKept === 0
          ? undefined
          : // a refusal moved nothing: someone else moved the file (#440)
            spentElsewhere === timetable
            ? "undoWaitsForReadElsewhere"
            : awaitingFrom === timetable
              ? "undoWaitsForRead"
              : undefined
      }
      notices={notices}
    />
  );

  return (
    <>
      <VariantTabs
        language={language}
        variants={served?.variants ?? []}
        shown={served && { name: served.variantName, position: served.variantPosition }}
        onShow={showVariant}
        panelId={weekPanelId}
        edits={variantEdits}
      />
      <div className="ms-auto flex flex-wrap items-center gap-3">
        <div role="group" aria-label={t(language, "viewChoice")} className="segments">
          {(["week", "exams"] as const).map((which) => (
            <button
              key={which}
              type="button"
              data-view={which}
              aria-pressed={view === which}
              onClick={() => onView(which)}
              className={`variant-tab ${view === which ? "is-selected" : ""}`}
            >
              {t(language, VIEW_STRING[which])}
            </button>
          ))}
        </div>
        <GeneratorPane
          language={language}
          academicYear={academicYear}
          semester={semester}
          timetable={timetable}
          offerings={offerings}
          nameOf={nameOf}
          order={order}
          onOrder={onOrder}
          together={together}
          onTogether={onTogether}
          onMake={onMakeGenerated}
          notices={strip}
          onGoneUnseen={onUnsent}
        />
      </div>
      {confirming !== undefined && (
        <RegistrationConfirm
          language={language}
          variant={confirming.variant}
          preview={confirming.preview}
          nameOf={nameOf}
          onApplyAll={() => answerRegistration(true)}
          onOnlyMark={() => answerRegistration(false)}
          onCancel={() => setRegistering(undefined)}
        />
      )}
      {strip}

      <div className={`timetable-main ${view === "exams" ? "is-exams" : ""}`}>
        <aside ref={side} className="timetable-side">
          {catalogAccount}
          {selected === undefined ? (
            <>
              <section aria-labelledby={`${weekPanelId}-courses`} data-courses="">
                <div className="side-heading">
                  <h2 id={`${weekPanelId}-courses`} tabIndex={-1} className="flex-1">
                    {t(language, "trayHeading")}
                  </h2>
                  {credits !== undefined && (
                    <span className="text-sm font-normal text-ink-soft" data-credits="">
                      {creditsSaid(language, credits)}
                    </span>
                  )}
                </div>
                {/* said rather than drawn as a Tray with nothing in it (#119, #184) */}
                {unread !== undefined && (
                  <p data-picks-unread className="text-ink-soft">
                    {t(language, "catalogPicksUnread")}
                  </p>
                )}
                {served !== undefined && served.tray.length === 0 && (
                  <p className="text-ink-soft">{t(language, "trayEmpty")}</p>
                )}
                {moved > 0 && (
                  <div className="note mb-2.5" data-moved-picks={moved}>
                    <p>{moved === 1 ? t(language, "picksMovedCountOne") : t(language, "picksMovedCount", { count: moved })}</p>
                    <button
                      type="button"
                      data-new-times=""
                      onClick={() => {
                        // the button leaves with the answer, and focus would fall to the top of the page
                        document.getElementById(`${weekPanelId}-courses`)?.focus();
                        onNewTimes?.();
                      }}
                      className="button"
                    >
                      {t(language, moved === 1 ? "pickUseNewTimes" : "picksUseNewTimes")}
                    </button>
                  </div>
                )}
                {served !== undefined && served.tray.length > 0 && (
                  <CourseList
                    language={language}
                    tray={served.tray}
                    offeringsOf={offeringsOf}
                    catalogKnown={catalogKnown(catalog)}
                    clashing={clashingCourses(named)}
                    changes={changes}
                    nameOf={nameOf}
                    onOpen={openCourse}
                  />
                )}
                <button
                  type="button"
                  data-add-course=""
                  onClick={() => setAdding(true)}
                  className={`button mt-2.5 w-full text-center ${served?.tray.length === 0 ? "is-main" : ""}`}
                >
                  {t(language, "trayAddOpen")}
                </button>
              </section>
              <BlockedTimesEditor
                language={language}
                semester={semester}
                blockedTimes={served?.blockedTimes}
                warnings={served?.blockedTimeWarnings ?? []}
                edits={blockedEdits}
                waiting={heldEditCount > 0}
              />
              {planDiffs.length > 0 && (
                <PlanDiffsPanel language={language} planDiffs={planDiffs} nameOf={nameOf} onApply={onApplyPlanDiff} />
              )}
            </>
          ) : (
            <CoursePanel
              language={language}
              semester={semester}
              courseNumber={selected}
              name={nameOf(selected)}
              offerings={chosenOfferings}
              catalogRead={catalogKnown(catalog)}
              entry={served?.tray.find((entry) => entry.courseNumber === selected)}
              trayRead={served !== undefined}
              groups={groups.filter((group) => group.courseNumber === selected)}
              onPick={onPick}
              highlighted={highlighted}
              onHighlight={setHighlighted}
              nameOf={nameOf}
              onNewTimes={onNewTimes && (({ courseNumber, lessonType }) => onNewTimes({ courseNumber, lessonType }))}
              onBack={() => closeCourse(`[data-course="${CSS.escape(selected)}"] button`)}
              onAdd={onAddToTray && (() => onAddToTray(selected))}
              onRemove={onRemoveFromTray && (() => onRemoveFromTray(selected))}
            />
          )}
        </aside>

        <section className="week-panel">
          {/* the panel the Variant tabs control, labelled by the tab shown — a tab pattern without
              one is incomplete (#324); only while there are tabs to control it */}
          <div
            className="flex-1"
            id={weekPanelId}
            {...(shownTab === -1
              ? {}
              : { role: "tabpanel", "aria-labelledby": variantTabId(weekPanelId, shownTab) })}
          >
            {unread !== undefined && <WeekUnread language={language} tokenHeld={tokenHeld} timetable={unread} />}
            {/* an unread week still draws the Groups of an open Course, which the Catalog knows */}
            {view === "exams" && unread === undefined && (
              <ExamTimeline
                language={language}
                state={exams}
                open={selected}
                nameOf={nameOf}
                onOpen={openCourse}
                calendar={{ chosen: asCalendar, onChoose: (chosen) => onView("exams", chosen), today }}
              />
            )}
            {view === "week" && (unread === undefined || chosen !== undefined) && (
              <WeekGrid
                language={language}
                semester={semester}
                groups={groups}
                open={selected}
                blockedTimes={served?.blockedTimes ?? []}
                clashing={clashingGroups(clashes)}
                highlighted={highlighted}
                onHighlight={setHighlighted}
                onPick={onPick}
                onOpen={openCourse}
              />
            )}
          </div>
          <WeekLine
            language={language}
            tray={served?.tray}
            catalogKnown={catalogKnown(catalog)}
            open={selected}
            clashes={named}
            changes={changes}
            semester={semester}
            exams={served && exams}
            variantWarnings={variantWarnings}
            nameOf={nameOf}
            onOpen={openCourse}
            onExams={() => {
              onView("exams");
              setExamsAsked((count) => count + 1);
            }}
          />
        </section>
      </div>

      {adding && (
        <Dialog
          language={language}
          title={t(language, "trayAddTitle", { semester: semesterSaid(language, academicYear, semester) })}
          onClose={() => setAdding(false)}
          data-add-dialog=""
        >
          {catalog.kind !== "served" ? (
            catalogAccount
          ) : (
            <CoursePicker
              language={language}
              offerings={offerings}
              // `undefined` while unread, which the list says once above itself (#119)
              picks={picks}
              added={
                new Set(
                  (served?.tray ?? [])
                    .filter((entry) => entry.origins.includes("added"))
                    .map((entry) => entry.courseNumber),
                )
              }
              onOpen={openCourse}
              onAdd={onAddToTray}
            />
          )}
        </Dialog>
      )}
    </>
  );
}

/** Why a form's edit did not land, said beside the form (#324). */
function notSavedSaid(
  language: Language,
  answer: Exclude<TimetableResult, { kind: "served" | "no-view" }>,
  tokenHeld: boolean,
): string | undefined {
  switch (answer.kind) {
    // a refusal with no reason claims no read (#436): `blockedNotSaved` alone says what is true
    case "refused":
      return answer.reason === undefined ? undefined : t(language, REFUSAL_STRING[answer.reason]);
    case "unreadable-answer":
      return t(language, "picksSaveAnswerUnreadable");
    case "unauthorized":
      return unauthorizedSaid(language, tokenHeld);
    case "unreachable":
      return t(language, "apiUnreachable");
  }
}
