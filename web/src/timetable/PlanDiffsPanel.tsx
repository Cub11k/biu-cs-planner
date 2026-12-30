import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import type { Semester } from "./catalog.ts";
import type { PlanDiff } from "./picks.ts";
import { isActionable, type ActionablePlanDiff } from "./planDiffs.ts";

/**
 * Plan Diffs on the Timetable (#296; docs/design.md, "Plan Diff"): the words for one, and the list
 * under the Courses of every one of the Variant shown, each actionable one with its one-click apply
 * and one with nothing to apply said without a button.
 *
 * It decides nothing: which Plan Diffs there are is the server's (`planDiffs` in `core`), and
 * applying one is a request the screen sends. A Plan Diff is never applied but by a press here or
 * in the registration dialog (ADR-0008).
 */

const SEMESTER_STRING = {
  fall: "semesterFall",
  spring: "semesterSpring",
  summer: "semesterSummer",
} as const satisfies Record<Semester, StringKey>;

const BADGE = {
  add: "planDiffBadgeAdd",
  "move-here": "planDiffBadgeMoveHere",
  drop: "planDiffBadgeDrop",
  move: "planDiffBadgeMove",
  "not-offered": "planDiffBadgeNotOffered",
} as const satisfies Record<PlanDiff["kind"], StringKey>;

const APPLY = {
  add: "planDiffApplyAdd",
  "move-here": "planDiffApplyMoveHere",
  drop: "planDiffApplyDrop",
  move: "planDiffApplyMove",
} as const satisfies Record<ActionablePlanDiff["kind"], StringKey>;

const SAID = {
  add: "planDiffSaidAdd",
  "move-here": "planDiffSaidMoveHere",
  drop: "planDiffSaidDrop",
  move: "planDiffSaidMove",
  "not-offered": "planDiffSaidNotOffered",
} as const satisfies Record<PlanDiff["kind"], StringKey>;

/**
 * The other Semester a Plan Diff names — where a `move` goes, where a `move-here` comes from, where
 * a held-back `drop` is being scheduled — or nothing.
 */
const targetOf = (language: Language, diff: PlanDiff): Record<string, string> =>
  diff.kind === "move"
    ? { semester: t(language, SEMESTER_STRING[diff.to]) }
    : diff.kind === "move-here"
      ? { semester: t(language, SEMESTER_STRING[diff.from]) }
      : diff.kind === "drop" && diff.scheduledIn !== undefined
        ? { semester: t(language, SEMESTER_STRING[diff.scheduledIn]) }
        : {};

/** A `move` whose target already holds the Course (#355): said in words of its own, with nothing to apply. */
const targetHolds = (diff: PlanDiff): boolean => diff.kind === "move" && diff.targetHolds === true;

/** A `drop` another Semester's primary Variant is scheduling (#363): a note in words of its own, with nothing to apply. */
const scheduledElsewhere = (diff: PlanDiff): boolean => diff.kind === "drop" && diff.scheduledIn !== undefined;

/** A Plan Diff in a few words, beside its Course. */
export const planDiffBadge = (language: Language, diff: PlanDiff): string =>
  t(
    language,
    targetHolds(diff)
      ? "planDiffBadgeMoveHeld"
      : scheduledElsewhere(diff)
        ? "planDiffBadgeScheduledElsewhere"
        : BADGE[diff.kind],
    targetOf(language, diff),
  );

/** What the button that applies a Plan Diff says. */
export const planDiffApply = (language: Language, diff: ActionablePlanDiff): string =>
  t(language, APPLY[diff.kind], targetOf(language, diff));

/** A Plan Diff as a sentence, for the registration dialog. */
export const planDiffSaid = (language: Language, diff: PlanDiff, course: string): string =>
  t(
    language,
    targetHolds(diff)
      ? "planDiffSaidMoveHeld"
      : scheduledElsewhere(diff)
        ? "planDiffSaidScheduledElsewhere"
        : SAID[diff.kind],
    { course, ...targetOf(language, diff) },
  );

/** What tells two Plan Diffs of one Variant apart: their kind and their Course (#295). */
export const planDiffKey = (diff: PlanDiff): string => `${diff.kind}:${diff.courseNumber}`;

export type PlanDiffsPanelProps = {
  language: Language;
  planDiffs: readonly PlanDiff[];
  /** The Course name to show; its number when nothing can name it. */
  nameOf: (courseNumber: string) => string;
  /** Applying one, or `undefined` for *not now* — there is no revision to base it on. */
  onApply: ((diff: ActionablePlanDiff) => void) | undefined;
};

/** The Plan Diffs, a short list under the Courses (#484). The screen leaves it out when there are none. */
export function PlanDiffsPanel({ language, planDiffs, nameOf, onApply }: PlanDiffsPanelProps): React.JSX.Element {
  return (
    <section aria-labelledby="plan-diffs-heading" data-plan-diffs="">
      <h2 id="plan-diffs-heading" tabIndex={-1} className="side-heading">
        {t(language, "planDiffsHeading")}
      </h2>
      <ul className="card-list">
        {planDiffs.map((diff) => (
          <li
            key={planDiffKey(diff)}
            className="flex items-center gap-2.5 px-3 py-2.5 text-sm"
            data-plan-diff-entry={planDiffKey(diff)}
          >
            <span id={`plan-diff-${planDiffKey(diff)}`} className="min-w-0 flex-1">
              <span className="block font-semibold">{whole(nameOf(diff.courseNumber))}</span>
              {planDiffBadge(language, diff)}
            </span>
            {isActionable(diff) && (
              <button
                type="button"
                data-plan-diff-apply={diff.kind}
                aria-describedby={`plan-diff-${planDiffKey(diff)}`}
                disabled={onApply === undefined}
                onClick={() => onApply?.(diff)}
                className="link-button text-end"
              >
                {planDiffApply(language, diff)}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
