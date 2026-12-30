import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { unauthorizedSaid, type ScreenDefinition, type ScreenProps } from "../AppShell.tsx";
import { keepOverUnreachable, useEditing } from "../editing.ts";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { readCourses, useRead } from "../plan/useRead.ts";
import { WorkspaceLink } from "../WorkspaceLink.tsx";
import { cohortSaid, CohortFields, ProgramChooser, ProgramsPanel, trackSaid, type ChosenProgram, type RequirementsFiles } from "./ChangePanel.tsx";
import { namesFor, type Names } from "./names.ts";
import { ProgramView } from "./ProgramView.tsx";
import {
  chooseCohort,
  choosePrograms,
  fetchProgress,
  fetchRequirementsFiles,
  nameTickCourses,
  pinCourse,
  tickManual,
  unpinCourse,
  untickManual,
  whatIfChanges,
  type EvaluatedProgram,
  type ProgramChoice,
  type ProgramProgress,
  type ProgramsChoice,
  type ProgressRefusal,
  type ProgressResult,
} from "./progress.ts";
import { BUTTON, PRIMARY, WARNING_STRING, Warnings } from "./said.tsx";

/**
 * The Progress screen (`docs/design.md` "Screens"): how much of the degree is left, then what of it
 * (#483). Each chosen Program is its credits and its Requirements by where they stand
 * (`./ProgramView.tsx`). Pinning a Course and ticking a Manual Requirement are done where each is
 * listed; every edit is one request, one guarded save and one undo step, and the screen shows what
 * the server answers.
 *
 * What it is evaluated for — the Programs with their Tracks, and the Cohort (#331) — opens under
 * "Change" (`./ChangePanel.tsx`), each change the whole list or the Cohort sent to its route.
 *
 * "What if I switched?" (#289) is a mode of the same panel: it drafts a list the page keeps, whose
 * Progress the server evaluates and never saves, shown instead of the real one, marked, and compared
 * with it by Requirement id. Adopting it is the set-Programs edit; leaving it is dropping the draft.
 *
 * It reaches the domain only through the typed client (`./progress.ts`), and it invents no Pin
 * candidate: the Requirements a Course is offered are the ones the engine says it can count toward.
 */

type ProgressState = { kind: "loading" } | ProgressResult;

/** Why the API would not serve or edit Progress, in words the student can act on. */
const REFUSAL_STRING = {
  "workspace-not-ready": "workspaceNotReady",
  "state-file-unreadable": "progressFileUnreadable",
  "state-file-changed": "progressStale",
  "workspace-refused": "progressFileRefused",
  "backup-refused": "progressBackupRefused",
  "save-revision-unreadable": "saveUnconfirmed",
} as const satisfies Record<NonNullable<ProgressRefusal>, StringKey>;

export const readProgress = (): Promise<ProgressResult> => fetchProgress(api);

/** The Requirements Files to choose from, re-read when the Workspace changes. */
export function useRequirementsFiles(workspaceChanges: number): RequirementsFiles {
  const [files, setFiles] = useState<RequirementsFiles>("loading");
  useEffect(() => {
    let current = true;
    void fetchRequirementsFiles(api).then((listed) => {
      if (current) setFiles(listed);
    });
    return () => {
      current = false;
    };
  }, [workspaceChanges]);
  return files;
}

/** The Programs a read was evaluated for, as the student chose them, in their order. */
const choicesOf = (programs: readonly { requirementsFile: string; track?: string | undefined }[]): ProgramChoice[] =>
  programs.map(({ requirementsFile, track }) =>
    track === undefined ? { requirementsFile } : { requirementsFile, track },
  );

/** A save answered without Progress, as the answer `send` expects: Progress read again after it. */
async function thenProgress(chosen: Promise<ProgramsChoice>): Promise<ProgressResult> {
  const answer = await chosen;
  if (answer.kind !== "saved") {
    return answer.kind === "refused" ? { kind: "refused", reason: answer.reason } : answer;
  }
  return fetchProgress(api);
}

/** What a chosen Program is called: its name, with its Track's. */
export function programTitle(language: Language, names: Names, files: RequirementsFiles, program: ChosenProgram): string {
  const track = trackSaid(language, files, program);
  const name = names.program(program.requirementsFile);
  return track === undefined ? name : t(language, "progressProgramWithTrack", { program: name, track });
}

