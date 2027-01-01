import { useCallback, useRef, useState } from "react";
import { HistoryControls } from "./HistoryControls.tsx";
import {
  useHistory,
  type Direction,
  type HistoryRefusal,
  type HistoryStep,
  type StepSemester,
} from "./history.ts";
import { DIRECTION, t, type Language, type StringKey } from "./i18n/strings.ts";
import { whole } from "./i18n/whole.tsx";
import { onPlainClick, screenFor, useLocationPath, type LocationBrowser } from "./route.ts";
import { SettingsMenu } from "./SettingsMenu.tsx";
import { fileWarningsSaid } from "./workspace/fileWarnings.ts";
import type { WorkspaceStatus } from "./workspace/workspace.ts";
import { academicYearSpan } from "./timetable/calendar.ts";
import type {
  NumberSettings,
  SettingsChange,
  SettingsNotice,
  SettingsRefusal,
  SettingsUnread,
  SettingsWarning,
} from "./settings.ts";

/**
 * The app shell (#294): the parts every screen shares, and the screen that is open.
 *
 * `docs/design.md` lists the screens, and until this the root component handed the language and
 * the Workspace watcher straight to the Timetable, so the shared things — the language switch, the
 * scheme control, undo and redo, the token notice — lived inside one screen. They live here now,
 * in one header over whichever screen is open, the two preferences under one menu (#483): undo is still one stack per
 * State File (ADR-0013), asked of the server, and a press is still based on the revision the open
 * screen is showing.
 *
 * **Screens are a list of what is built**, handed in rather than imported here, so a screen that
 * is not built yet is absent rather than shown empty — nothing here knows any screen by name — and
 * the shell can be tested with screens of a test's own. `./screens.tsx` is the registry the app
 * opens with; `./timetable/TimetableScreen.tsx` hands the shell the Timetable alone.
 *
 * **The open screen is the URL's path** (`./route.ts`, which says why not the fragment: that is the
 * Launch Token's). The landing screen is the one at `/`, which is the Timetable.
 */

/** What a screen reports as the revision it is showing, so the shell can step from it. */
export type ScreenRevision = {
  /** The State File revision the screen's answer carried: what an undo is based on. */
  version: string;
  /**
   * The answer itself, held by identity, so the shell can wait for a *newer* answer after a step
   * rather than for a different revision string — a file reverted to the revision it had is still
   * news, and waiting for a different string would wait for ever.
   */
  answer: object;
  /**
   * The Semester the screen shows, when it shows one: a step that changed only other Semesters
   * names them, since one stack serves every Semester and nothing on screen would move (#427).
   */
  semester?: StepSemester;
};

/**
 * The step the shell holds undo and redo off for, by the answer it was sent on — or, once it is
 * answered, the one on screen by then (#455) — and — once that
 * step's answer has asked the screen to re-read — why: it moved the file or may have (`moved`), or
 * it was refused because someone else did (`stale`). Handed to the screen (#440), so the screen says
 * why undo is off from the same moment the shell holds it, never from a moment of its own.
 */
export type StepWait = { on: object; why?: "moved" | "stale" };

