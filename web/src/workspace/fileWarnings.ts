/**
 * The State File's own Warnings, as the student is told of them (#172).
 *
 * **Two kinds of Warning, two surfaces.** A Warning attached to the *file* — a duplicate Pick, a
 * second primary Variant, an entry dropped because it could not be read — is true until the file
 * changes, so it is one persistent line on the Workspace screen, drawn from the latest served read
 * of the file. A Warning attached to a *click* — the same Warnings, carried on the answer to an undo
 * or redo (its 200 and its 409) or to a Pick — is said once in the open screen's `role="status"`
 * region, as `clickWarned`, and retired by the next act; it points at the line rather than repeating
 * it. Neither ever refuses an edit.
 *
 * Every kind `core/src/state/file.ts` raises is accounted for below, so a kind added there is a
 * compile error here rather than a Warning nobody shows:
 *
 * - a string: shown on the Workspace screen's line;
 * - `"shell"`: `settings-unreadable`, which the shell says on every screen (#115), since a
 *   preference back at its default is visible on all of them;
 * - `"refusal"`: the kinds raised only for a file that could not be opened at all, which never
 *   arrive beside a served read — each screen says that read's refusal (`state-file-unreadable`)
 *   instead, and the Workspace screen offers a restore over it (#412).
 */
import type { StringKey } from "../i18n/strings.ts";
import type { SettingsWarning } from "../settings.ts";

export const FILE_WARNING_STRING = {
  "entry-dropped": "fileWarningEntryDropped",
  "list-unreadable": "fileWarningListUnreadable",
  "cohort-unreadable": "fileWarningCohortUnreadable",
  "primary-variant-not-unique": "fileWarningPrimaryNotUnique",
  "registered-variant-not-unique": "fileWarningRegisteredNotUnique",
  "blocked-time-semester-mismatch": "fileWarningBlockedSemester",
  "blocked-time-does-not-advance": "fileWarningBlockedRange",
  "pick-not-unique": "fileWarningPickNotUnique",
  "timetable-not-unique": "fileWarningTimetableNotUnique",
  "attempt-id-not-unique": "fileWarningAttemptIdNotUnique",
  "settings-unreadable": "shell",
  "file-unreadable": "refusal",
  "schema-version-too-new": "refusal",
  "schema-version-unsupported": "refusal",
  "migration-failed": "refusal",
  "unsafe-key": "refusal",
} as const satisfies Record<SettingsWarning["kind"], StringKey | "shell" | "refusal">;

/**
 * The sentences the Workspace screen's line owes for these Warnings, one per kind and in the order
 * first met. Typed loosely, because the undo, Pick and settings answers each derive the same union
 * off their own route; a kind this build does not know is said by none of them.
 */
export function fileWarningsSaid(warnings: readonly { kind: string }[]): StringKey[] {
  const said = new Set<StringKey>();
  for (const warning of warnings) {
    // own keys only: a kind off the wire such as `constructor` must not find an inherited member
    const kind = warning?.kind;
    if (typeof kind !== "string" || !Object.hasOwn(FILE_WARNING_STRING, kind)) continue;
    const key = FILE_WARNING_STRING[kind as keyof typeof FILE_WARNING_STRING];
    if (key !== "shell" && key !== "refusal") said.add(key);
  }
  return [...said];
}