/** The Warnings raised in no one evaluated Program; `onRows` leaves out what the Programs' own rows say. */
export const progressWarnings = (progress: Extract<ProgressResult, { kind: "served" }>, onRows = false) => [
  ...progress.stateWarnings.filter((warning) => WARNING_STRING.has(warning.kind)),
  ...progress.programWarnings.filter((warning) => !onRows || !("index" in warning)),
  ...progress.solverWarnings,
  ...progress.pinWarnings,
];

/** Whether two lists name the same Programs with the same Tracks, in the same order. */
const sameChoices = (a: readonly ProgramChoice[], b: readonly ProgramChoice[]): boolean =>
  a.length === b.length &&
  a.every((program, index) => program.requirementsFile === b[index]!.requirementsFile && program.track === b[index]!.track);

/**
 * What the server makes of a what-if (#289), asked again whenever the what-if or the real Progress
 * it is compared with changes — an undo or a file changed under an open what-if is read again as
 * real Progress, and the comparison has to follow it. Nothing is asked while the what-if is the
 * real choice.
 */
function usePreview(whatIf: ProgramChoice[] | undefined, progress: ProgressState): ProgressState | undefined {
  const [preview, setPreview] = useState<ProgressState | undefined>(undefined);
  const real = progress.kind === "served" ? progress : undefined;
  const asked = whatIf === undefined || real === undefined || sameChoices(whatIf, choicesOf(real.programs)) ? undefined : whatIf;
  const question = asked === undefined ? undefined : JSON.stringify(asked);
  useEffect(() => {
    if (asked === undefined) {
      setPreview(undefined);
      return;
    }
    let current = true;
    setPreview({ kind: "loading" });
    void fetchProgress(api, asked).then((answer) => {
      if (current) setPreview(answer);
    });
    return () => {
      current = false;
    };
    // `question` is `asked` by value: a new array with the same Programs is not a new question
  }, [question, real]);
  return preview;
}