/** What the shell hands every screen. */
export type ScreenProps = {
  language: Language;
  tokenHeld: boolean;
  today: Date;
  /** The Workspace change count, which moves when the folder does: the screen re-reads on it. */
  workspaceChanges: number;
  /**
   * How many times an undo or redo has asked the open screen to re-read: a step's answer carries
   * the new revision but not what the screen draws, so the screen goes and looks.
   */
  stepRereads: number;
  /** How many presses of undo or redo there have been: a screen retires its own notices on one. */
  steps: number;
  /** The last step's wait (`StepWait`), over once the answer on screen is no longer its `on`. */
  steppedOn: StepWait | undefined;
  /**
   * The screen wrote the State File, or may have: the shell re-asks whether there is anything to
   * undo, and tells whatever else holds a revision — the language switch — to go and look. The
   * Warnings the edit's answer carried, when it carried any, are said once (#172).
   */
  onEdited: (warnings?: readonly { kind: string }[]) => void;
  /** The student did something on the screen, which retires the shell's account of the last step. */
  onActed: () => void;
  /**
   * A click was not saved and nothing on screen will say so: it was dropped unsent when the screen was
   * left (#440), or what it named was gone and the place that says that was closed (#455).
   */
  onUnsent: () => void;
  /** The revision the screen is showing, or `undefined` while there is none a step may be based on. */
  onRevision: (revision: ScreenRevision | undefined) => void;
  /**
   * The shell's own notices — the last step, the last preference — for the screen to say in its
   * live region beside its own, so a student finds every account of what just happened in one
   * place whichever screen they are on.
   */
  notices: React.ReactNode;
  /**
   * The State File's Warnings from the latest read of the preferences, which reads the whole file,
   * or `undefined` when that read was refused: Warnings from an earlier file are not this one's. The
   * Workspace screen draws them as one persistent line (#172, `./workspace/fileWarnings.ts`), and
   * draws nothing for none, so no sentence is ever said about a file nobody read (#184).
   *
   * shortcut: an unreachable or unauthorized re-read leaves `settingsUnread` unset (`../settings.ts`),
   * so the last read's Warnings stay drawn, unlabelled, while the server is away; telling that apart
   * needs `useSettings` to report it, which is #218's labelling work.
   */
  fileWarnings: readonly SettingsWarning[] | undefined;
  /** The preferences the Workspace screen shows and changes (#542), as `AppShellProps` has them. */
  numberSettings: NumberSettings | undefined;
  /** The shell is saying that the last change to a preference was not saved, or may not have been. */
  settingNotSaved: boolean;
  onSetting: ((change: SettingsChange) => void) | undefined;
};

/** One screen that is built: where it lives, what the navigation calls it, and the screen. */
export type ScreenDefinition = {
  /** Its path, which is what a bookmark holds. `/` is the landing path. */
  path: string;
  /** Its name in the navigation, as a key into the translation files. */
  label: StringKey;
  /**
   * It opens from the menu and not from the navigation (#483): the Workspace screen, which is rarely
   * needed. It is also where a folder that is not a Workspace yet is set up, so the shell links there.
   */
  inMenu?: true;
  /**
   * Its link leads to its plain path from its own pages too, which its query names (#568). Without it the
   * link does nothing while the screen is open, so a Semester kept in the query is not lost to a press.
   */
  plainLink?: true;
  /** A line beside the navigation that only this screen has, such as the Semester it shows. */
  subtitle?: (language: Language, today: Date) => string;
  render: (props: ScreenProps) => React.JSX.Element;
};

export type AppShellProps = {
  screens: readonly ScreenDefinition[];
  language: Language;
  /**
   * How the language switch is honoured, or `undefined` for *not now* — the settings have not been
   * read, or a change is already in flight (`./settings.ts`). The switch is then disabled.
   */
  onLanguage: ((language: Language) => void) | undefined;
  /** The number preferences the State File holds, or `undefined` while that is not known (#542). */
  numberSettings?: NumberSettings | undefined;
  /** How one of them is changed, or `undefined` for *not now*, as `onLanguage` is. */
  onSetting?: ((change: SettingsChange) => void) | undefined;
  /** What the last change to a preference did, when it did nothing (#115). */
  settingsNotice?: SettingsNotice | undefined;
  /** The Warnings the settings were read with; `settings-unreadable` is the one shown. */
  settingsWarnings?: readonly SettingsWarning[];
  /** That the page has no word on the preferences, and which of three things that means (#207). */
  settingsUnread?: SettingsUnread | undefined;
  /** Called when a screen has written the State File, or may have (#206, #231). */
  onEdited?: (() => void) | undefined;
  /** Whether this page holds a launch token at all, which tells a retired one from none (#126). */
  tokenHeld?: boolean;
  /** Taken as an argument so the app can be opened on any date, and tested. */
  today?: Date;
  /** The Workspace change count, asked for once by `App` (`./changes.ts`). */
  workspaceChanges?: number;
  /** Whether the folder is a Workspace, asked for once by `App`; `undefined` until it is known. */
  workspaceStatus?: WorkspaceStatus | undefined;
  /** The window whose path is the open screen; a test may hand a stand-in. */
  browser?: LocationBrowser;
};

/**
 * Why an undo or a redo did nothing, in words the student can act on. Exhaustive against the
 * contract, so a reason added to `server/src/history.ts` is a compile error here rather than a
 * refusal the student never hears about.
 *
 * Six of the ten are the edit refusals an undo inherits by going through the same save path
 * (ADR-0013), and four of those six get their own sentence rather than the Pick's: `picksStale`
 * is an account of a click that was not saved, and a student who pressed Undo did not click a
 * Group. `workspace-not-ready` and `save-revision-unreadable` are the exceptions — "this folder is
 * not a workspace yet, so nothing can be saved in it" is the whole truth for either, and so is
 * "your change may have been saved" (#326).
 */
