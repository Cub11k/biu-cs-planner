import {
  generateCandidates,
  generatedVariantName,
  generateVariant,
  offeringFor,
  timetableAt,
  trayEntries,
  variantAt,
  variantPosition,
  type Generated,
  type GroupChoice,
  type GroupPick,
  type Offering,
  type State,
  type StateFileVersion,
  type StateFileWarning,
  type VariantRef,
} from "@biu-cs-planner/core";
import { readStateFile, type EditRefusal } from "./edit.ts";
import {
  DEFAULT_STATE_FILE,
  editTimetable,
  variantEditedIn,
  variantShownIn,
  type PickOptions,
  type TimetableRef,
  type TimetableResult,
} from "./picks.ts";
import { listOfferings, type CatalogRefused, type QueryWarning } from "./queries.ts";
import type { VariantNotFound } from "./registration.ts";
import type { Workspace } from "./workspace.ts";

/**
 * The Generator's use cases (#444): the ranked candidates for one Variant's Tray, computed on every
 * read and never stored, and the edit that makes a new Variant of one of them.
 */

/** How long one read may search. The server answers nothing else meanwhile, so it is kept short. */
const GENERATOR_LIMITS = { maxIterations: 100_000, maxMillis: 500 } as const;

export type CandidatesResult =
  | (Generated & {
      kind: "served";
      /** The Variant whose Tray this is about, named as the Timetable read names it. */
      variantName: string;
      variantPosition: number | undefined;
      /** How many Courses the Tray holds, those left out included: none is not the same as none to combine. */
      trayCourses: number;
      version: StateFileVersion | undefined;
      /** About the State File; `catalogWarnings` and `catalogRefused` are about the Catalog, as `readExams` has them. */
      warnings: StateFileWarning[];
      catalogWarnings: QueryWarning[];
      catalogRefused: CatalogRefused | null;
    })
  | { kind: "refused"; reason: EditRefusal; warnings: StateFileWarning[] };

/**
 * The Offering a Course's Groups are chosen from: the one its Tray entry describes (#335), so the
 * read offers, and the edit checks against, the Groups the Tray's chips are about.
 */
const offeringOf = (
  state: State,
  at: VariantRef,
  offerings: readonly Offering[] | undefined,
  courseNumber: string,
): Offering | undefined =>
  offeringFor(
    offerings,
    courseNumber,
    (variantAt(state, at)?.picks ?? []).filter((pick) => pick.courseNumber === courseNumber),
  );

/** The ranked candidates for the Tray of the Variant `at` names. Writes nothing. */
export async function readCandidates(workspace: Workspace, at: TimetableRef): Promise<CandidatesResult> {
  const loaded = await readStateFile(workspace, at.stateFile ?? DEFAULT_STATE_FILE);
  if ("refused" in loaded) return { kind: "refused", reason: loaded.refused, warnings: loaded.warnings };

  const { state } = loaded;
  const shown = variantShownIn(state, at);
  const catalog = await listOfferings(workspace, { academicYear: at.academicYear, semester: at.semester });
  const offerings = catalog.kind === "read" ? catalog.offerings : undefined;
  const tray = trayEntries(state, shown, offerings);
  return {
    kind: "served",
    variantName: shown.variant,
    variantPosition: shown.position,
    trayCourses: tray.length,
    ...generateCandidates({
      semester: at.semester,
      courses: tray.map(({ courseNumber }) => ({
        courseNumber,
        groups: offeringOf(state, shown, offerings, courseNumber)?.groups,
      })),
      blockedTimes: timetableAt(state, at)?.blockedTimes ?? [],
      limits: { ...GENERATOR_LIMITS, now: () => Date.now() },
    }),
    version: loaded.version,
    warnings: loaded.warnings,
    catalogWarnings: catalog.kind === "read" ? catalog.warnings : [],
    catalogRefused: catalog.kind === "refused" ? catalog : null,
  };
}

export type GenerateVariantResult =
  | TimetableResult
  /** The Catalog does not hold a Group chosen, or could not be read to say; nothing was written. */
  | { kind: "group-not-in-catalog"; version: StateFileVersion | undefined; warnings: StateFileWarning[] }
  | VariantNotFound;

/**
 * Makes a new Variant of one candidate, for the Variant `at` names: one save and one undo step.
 *
 * Every choice is looked up in the Catalog as it is now, which is also where each Pick's snapshot of
 * its Group's Meetings comes from — the request names Groups and says nothing about when they meet.
 * Whether they still make a clash-free week is not a condition: a Clash is a Warning in the answer.
 */
export async function generateVariantOf(
  workspace: Workspace,
  at: TimetableRef,
  choices: readonly GroupChoice[],
  options: PickOptions,
): Promise<GenerateVariantResult> {
  const catalog = await listOfferings(workspace, { academicYear: at.academicYear, semester: at.semester });
  const offerings = catalog.kind === "read" ? catalog.offerings : undefined;
  let refusal: "group-not-in-catalog" | "variant-not-found" | undefined;
  let made: { variant: string; position: number | undefined } | undefined;
  const result = await editTimetable(
    workspace,
    at,
    {
      label: "generate-variant",
      apply: (state) => {
        const source = variantEditedIn(state, at);
        // a Timetable with no Variant shows one no file holds yet; any other missing one is gone
        if (variantAt(state, source) === undefined && (timetableAt(state, at)?.variants.length ?? 0) > 0) {
          refusal = "variant-not-found";
          return state;
        }
        const picks = choices.flatMap(({ courseNumber, lessonType, groupNumber }): GroupPick[] => {
          const group = offeringOf(state, source, offerings, courseNumber)?.groups.find(
            (held) => held.lessonType === lessonType && held.number === groupNumber,
          );
          return group === undefined ? [] : [{ courseNumber, lessonType, groupNumber, meetings: group.meetings }];
        });
        if (picks.length < choices.length) {
          refusal = "group-not-in-catalog";
          return state;
        }
        const name = generatedVariantName(state, source);
        const next = generateVariant(state, source, name, picks);
        // right after its source, which is what reaches it should its name be shared (#322)
        made = { variant: name, position: (variantPosition(next, source) ?? 0) + 1 };
        return next;
      },
    },
    options,
    () => ({ ...at, ...made }),
  );

  if (refusal !== undefined && result.kind !== "refused") {
    return { kind: refusal, version: result.version, warnings: result.warnings };
  }
  return result;
}
