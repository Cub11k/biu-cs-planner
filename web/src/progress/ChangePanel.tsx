import { useState } from "react";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { academicYearOf, academicYearSpan } from "../timetable/calendar.ts";
import { WorkspaceLink } from "../WorkspaceLink.tsx";
import { localized, type Names } from "./names.ts";
import type { Cohort, ListedRequirements, ProgramChoice, ProgramsWarning } from "./progress.ts";
import { BUTTON, PRIMARY, SELECT, warningSaid } from "./said.tsx";

/**
 * Choosing what Progress is evaluated for: the first Program while none is chosen, and under "Change"
 * the Programs with their Tracks and the Cohort (#331, #483).
 */

const ROW = "flex flex-wrap items-end gap-2.5";
const FIELD = "flex max-w-full min-w-0 flex-col gap-0.5 max-sm:w-full";

/** The Requirements Files as they stand: being read, or none to be had. */
export type RequirementsFiles = ListedRequirements[] | undefined | "loading";

/** The Requirements Files a Program can be chosen from: the ones this build could read. */
const readableOf = (files: RequirementsFiles): ListedRequirements[] =>
  Array.isArray(files) ? files.filter((entry) => entry.status === "read") : [];

/** A chosen Program as it is served or as it is chosen, which spell a missing Track differently. */
export type ChosenProgram = { requirementsFile: string; track?: string | undefined };

/** What a Program's Track is called, by its file's name for it, else its id. */
export const trackSaid = (language: Language, files: RequirementsFiles, { requirementsFile, track }: ChosenProgram): string | undefined => {
  const listed = readableOf(files).find((entry) => entry.name === requirementsFile);
  const held = listed?.status === "read" ? listed.tracks.find(({ id }) => id === track) : undefined;
  return localized(language, held?.name) ?? track;
};

/** A Requirements File as the student picks it: its Program's name, and the file's own name. */
function fileSaid(language: Language, entry: ListedRequirements): string {
  return entry.status === "read"
    ? `${localized(language, entry.program.name) ?? entry.program.id} (${entry.name})`
    : entry.name;
}

/**
 * The screen when no Program is chosen: it says so, and offers the Requirements Files in the
 * Workspace to choose one from, with its Track. The listing is re-read when the Workspace changes,
 * so a file dropped into `requirements/` is offered without leaving the screen.
 *
 * It chooses one Program; once one is chosen, `ProgramsPanel` is where the list is changed.
 */