export function ProgressScreen({
  language,
  tokenHeld,
  workspaceChanges,
  stepRereads,
  steps,
  onEdited,
  onActed,
  onRevision,
  notices,
}: ScreenProps): React.JSX.Element {
  const editing = useEditing(readProgress, workspaceChanges + stepRereads, onEdited, keepOverUnreachable);
  const progress = editing.answer;
  /** That the last edit was refused, and why; retired by the next edit or a step. */
  const [editRefused, setEditRefused] = useState<StringKey | undefined>(undefined);
  /** No edit may be sent: one is in flight, or the revision on screen is spent (#377). */
  const sending = editing.sending || editing.spent;
  const files = useRequirementsFiles(workspaceChanges);
  const courses = useRead(workspaceChanges + stepRereads + editing.rereads, readCourses, []);

  useEffect(() => {
    if (steps > 0) setEditRefused(undefined);
  }, [steps]);

  // the revision a press of undo is based on, heard before the browser paints (`TimetablePane`)
  useLayoutEffect(() => {
    onRevision(
      progress.kind === "served" && progress.version !== undefined && !sending
        ? { version: progress.version, answer: progress }
        : undefined,
    );
  }, [progress, sending, onRevision]);

  /**
   * "What if I switched Track" (#289): the Programs being tried, which are page state and nothing
   * else — not a Device Preference, not stored — and what the server makes of them. `undefined` is
   * the student's real Progress on screen.
   */
  const [whatIf, setWhatIf] = useState<ProgramChoice[] | undefined>(undefined);
  const preview = usePreview(whatIf, progress);
  const realNames = progress.kind === "served" ? progress.programNames : [];
  // with the what-if's beside the real ones, so a file tried is told from a chosen one of the same name
  const previewNames = preview?.kind === "served" ? preview.programNames : [];
  const names = namesFor(language, courses, [...realNames, ...previewNames]);
  const unchanged =
    whatIf !== undefined && progress.kind === "served" && sameChoices(whatIf, choicesOf(progress.programs));
  /** The open rows, as `<Requirements File> <Requirement id>`; a what-if shows the same ones open. */
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const rowsOf = ({ requirementsFile }: EvaluatedProgram) => ({
    opened: new Set([...opened].flatMap((key) => (key.startsWith(`${requirementsFile} `) ? [key.slice(requirementsFile.length + 1)] : []))),
    onOpened: (id: string, open: boolean): void => {
      const key = `${requirementsFile} ${id}`;
      setOpened((held) => {
        if (held.has(key) === open) return held;
        return new Set(open ? [...held, key] : [...held].filter((one) => one !== key));
      });
    },
  });
  /** "Change" is open. Closing it leaves a what-if, which is a mode of it. */
  const [changing, setChanging] = useState(false);
  const panelId = useId();
  // a what-if is of the student's Programs: once none is chosen (an undo, another tab) it is of nothing
  const noneChosen = progress.kind === "served" && progress.programs.length === 0;
  useEffect(() => {
    if (!noneChosen) return;
    setWhatIf(undefined);
    setChanging(false);
  }, [noneChosen]);

  /**
   * One edit on the view on screen, answered with Progress as it stands afterwards; `then` runs
   * once it is saved and served. The hook takes the answer; this says what the student is owed.
   */
  const send = (edit: (basedOn: string | undefined) => Promise<ProgressResult>, then?: () => void): void => {
    const sent = editing.send(edit, (answer) => {
      if (answer.kind === "served") then?.();
      else if (answer.kind === "refused")
        setEditRefused(answer.reason === undefined ? "progressNotDone" : REFUSAL_STRING[answer.reason]);
      else if (answer.kind === "no-view") setEditRefused("editSavedRereading");
      else if (answer.kind === "unreadable-answer") setEditRefused("progressAnswerUnreadable");
      else if (answer.kind === "unreachable") setEditRefused("apiUnreachable");
      else if (answer.kind === "unauthorized") setEditRefused(tokenHeld ? "tokenRetired" : "tokenMissing");
    });
    if (!sent) return;
    const from = document.activeElement;
    refocus(
      ...[from, from?.closest("details")?.querySelector("summary")].flatMap((element) =>
        element instanceof HTMLElement ? (element.dataset.focus ?? []) : [],
      ),
    );
    onActed();
    setEditRefused(undefined);
  };

  /**
   * Where the focus goes if what was pressed is gone or was disabled, by `data-focus`: for an edit its
   * control, then the row it was in, and always "Change" last. Tried once no edit is out, and left
   * alone when the focus is somewhere already.
   */
  const pressed = useRef<string[]>([]);
  const refocus = (...keys: string[]): void => {
    pressed.current = [...keys, "change"];
  };
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    if (sending || pressed.current.length === 0) return;
    const keys = pressed.current;
    pressed.current = [];
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const controls = [...(page.current?.querySelectorAll<HTMLElement>("[data-focus]") ?? [])];
    for (const key of keys) {
      const control = controls.find((one) => one.dataset.focus === key);
      control?.focus({ preventScroll: true });
      if (control !== undefined && document.activeElement === control) return;
    }
  });

  const choose = (programs: ProgramChoice[], then?: () => void): void =>
    send((basedOn) => thenProgress(choosePrograms(api, programs, basedOn)), then);

  // every account of what just happened, the shell's and this screen's, until the next action
  const strip = (
    <p
      role="status"
      className="mb-4 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-lg border border-rule bg-hint px-3.5 py-2.5 empty:hidden"
    >
      {editing.kept > 0 && progress.kind === "served" && <span data-progress-stale>{t(language, "readStale")}</span>}
      {editRefused === undefined ? null : <span>{t(language, editRefused)}</span>}
      {progress.kind === "served" && progress.stoppedEarly && <span>{t(language, "progressStoppedEarly")}</span>}
      {notices}
    </p>
  );

  if (progress.kind !== "served") {
    return (
      <main className="min-h-0 flex-1 overflow-auto px-4 pb-6">
        <div className="mx-auto max-w-[760px] pt-6 wrap-break-word">
          {strip}
          <h1 className="text-[22px] font-semibold">{t(language, "progress")}</h1>
          <p role="status" className="mt-2.5 max-w-prose">
            {statusSaid(language, progress, tokenHeld)}
          </p>
          {/* a backup is put back there */}
          {progress.kind === "refused" && (
            <p className="mt-2.5">
              <WorkspaceLink language={language} />
            </p>
          )}
        </div>
      </main>
    );
  }

  const chosen = choicesOf(progress.programs);
  const shownReal = whatIf === undefined || unchanged;
  // one Program is the screen's subject, its credits the title and its line under them; otherwise
  // the line is over all of them
  const [first] = progress.programs;
  const single = whatIf === undefined && progress.programs.length === 1 && first?.status === "evaluated";
  const programSaid = (program: ProgramChoice): string => programTitle(language, names, files, program);

  const cohortFields = (
    <CohortFields
      language={language}
      cohort={progress.cohort}
      disabled={sending}
      onCohort={(cohort) => send((basedOn) => thenProgress(chooseCohort(api, cohort, basedOn)))}
    />
  );

  const line = (
    <>
      <p className="mt-3 text-sm text-ink-soft">
        <span data-chosen>
          {whole(t(language, "progressStarted", {
            // a name comes inside bidi isolates, which hide from the formatter that it is Hebrew, so it
            // writes the "and" as before a Latin word, with a hyphen
            programs: new Intl.ListFormat(language, { type: "conjunction" })
              .format(chosen.map(programSaid))
              .replace(/ו-(?=[\u2066-\u2068]*[\u05d0-\u05ea])/gu, "ו"),
            cohort: cohortSaid(language, progress.cohort),
          }))}
        </span>{" "}
        <button
          type="button"
          data-change
          data-focus="change"
          aria-expanded={changing}
          aria-controls={changing ? panelId : undefined}
          onClick={() => {
            setChanging(!changing);
            setWhatIf(undefined);
            refocus();
          }}
          className="text-ink underline underline-offset-3"
        >
          {t(language, changing ? "progressCloseChange" : "progressChange")}
        </button>
      </p>
      {!changing ? null : whatIf === undefined ? (
        <div id={panelId} data-change-panel className="mt-3 grid gap-3.5 rounded-xl border border-rule bg-paper p-4">
          <ProgramsPanel
            language={language}
            programs={chosen}
            files={files}
            warnings={progress.programWarnings}
            names={names}
            disabled={sending}
            onPrograms={(programs) => choose(programs)}
          />
          {cohortFields}
          <button
            type="button"
            data-what-if="start"
            data-focus="what-if"
            disabled={sending}
            onClick={() => {
              setWhatIf(chosen);
              refocus("leave");
            }}
            className={`justify-self-start ${BUTTON}`}
          >
            {t(language, "progressWhatIfStart")}
          </button>
        </div>
      ) : (
        <section
          id={panelId}
          data-what-if
          aria-label={t(language, "progressWhatIfHeading")}
          className="mt-3 grid gap-3.5 rounded-xl border-2 border-dashed border-ink-soft bg-paper p-4"
        >
          <p>
            <span className="font-semibold">{t(language, "progressWhatIfHeading")}</span> {t(language, "progressWhatIfNote")}
          </p>
          <ProgramsPanel
            language={language}
            programs={whatIf}
            files={files}
            warnings={preview?.kind === "served" ? preview.programWarnings : []}
            names={names}
            disabled={sending}
            keepOne
            onPrograms={(programs) => {
              setWhatIf(programs);
              refocus();
            }}
          />
          <span className="flex flex-wrap gap-2">
            <button
              type="button"
              data-what-if="adopt"
              // adopting what has been shown, never a list whose Progress is still unread
              disabled={sending || unchanged || preview?.kind !== "served"}
              // adopting is the set-Programs edit #331 puts on screen: one save, one undo step
              onClick={() => choose(whatIf, () => setWhatIf(undefined))}
              className={PRIMARY}
            >
              {t(language, "progressWhatIfAdopt")}
            </button>
            <button type="button" data-what-if="leave"
              data-focus="leave"
              onClick={() => {
                setWhatIf(undefined);
                refocus("what-if");
              }}
              className={BUTTON}
            >
              {t(language, "progressWhatIfLeave")}
            </button>
          </span>
        </section>
      )}
    </>
  );

  return (
    <main ref={page} className="min-h-0 flex-1 overflow-auto px-4 pb-6">
      <div className="mx-auto max-w-[760px] pt-6 wrap-break-word">
        {strip}
        <Warnings
          language={language}
          names={names}
          // one about a Program is drawn on its row under "Change", beside what fixes it, once that is open
          warnings={progressWarnings(progress, changing && whatIf === undefined)}
        />
        {noneChosen ? (
          <div className="grid grid-cols-1 gap-6">
            <ProgramChooser language={language} files={files} disabled={sending} onChoose={(programs) => choose(programs)} />
            {/* the Plan reads the Cohort too, and works with no Program */}
            {cohortFields}
          </div>
        ) : (
          <>
            {single ? null : (
              <>
                <h1 className="text-[28px] font-semibold">{t(language, "progress")}</h1>
                {line}
              </>
            )}
            {unchanged && <p className="mt-4 text-ink-soft">{t(language, "progressWhatIfSame")}</p>}
            {shownReal ? (
              progress.programs.map((program, index) =>
                program.status === "evaluated" ? (
                  <ProgramView
                    key={`${program.requirementsFile}:${index}`}
                    language={language}
                    program={program}
                    others={progress.programs.filter(
                      (other): other is EvaluatedProgram => other.status === "evaluated" && other !== program,
                    )}
                    names={names}
                    {...rowsOf(program)}
                    heading={single ? "h1" : "h2"}
                    title={single ? undefined : programSaid(chosen[index]!)}
                    edits={{
                      disabled: sending,
                      onPin: (courseNumber, requirementId) =>
                        send((basedOn) =>
                          pinCourse(api, { courseNumber, requirementsFile: program.requirementsFile, requirementId }, basedOn),
                        ),
                      onUnpin: (courseNumber, requirementId) =>
                        send((basedOn) =>
                          unpinCourse(api, { courseNumber, requirementsFile: program.requirementsFile, requirementId }, basedOn),
                        ),
                      onTick: (requirementId, ticked) =>
                        send((basedOn) =>
                          (ticked ? tickManual : untickManual)(
                            api,
                            { requirementsFile: program.requirementsFile, requirementId },
                            basedOn,
                          ),
                        ),
                      onTickCourses: (requirementId, courseNumbers) =>
                        send((basedOn) =>
                          nameTickCourses(
                            api,
                            { requirementsFile: program.requirementsFile, requirementId },
                            courseNumbers,
                            basedOn,
                          ),
                        ),
                    }}
                  >
                    {single ? line : null}
                  </ProgramView>
                ) : (
                  <Unevaluated key={`${program.requirementsFile}:${index}`} language={language} program={program} />
                ),
              )
            ) : (
              <WhatIfView
                language={language}
                real={progress.programs}
                names={names}
                preview={preview ?? { kind: "loading" }}
                programSaid={programSaid}
                rowsOf={rowsOf}
                tokenHeld={tokenHeld}
              />
            )}
          </>
        )}
      </div>
    </main>
  );
}