const HISTORY_REFUSAL_STRING = {
  "nothing-to-undo": "historyNothingToUndo",
  "nothing-to-redo": "historyNothingToRedo",
  "state-file-missing": "historyFileMissing",
  "history-invalidated": "historyInvalidated",
  "state-file-changed": "historyStale",
  "state-file-unreadable": "historyUnreadable",
  // raised for a failed write as well as a read, so not `historyUnreadable` (#262)
  "workspace-refused": "historyRefused",
  "workspace-not-ready": "workspaceNotReady",
  "backup-refused": "historyBackupRefused",
  // the step was written and its revision could not be read, so it may have moved (#326)
  "save-revision-unreadable": "saveUnconfirmed",
} as const satisfies Record<NonNullable<HistoryRefusal>, StringKey>;

/** A Semester's name, for a step that changed one other than the Semester shown. */
const SEMESTER_STRING = {
  fall: "semesterFall",
  spring: "semesterSpring",
  summer: "semesterSummer",
} as const satisfies Record<StepSemester["semester"], StringKey>;

/**
 * Why a change to a preference did nothing. `state-file-changed` gets its own sentence rather than
 * `picksStale`'s, because a student who used the language switch clicked no Group (#111).
 */
const SETTINGS_REFUSAL_STRING = {
  "workspace-not-ready": "workspaceNotReady",
  "state-file-unreadable": "settingsFileUnreadable",
  "state-file-changed": "settingsStale",
  "workspace-refused": "settingsFileRefused",
  "backup-refused": "settingsBackupRefused",
  "save-revision-unreadable": "saveUnconfirmed",
} as const satisfies Record<NonNullable<SettingsRefusal>, StringKey>;

/** What the shell says when a read brought no preferences, and which of the three it was. */
const SETTINGS_UNREAD_STRING = {
  never: "settingsUnread",
  again: "settingsUnreread",
  "answer-unreadable": "settingsReadAnswerUnreadable",
} as const satisfies Record<SettingsUnread, StringKey>;

/** One `settings-unreadable` Warning, derived from the contract rather than written out. */
type UnreadableSetting = Extract<SettingsWarning, { kind: "settings-unreadable" }>;

/**
 * The name of a preference, for the `settings-unreadable` Warning to say which one it lost. A `Map`
 * and not a record, because `field` is a `string` on the wire.
 */
const SETTING_NAME_STRING = new Map<string, StringKey>([
  ["language", "settingLanguage"],
  ["examSpacingDays", "settingExamSpacing"],
  ["creditLoadLimit", "settingCreditLoadLimit"],
]);

/**
 * The name of an edit, from the label the API answers with. A `Map` and not a record, because the
 * contract types `label` as a `string`: a newer server may send a label this build has no name
 * for, and `editUnknown` is what is true of every one of them.
 */
const EDIT_LABEL_STRING = new Map<string, StringKey>([
  ["pick-group", "editPickGroup"],
  ["remove-pick", "editRemovePick"],
  ["use-new-times", "editUseNewTimes"],
  ["create-variant", "editCreateVariant"],
  ["duplicate-variant", "editDuplicateVariant"],
  ["generate-variant", "editGenerateVariant"],
  ["fill-variant", "editFillVariant"],
  ["rename-variant", "editRenameVariant"],
  ["delete-variant", "editDeleteVariant"],
  ["set-primary-variant", "editSetPrimaryVariant"],
  ["add-to-tray", "editAddToTray"],
  ["remove-from-tray", "editRemoveFromTray"],
  ["apply-plan-diff-add", "editApplyPlanDiffAdd"],
  ["apply-plan-diff-drop", "editApplyPlanDiffDrop"],
  ["apply-plan-diff-move", "editApplyPlanDiffMove"],
  ["apply-plan-diff-move-here", "editApplyPlanDiffMoveHere"],
  ["mark-variant-registered", "editMarkVariantRegistered"],
  ["unmark-variant-registered", "editUnmarkVariantRegistered"],
  ["add-blocked-time", "editAddBlockedTime"],
  ["replace-blocked-time", "editReplaceBlockedTime"],
  ["remove-blocked-time", "editRemoveBlockedTime"],
  ["copy-blocked-times", "editCopyBlockedTimes"],
  ["set-cohort", "editSetCohort"],
  ["set-programs", "editSetPrograms"],
  ["pin-course", "editPinCourse"],
  ["unpin-course", "editUnpinCourse"],
  ["tick-manual", "editTickManual"],
  ["untick-manual", "editUntickManual"],
  ["name-tick-courses", "editNameTickCourses"],
  ["add-attempt", "editAddAttempt"],
  ["update-attempt", "editUpdateAttempt"],
  ["move-attempt", "editMoveAttempt"],
  ["remove-attempt", "editRemoveAttempt"],
  ["plan-from-suggested-layout", "editPlanFromLayout"],
  ["restore-backup", "editRestoreBackup"],
]);