export function ProgramChooser({
  language,
  files,
  disabled,
  onChoose,
}: {
  language: Language;
  files: RequirementsFiles;
  disabled: boolean;
  onChoose: (programs: ProgramChoice[]) => void;
}): React.JSX.Element {
  const [file, setFile] = useState<string>("");
  const [track, setTrack] = useState<string>("");

  const readable = readableOf(files);
  const chosen = readable.find((entry) => entry.name === file);

  return (
    <section data-program-chooser className="space-y-3">
      <h1 className="text-[22px] font-semibold">{t(language, "progressChooseHeading")}</h1>
      <p>{t(language, "progressNoProgram")}</p>
      {files === "loading" ? null : readable.length === 0 ? (
        <p className="text-ink-soft">
          {t(language, "progressNoRequirementsFiles")} <WorkspaceLink language={language} />
        </p>
      ) : (
        <form
          className={ROW}
          onSubmit={(event) => {
            event.preventDefault();
            if (file === "") return;
            onChoose([track === "" ? { requirementsFile: file } : { requirementsFile: file, track }]);
          }}
        >
          <label className={FIELD}>
            {t(language, "progressChooseProgram")}
            <select
              data-choose="file"
              value={file}
              onChange={(event) => {
                setFile(event.target.value);
                setTrack("");
              }}
              className={SELECT}
            >
              <option value="">—</option>
              {readable.map((entry) => (
                <option key={entry.name} value={entry.name}>
                  {fileSaid(language, entry)}
                </option>
              ))}
            </select>
          </label>
          {chosen?.status === "read" && chosen.tracks.length > 0 && (
            <label className={FIELD}>
              {t(language, "progressChooseTrack")}
              <select
                data-choose="track"
                value={track}
                onChange={(event) => setTrack(event.target.value)}
                className={SELECT}
              >
                <option value="">{t(language, "progressNoTrack")}</option>
                {chosen.tracks.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {localized(language, entry.name) ?? entry.id}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="submit"
            data-choose="submit"
            data-focus="choose"
            disabled={disabled || file === ""}
            className={PRIMARY}
          >
            {t(language, "progressChoose")}
          </button>
        </form>
      )}
    </section>
  );
}

/** The Semesters a Cohort can start in, in the order of the year. */
const SEMESTERS = ["fall", "spring", "summer"] as const;
const SEMESTER_STRING = {
  fall: "semesterFall",
  spring: "semesterSpring",
  summer: "semesterSummer",
} as const satisfies Record<(typeof SEMESTERS)[number], StringKey>;

/** How many Academic Years back the Cohort form offers, before the one now. */
const COHORT_YEARS_BACK = 15;

/** A Cohort in words: its Semester and its Academic Year as a span, never as a bare year. */
export const cohortSaid = (language: Language, cohort: Cohort): string =>
  cohort === null
    ? t(language, "progressCohortNone")
    : t(language, "progressCohortSaid", {
        year: t(language, "academicYear", academicYearSpan(cohort.academicYear)),
        semester: t(language, SEMESTER_STRING[cohort.semester]),
      });

/**
 * The student's Cohort (#331): a year and a Semester, each change one save (#483), and "not chosen"
 * the year that clears it. An Academic Year is named by the Gregorian year it ends in (`GLOSSARY.md`),
 * which is not the year a student would type for "the year I started", so it is chosen, and said, as
 * the span the Timetable shows (`2025-26`).
 */
export function CohortFields({
  language,
  cohort,
  disabled,
  onCohort,
}: {
  language: Language;
  cohort: Cohort;
  disabled: boolean;
  onCohort: (cohort: Cohort) => void;
}): React.JSX.Element {
  const now = academicYearOf(new Date());
  // from next year back, and the one held even when it is further back than that
  const years = Array.from({ length: COHORT_YEARS_BACK + 2 }, (_, back) => now + 1 - back);
  if (cohort !== null && !years.includes(cohort.academicYear)) years.push(cohort.academicYear);

  return (
    <div role="group" data-cohort aria-label={t(language, "progressCohort")} className={ROW}>
      <label className={FIELD}>
        {t(language, "progressCohortYear")}
        <select
          data-cohort-year
          data-focus="cohort-year"
          value={cohort?.academicYear ?? ""}
          disabled={disabled}
          onChange={({ target: { value } }) =>
            onCohort(value === "" ? null : { academicYear: Number(value), semester: cohort?.semester ?? "fall" })
          }
          className={SELECT}
        >
          <option value="">{t(language, "progressCohortNone")}</option>
          {years.map((academicYear) => (
            <option key={academicYear} value={academicYear}>
              {t(language, "academicYear", academicYearSpan(academicYear))}
            </option>
          ))}
        </select>
      </label>
      <label className={FIELD}>
        {t(language, "progressCohortSemester")}
        <select
          data-cohort-semester
          data-focus="cohort-semester"
          value={cohort?.semester ?? "fall"}
          disabled={disabled || cohort === null}
          onChange={(event) =>
            cohort !== null && onCohort({ ...cohort, semester: event.target.value as (typeof SEMESTERS)[number] })
          }
          className={SELECT}
        >
          {SEMESTERS.map((which) => (
            <option key={which} value={which}>
              {t(language, SEMESTER_STRING[which])}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** A double major is two Programs; the panel offers no third. */
const MOST_PROGRAMS = 2;

/**
 * The student's Programs, one row each (#331): its Requirements File and its Track, each a select
 * whose change is the whole list sent again with that one entry changed, and a remove. Below the
 * rows, while there is room for one, a second Program to add.
 *
 * **What the student holds is always shown, even when it cannot be offered.** A file the Workspace
 * no longer holds, or a Track its file does not define, stays the select's value as an option that
 * says so, rather than the select falling back to the first offer and showing a choice nobody made.
 * The Warning about the row is drawn in it, beside the select that fixes it and the remove.
 *
 * `onPrograms` is the only thing a row does, so the same panel drafts a what-if (#289) when its
 * caller keeps the list instead of saving it.
 */
export function ProgramsPanel({
  language,
  programs,
  files,
  warnings,
  names,
  disabled,
  keepOne = false,
  onPrograms,
}: {
  language: Language;
  programs: ProgramChoice[];
  files: RequirementsFiles;
  warnings: readonly ProgramsWarning[];
  names: Names;
  disabled: boolean;
  /** A what-if is of some Programs: its last one is changed, never removed. */
  keepOne?: boolean;
  onPrograms: (programs: ProgramChoice[]) => void;
}): React.JSX.Element {
  const [adding, setAdding] = useState("");
  const readable = readableOf(files);
  const replaced = (index: number, program: ProgramChoice): ProgramChoice[] =>
    programs.map((held, at) => (at === index ? program : held));

  return (
    <div data-programs className="grid grid-cols-1 gap-3.5">
      <ul className="grid grid-cols-1 gap-3.5">
        {programs.map((program, index) => {
          const listed = readable.find((entry) => entry.name === program.requirementsFile);
          const tracks = listed?.status === "read" ? listed.tracks : [];
          const trackHeld = program.track !== undefined && !tracks.some((track) => track.id === program.track);
          const mine = warnings.filter((warning) => "index" in warning && warning.index === index);
          return (
            <li key={index} data-program-row={index} className={ROW}>
              <label className={FIELD}>
                {t(language, "progressChooseProgram")}
                <select
                  data-program-file={index}
                  data-focus={`program ${index}`}
                  value={program.requirementsFile}
                  disabled={disabled}
                  // another file is another rule set: its Tracks are not this one's
                  onChange={(event) => onPrograms(replaced(index, { requirementsFile: event.target.value }))}
                  className={SELECT}
                >
                  {listed === undefined && (
                    <option value={program.requirementsFile}>
                      {t(language, "progressFileNotOffered", { file: program.requirementsFile })}
                    </option>
                  )}
                  {readable.map((entry) => (
                    <option key={entry.name} value={entry.name}>
                      {fileSaid(language, entry)}
                    </option>
                  ))}
                </select>
              </label>
              {listed !== undefined && (tracks.length > 0 || trackHeld) && (
                <label className={FIELD}>
                  {t(language, "progressChooseTrack")}
                  <select
                    data-program-track={index}
                    data-focus={`track ${index}`}
                    value={program.track ?? ""}
                    disabled={disabled}
                    onChange={(event) =>
                      onPrograms(
                        replaced(
                          index,
                          event.target.value === ""
                            ? { requirementsFile: program.requirementsFile }
                            : { requirementsFile: program.requirementsFile, track: event.target.value },
                        ),
                      )
                    }
                    className={SELECT}
                  >
                    <option value="">{t(language, "progressNoTrack")}</option>
                    {trackHeld && (
                      <option value={program.track}>
                        {t(language, "progressTrackNotOffered", { track: program.track ?? "" })}
                      </option>
                    )}
                    {tracks.map((track) => (
                      <option key={track.id} value={track.id}>
                        {localized(language, track.name) ?? track.id}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                data-program-remove={index}
                disabled={disabled || (keepOne && programs.length === 1)}
                onClick={() => onPrograms(programs.filter((_, at) => at !== index))}
                className={BUTTON}
              >
                {t(language, "progressRemoveProgram")}
              </button>
              {mine.length === 0 ? null : (
                <ul data-program-warnings={index} className="min-w-0 basis-full list-disc ps-5 text-ink-soft">
                  {mine.map((warning, at) => (
                    <li key={`${warning.kind}:${at}`}>{warningSaid(language, warning, names)}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {programs.length < MOST_PROGRAMS && readable.length > 0 && (
        <form
          className={ROW}
          onSubmit={(event) => {
            event.preventDefault();
            if (adding === "") return;
            onPrograms([...programs, { requirementsFile: adding }]);
            setAdding("");
          }}
        >
          <label className={FIELD}>
            {t(language, "progressAddProgram")}
            <select
              data-program-add
              value={adding}
              onChange={(event) => setAdding(event.target.value)}
              className={SELECT}
            >
              <option value="">—</option>
              {readable.map((entry) => (
                <option key={entry.name} value={entry.name}>
                  {fileSaid(language, entry)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            data-program-add-submit
            disabled={disabled || adding === ""}
            className={BUTTON}
          >
            {t(language, "progressAdd")}
          </button>
        </form>
      )}
    </div>
  );
}