/** A chosen Program that could not be evaluated, and why. */
export function Unevaluated({
  language,
  program,
  heading: Heading = "h2",
}: {
  language: Language;
  /** `h3` is in a pane that is named already, and smaller. */
  heading?: "h2" | "h3";
  program: Exclude<ProgramProgress, { status: "evaluated" }>;
}): React.JSX.Element {
  return (
    <section className={Heading === "h2" ? "mt-7" : ""}>
      <Heading className={`font-semibold ${Heading === "h2" ? "text-[22px]" : "text-lg"}`}>{program.requirementsFile}</Heading>
      <p className="mt-1 text-ink-soft">
        {t(
          language,
          program.status === "missing"
            ? "progressProgramMissing"
            : program.status === "refused"
              ? "progressProgramRefused"
              : "progressProgramUnreadable",
          { file: program.requirementsFile },
        )}
      </p>
    </section>
  );
}

const CHANGE_STRING = {
  satisfied: "progressWhatIfSatisfied",
  missing: "progressWhatIfMissing",
  dropped: "progressWhatIfDropped",
} as const satisfies Record<"satisfied" | "missing" | "dropped", StringKey>;

/**
 * The what-if's Progress (#289), shown instead of the real one and marked as a what-if all the way
 * down: its Warnings — a Pin it would leave reaching nothing among them — and for each Program what
 * would change against the real one by Requirement id, then the Program, read-only, since a Pin or a
 * tick made in a what-if would be an edit to the real file under a view that is not of it.
 *
 * What changes is compared only against a real Program with the same Requirements File: ids are
 * unique within one file, so across two files they name unrelated Requirements.
 */