export function AppShell({
  screens,
  language,
  onLanguage,
  numberSettings,
  onSetting,
  settingsNotice,
  settingsWarnings = [],
  settingsUnread,
  onEdited,
  tokenHeld = false,
  today = new Date(),
  workspaceChanges = 0,
  workspaceStatus,
  browser,
}: AppShellProps): React.JSX.Element {
  const [path, go] = useLocationPath(browser);
  const open = screenFor(screens, path);

  /**
   * Whether undo and redo are available, and the steps themselves. Keyed on the change count, so
   * another tab's edit moves these buttons too: the stacks belong to the State File and live in the
   * server process, not in this page (ADR-0013).
   */
  const history = useHistory({ changes: workspaceChanges });
  const askHistory = history.ask;

  /**
   * The revision a screen reported it is showing, and which screen reported it: what a press is
   * based on while that screen is the one open. Kept with its screen, so a press is never based on
   * the screen that was open before — whose revision nothing on screen is showing any more.
   */
  const [reported, setReported] = useState<
    { from: ScreenDefinition; revision: ScreenRevision | undefined } | undefined
  >(undefined);
  const revision = reported !== undefined && reported.from === open ? reported.revision : undefined;
  /** The answer the open screen shows as of now, for a step answered after another was drawn (#455). */
  const answerShown = useRef<object | undefined>(undefined);
  answerShown.current = revision?.answer;
  const reportRevision = useCallback(
    (from: ScreenDefinition | undefined, next: ScreenRevision | undefined): void => {
      if (from !== undefined) setReported({ from, revision: next });
    },
    [],
  );
  const onRevision = useCallback(
    (next: ScreenRevision | undefined): void => reportRevision(open, next),
    [reportRevision, open],
  );
  /**
   * The last step's wait, which holds while its `on` is the answer on screen: a press waits
   * for the screen to catch up, because the revision on screen is spent from the moment a step
   * succeeds until the re-read lands. Held by identity, for the reason `ScreenRevision.answer` is.
   */
  const [steppedOn, setSteppedOn] = useState<StepWait | undefined>(undefined);
  /**
   * The undo or redo this page last took, which way it went (the answer does not say), and the
   * Semester shown when it was pressed.
   */
  const [lastStep, setLastStep] = useState<LastStep | undefined>(undefined);
  const [stepRereads, setStepRereads] = useState(0);
  const [steps, setSteps] = useState(0);
  /** That the screen's last edit was answered with the State File's Warnings: said once (#172). */
  const [editWarned, setEditWarned] = useState(false);
  /** That a click was not saved, by `onUnsent`: said until the next act (#440, #455). */
  const [leftUnsent, setLeftUnsent] = useState(false);
  const unsent = useCallback((): void => setLeftUnsent(true), []);

  const edited = useCallback(
    (warnings?: readonly { kind: string }[]): void => {
      setEditWarned(fileWarningsSaid(warnings ?? []).length > 0);
      askHistory();
      onEdited?.();
    },
    [askHistory, onEdited],
  );

  const acted = useCallback((): void => {
    setLastStep(undefined);
    setLeftUnsent(false);
    setEditWarned(false);
  }, []);

  /**
   * One press of undo or redo, on the revision the open screen is showing — an undo *is* a save
   * and goes through the same external-edit guard (ADR-0013).
   *
   * What the screen shows afterwards is a direct re-read, not the change count: the answer carries
   * the new revision but not what the screen draws, and the poll is seconds away.
   */
  const takeStep = (direction: Direction, from: ScreenRevision): void => {
    setSteps((count) => count + 1);
    setLastStep(undefined);
    setLeftUnsent(false);
    setEditWarned(false);
    // claimed before the request goes out, so a press landing before its answer is not a second one
    setSteppedOn({ on: from.answer });

    void history.step(direction, from.version).then((answer) => {
      setLastStep({ direction, answer, shown: from.semester });
      // A move changed the file, and the two stale reasons both mean the screen is showing
      // something the file has moved past.
      const stale =
        answer.kind === "refused" &&
        (answer.reason === "state-file-changed" || answer.reason === "history-invalidated");
      // An answer this page could not read is **not** the claim that nothing was written (#206):
      // the page goes and looks rather than relying on what it is holding. Nor is a step whose
      // save was made and whose revision could not be read (#326).
      const unknown =
        answer.kind === "unreadable-answer" ||
        (answer.kind === "refused" && answer.reason === "save-revision-unreadable");
      if (answer.kind === "moved" || stale || unknown) {
        // on what is shown by now: a read asked before the step may have been drawn since the press
        setSteppedOn({ on: answerShown.current ?? from.answer, why: stale ? "stale" : "moved" });
        setStepRereads((count) => count + 1);
        // a move is a save, so it moved the revision the language switch is holding too
        if (answer.kind === "moved" || unknown) onEdited?.();
        if (unknown) askHistory();
        return;
      }
      // nothing was written, so the revision on screen is still the file's and nothing is coming
      setSteppedOn(undefined);
    });
  };

  /**
   * How a press is made, or `undefined` for *not now*: the open screen has to be showing a revision
   * to step from (`undefined` there is the claim that there is no State File, #111), and no step may
   * be in flight or waiting for its re-read.
   */
  const stepFrom =
    revision !== undefined && !history.stepping && steppedOn?.on !== revision.answer
      ? (direction: Direction): void => takeStep(direction, revision)
      : undefined;

  const stepSaid = historyNotice(language, lastStep, tokenHeld);
  const settingsSentence = settingsSaid(language, settingsNotice, tokenHeld);
  // the 200 and the 409 of a step both carry the file's Warnings (#172)
  const stepWarnings = lastStep?.answer.kind === "moved" || lastStep?.answer.kind === "refused" ? lastStep.answer.warnings : [];
  // only while the line it points at can be drawn: a refused read of the file draws none
  const warned = settingsUnread === undefined && (editWarned || fileWarningsSaid(stepWarnings).length > 0);
  const notices = (
    <>
      {/* what the last press of undo or redo did, or why it did nothing */}
      {stepSaid === undefined ? null : <span>{whole(stepSaid)}</span>}
      {leftUnsent && <span>{t(language, "picksHeldLost")}</span>}
      {/* the last click's answer carried the file's Warnings, which the Workspace screen lists */}
      {warned && <span data-click-warned>{t(language, "clickWarned")}</span>}
      {/* why the last change to a preference did nothing, and a preference that could not be read */}
      {settingsSentence === undefined ? null : <span>{settingsSentence}</span>}
      {settingsUnread === undefined ? null : (
        <span>{t(language, SETTINGS_UNREAD_STRING[settingsUnread])}</span>
      )}
      {unreadableSettings(settingsWarnings).map((warning) => (
        <span key={warning.field ?? "all"}>{settingSaid(language, warning)}</span>
      ))}
    </>
  );

  const inNavigation = screens.filter((screen) => screen.inMenu !== true);
  const inMenu = screens.filter((screen) => screen.inMenu === true);
  const link = (screen: ScreenDefinition, className: string, label: StringKey = screen.label): React.JSX.Element => (
    <ScreenLink key={screen.path} screen={screen} open={screen === open} go={go} className={className}>
      {t(language, label)}
    </ScreenLink>
  );
  // where an unready folder is set up, unless that is the screen already open, which says so itself
  const setUp = workspaceStatus?.ready === false && open?.inMenu !== true ? inMenu[0] : undefined;
  // with part of the Workspace Layout there the folder may hold work to show, so only one with none is replaced
  const nothingYet = (["catalogs", "requirements", "backups"] as const).every((part) =>
    workspaceStatus?.missing.includes(part),
  );

  return (
    <div dir={DIRECTION[language]} className="flex min-h-dvh flex-col">
      {/* what does not fit beside the screens goes under them, since how wide their names are is the font's to say (#507) */}
      <header
        data-language-of={language}
        className="flex min-h-13 flex-wrap items-stretch gap-1 border-b border-rule bg-paper px-1 sm:px-4"
      >
        {/*
          The screens, as a navigation landmark with the open one marked `aria-current="page"`, so
          a screen reader announces where the student is. Left out when there is one screen: a
          navigation with nowhere else to go is a dead end of its own.
        */}
        {inNavigation.length > 1 && (
          <nav aria-label={t(language, "navScreens")} className="flex grow flex-wrap gap-x-0.5 sm:grow-0 sm:gap-x-0">
            {inNavigation.map((screen) =>
              link(
                screen,
                // on a phone the names share what the row has left, so that a wide font takes the space between them first (#566)
                `flex min-h-11 grow items-center justify-center border-y-2 border-t-transparent text-sm whitespace-nowrap sm:grow-0 sm:px-3.5 sm:text-base ${
                  screen === open ? "border-b-ink font-semibold text-ink" : "border-b-transparent text-ink-soft"
                }`,
              ),
            )}
          </nav>
        )}
        {open !== undefined && screens.length <= 1 && (
          <h1 className="self-center text-lg font-semibold">{t(language, open.label)}</h1>
        )}
        {open?.subtitle === undefined ? null : (
          <span className="self-center text-sm text-ink-soft">{open.subtitle(language, today)}</span>
        )}
        {/*
          Undo and redo, beside the menu and never in it: they act on the document. Availability is
          `GET /api/history`'s answer, conjoined with what only the open screen knows: that there is a
          revision to step from.
        */}
        <span className="ms-auto flex items-center gap-1">
          <HistoryControls
            language={language}
            canUndo={stepFrom !== undefined && history.available?.canUndo === true}
            canRedo={stepFrom !== undefined && history.available?.canRedo === true}
            onUndo={() => stepFrom?.("undo")}
            onRedo={() => stepFrom?.("redo")}
          />
          <SettingsMenu language={language} onLanguage={onLanguage}>
            {inMenu.map((screen) =>
              link(screen, `block rounded-md px-2.5 py-2 hover:bg-hint ${screen === open ? "font-semibold" : ""}`),
            )}
          </SettingsMenu>
        </span>
      </header>

      {setUp !== undefined && nothingYet ? (
        <main data-set-up className="flex flex-col items-start gap-2.5 px-6 py-7">
          <p role="status" className="text-sm text-ink-soft empty:hidden">
            {notices}
          </p>
          <h1 className="text-xl font-semibold">{t(language, "setUpHeading")}</h1>
          <p className="max-w-prose">{t(language, "setUpNote")}</p>
          {link(setUp, "rounded-lg border border-ink bg-ink px-3 py-1.5 font-semibold text-paper", "setUp")}
        </main>
      ) : (
        <>
          {setUp === undefined ? null : (
            <p data-not-ready className="flex flex-wrap gap-x-3 border-b border-rule bg-hint px-4 py-2 text-sm">
              {t(language, "workspaceNotReady")} {link(setUp, "underline", "openWorkspaceScreen")}
            </p>
          )}
          {open?.render({
            language,
            tokenHeld,
            today,
            workspaceChanges,
            stepRereads,
            steps,
            steppedOn,
            onEdited: edited,
            onActed: acted,
            onUnsent: unsent,
            onRevision,
            notices,
            fileWarnings: settingsUnread === undefined ? settingsWarnings : undefined,
            numberSettings,
            settingNotSaved: settingsNotice !== undefined,
            onSetting,
          })}
        </>
      )}
    </div>
  );
}

