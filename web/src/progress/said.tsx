import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import type { Names } from "./names.ts";
import type { EngineWarning, PinWarning, ProgramsWarning, SolverWarning, StateWarning } from "./progress.ts";

/** What every part of the Progress screen draws with: its Warnings in words, and the look of its controls. */

export const BUTTON =
  "rounded-lg border border-rule bg-paper px-3 py-1.5 enabled:hover:bg-hint disabled:opacity-40";
export const PRIMARY = "rounded-lg border border-ink bg-ink px-3 py-1.5 font-semibold text-paper disabled:opacity-40";
export const SELECT = "max-w-full rounded-lg border border-rule bg-paper px-2.5 py-1.5 disabled:opacity-60";

/**
 * Every Warning the screen can be served, by kind. A `Map` because a newer server may send a kind
 * this build has no sentence for, and `progressWarningOther` is what is true of every one of them.
 */
export const WARNING_STRING = new Map<string, StringKey>([
  ["track-unknown", "progressWarnTrackUnknown"],
  ["course-unknown", "progressWarnCourseUnknown"],
  ["credits-unknown", "progressWarnCreditsUnknown"],
  ["assignment-requirement-unknown", "progressWarnPinIneffective"],
  ["assignment-not-accepted", "progressWarnPinIneffective"],
  ["assignment-double-count", "progressWarnPinIneffective"],
  ["assignment-not-surplus", "progressWarnPinIneffective"],
  ["pin-requirement-unknown", "progressWarnPinRequirementUnknown"],
  ["pin-not-accepted", "progressWarnPinNotAccepted"],
  ["pin-conflict", "progressWarnPinConflict"],
  ["pin-not-surplus", "progressWarnPinNotSurplus"],
  ["program-file-missing", "progressWarnFileMissing"],
  ["program-file-unreadable", "progressWarnFileUnreadable"],
  ["program-track-unknown", "progressWarnTrackUnknown"],
  ["requirements-unlisted", "progressWarnUnlisted"],
  ["pin-file-not-chosen", "progressWarnPinFileNotChosen"],
  ["tick-file-not-chosen", "progressWarnTickFileNotChosen"],
  // the State File's own, so a Program, Pin or tick the reader had to leave out is not lost unseen
  ["entry-dropped", "progressWarnEntryDropped"],
  ["cohort-unreadable", "progressWarnCohortUnreadable"],
]);

export type AnyWarning = EngineWarning | SolverWarning | ProgramsWarning | PinWarning | StateWarning;

/**
 * One Warning in words, its values filled in from the fields the kind carries and named as `names`
 * has them. `about` is the Program it was raised in, for a kind that carries no Requirements File.
 */
export function warningSaid(language: Language, warning: AnyWarning, names: Names, about?: string): string {
  const fields = warning as Record<string, unknown>;
  const text = (key: string): string => (typeof fields[key] === "string" ? (fields[key] as string) : "");
  const file = text("requirementsFile") || about;
  return t(language, WARNING_STRING.get(warning.kind) ?? "progressWarningOther", {
    course: names.course(text("courseNumber")),
    requirement: names.requirement(text("requirementId"), file),
    file: names.program(file ?? text("program")),
    track: text("track"),
    at: text("at"),
  });
}

/** Warnings, shown and never blocking anything. */
export function Warnings({
  language,
  warnings,
  names,
  about,
}: {
  language: Language;
  warnings: readonly AnyWarning[];
  names: Names;
  /** The Requirements File of the Program they were all raised in, when they were. */
  about?: string;
}) {
  if (warnings.length === 0) return null;
  return (
    <ul data-progress-warnings className="my-4 list-disc space-y-1 rounded-lg border border-rule bg-hint py-2.5 ps-8 pe-3 text-sm">
      {warnings.map((warning, index) => (
        <li key={`${warning.kind}:${index}`}>{whole(warningSaid(language, warning, names, about))}</li>
      ))}
    </ul>
  );
}