function WhatIfView({
  language,
  real,
  names,
  preview,
  programSaid,
  rowsOf,
  tokenHeld,
}: {
  language: Language;
  real: readonly ProgramProgress[];
  names: Names;
  preview: ProgressState;
  programSaid: (program: ProgramChoice) => string;
  rowsOf: (program: EvaluatedProgram) => Pick<React.ComponentProps<typeof ProgramView>, "opened" | "onOpened">;
  tokenHeld: boolean;
}): React.JSX.Element {
  if (preview.kind !== "served") {
    return (
      <p data-what-if-view role="status" className="mt-5 text-ink-soft">
        {statusSaid(language, preview, tokenHeld)}
      </p>
    );
  }
  return (
    <div data-what-if-view className="mt-5 border-s-3 border-dashed border-ink-soft ps-4">
      <Warnings
        language={language}
        names={names}
        warnings={[
          ...preview.programWarnings.filter((warning) => !("index" in warning)),
          ...preview.solverWarnings,
          ...preview.pinWarnings,
        ]}
      />
      {preview.programs.map((program, index) => {
        const key = `${program.requirementsFile}:${index}`;
        if (program.status !== "evaluated") return <Unevaluated key={key} language={language} program={program} />;
        const held = real.find((chosen) => chosen.requirementsFile === program.requirementsFile);
        const changes = held?.status === "evaluated" ? whatIfChanges(held, program) : undefined;
        return (
          <ProgramView
            key={key}
            language={language}
            program={program}
            others={[]}
            names={names}
            {...rowsOf(program)}
            heading="h2"
            title={programSaid(choicesOf([program])[0]!)}
            mark={t(language, "progressWhatIfHeading")}
          >
            <div data-what-if-changes={program.requirementsFile} className="mt-3">
              {changes === undefined ? (
                <p className="text-ink-soft">
                  {t(language, held === undefined ? "progressWhatIfOtherProgram" : "progressWhatIfNotEvaluated", {
                    file: names.program(program.requirementsFile),
                  })}
                </p>
              ) : changes.satisfied.length + changes.missing.length + changes.dropped.length === 0 ? (
                <p className="text-ink-soft">{t(language, "progressWhatIfNoChange")}</p>
              ) : (
                (["satisfied", "missing", "dropped"] as const).map((which) =>
                  changes[which].length === 0 ? null : (
                    <p key={which} data-what-if-change={which}>
                      <span className="font-semibold">{t(language, CHANGE_STRING[which])}</span>{" "}
                      {changes[which].map((id, at) => (
                        <span key={id} data-requirement-changed={id}>
                          {at === 0 ? "" : t(language, "progressRequirementSeparator")}
                          {whole(names.requirement(id, program.requirementsFile))}
                        </span>
                      ))}
                    </p>
                  ),
                )
              )}
            </div>
          </ProgramView>
        );
      })}
    </div>
  );
}

/** What the screen says about the read itself, and nothing once it is served. */
export function statusSaid(language: Language, progress: ProgressState, tokenHeld: boolean): string | undefined {
  switch (progress.kind) {
    case "loading":
      return t(language, "progressLoading");
    case "served":
      return undefined;
    case "refused":
      return t(language, progress.reason === undefined ? "progressFileUnreadable" : REFUSAL_STRING[progress.reason]);
    case "unauthorized":
      return unauthorizedSaid(language, tokenHeld);
    // `no-view` answers an edit alone, and a read answered with one brought no Progress
    case "unreadable-answer":
    case "no-view":
      return t(language, "progressAnswerUnreadable");
    case "unreachable":
      return t(language, "apiUnreachable");
  }
}

/** The Progress screen's entry in the registry: after the Timetable, at `/progress`. */
export const PROGRESS_SCREEN: ScreenDefinition = {
  path: "/progress",
  label: "progress",
  render: (props) => <ProgressScreen {...props} />,
};