/** A link to a screen. It moves without loading the page again, and says when that screen is open. */
function ScreenLink({
  screen,
  open,
  go,
  className,
  children,
}: {
  screen: ScreenDefinition;
  open: boolean;
  go: (path: string, plain?: boolean) => void;
  className: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <a
      href={screen.path}
      data-screen={screen.path}
      aria-current={open ? "page" : undefined}
      onClick={onPlainClick(() => go(screen.path, screen.plainLink))}
      className={className}
    >
      {children}
    </a>
  );
}

/**
 * Which of the two things a 401 means, said once for the whole app. The server answers a wrong
 * token and a missing one identically, so the difference comes from whether this page is holding
 * one at all (`hasLaunchToken` in `./api.ts`).
 */
export function unauthorizedSaid(language: Language, tokenHeld: boolean): string {
  return t(language, tokenHeld ? "tokenRetired" : "tokenMissing");
}

/** One press of undo or redo: which way, what came back, and the Semester shown when it was pressed. */
type LastStep = { direction: Direction; answer: HistoryStep; shown: StepSemester | undefined };

/**
 * What the shell says about the undo or redo it last took, and nothing when it has taken none.
 * The API's `label` is a key, looked up and never shown.
 */
function historyNotice(
  language: Language,
  last: LastStep | undefined,
  tokenHeld: boolean,
): string | undefined {
  if (last === undefined) return undefined;
  const { direction, answer, shown } = last;

  switch (answer.kind) {
    case "moved": {
      const edit = t(language, EDIT_LABEL_STRING.get(answer.label) ?? "editUnknown");
      const { semesters } = answer;
      // Where the step changed something only when the screen shows a Semester and the answer
      // said which it changed: otherwise there is no Semester shown to be elsewhere from (#427),
      // or nothing to say about where (#184).
      if (shown === undefined || semesters === undefined) {
        return t(language, direction === "undo" ? "undoneEdit" : "redoneEdit", { edit });
      }
      // it changed no Semester at all, so nothing on the week moved: a Pin, the Cohort (#433)
      if (semesters.length === 0) {
        return t(language, direction === "undo" ? "undoneEditElsewhere" : "redoneEditElsewhere", { edit });
      }
      // all of the change is on screen; one that is in another Semester too names them all (#584)
      if (semesters.every((one) => one.academicYear === shown.academicYear && one.semester === shown.semester)) {
        return t(language, direction === "undo" ? "undoneEdit" : "redoneEdit", { edit });
      }
      // each name through the tables, so it carries its own preposition in either language (#433)
      const named = semesters.map((one) =>
        t(language, "semesterIn", {
          semester: t(language, "semesterOfYear", {
            semester: t(language, SEMESTER_STRING[one.semester]),
            year: t(language, "academicYear", academicYearSpan(one.academicYear)),
          }),
        }),
      );
      return t(language, direction === "undo" ? "undoneEditIn" : "redoneEditIn", {
        edit,
        semesters: new Intl.ListFormat(language, { type: "conjunction" }).format(named),
      });
    }
    case "refused":
      return answer.reason === undefined
        ? t(language, "historyNotDone")
        : t(language, HISTORY_REFUSAL_STRING[answer.reason]);
    // reached from the 200 as well as the refusal, so the step may have been taken (#206)
    case "unreadable-answer":
      return t(language, "historyAnswerUnreadable");
    case "unauthorized":
      return unauthorizedSaid(language, tokenHeld);
    case "unreachable":
      return t(language, "apiUnreachable");
  }
}

/**
 * What the shell says about the last change to a preference, and nothing when there has been none
 * or it went through: a language that changed flips the whole document, and a number stands in its field.
 */
function settingsSaid(
  language: Language,
  notice: SettingsNotice | undefined,
  tokenHeld: boolean,
): string | undefined {
  if (notice === undefined) return undefined;

  switch (notice.kind) {
    case "refused":
      return notice.reason === undefined
        ? t(language, "settingsNotDone")
        : t(language, SETTINGS_REFUSAL_STRING[notice.reason]);
    // reached from the served arm too, so an unparseable 200 may have written (#207)
    case "unreadable-answer":
      return t(language, "settingsAnswerUnreadable");
    case "unauthorized":
      return unauthorizedSaid(language, tokenHeld);
    case "unreachable":
      return t(language, "apiUnreachable");
  }
}

/** The preferences that could not be read, out of every Warning the settings were read with. */
function unreadableSettings(warnings: readonly SettingsWarning[]): UnreadableSetting[] {
  return warnings.filter(
    (warning): warning is UnreadableSetting => warning.kind === "settings-unreadable",
  );
}

/** One preference that could not be read, named when `core` named a field this build knows. */
function settingSaid(language: Language, warning: UnreadableSetting): string {
  const name = warning.field === undefined ? undefined : SETTING_NAME_STRING.get(warning.field);
  return name === undefined
    ? t(language, "settingsUnreadable")
    : t(language, "settingsUnreadableNamed", { setting: t(language, name) });
}
