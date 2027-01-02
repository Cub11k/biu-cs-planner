import { meetingSet } from "../catalog/meetings.ts";
import type { Group, Offering, Semester } from "../catalog/schema.ts";
import { clashesIn, variantAt, withVariant, type PickSlot, type TimetableClash, type VariantRef } from "./picks.ts";
import type { GroupPick, PickedMeeting, State } from "./schema.ts";
import { timetableAt } from "./timetable.ts";
import { offeringFor, offeringsOf } from "./tray.ts";

/**
 * What a newer Catalog did to the Groups picked (#586): a Pick carries its Group's Meetings as they
 * were when it was made, and this is the comparison they are carried for.
 *
 * Computed whenever a Timetable is read and never stored, and nothing here changes a Pick but
 * `useNewTimes`, which is the student's own edit. With no Catalog to compare with, nothing can be
 * said, so nothing is: an absent Catalog never makes a Group gone.
 */

/** One Pick the year's Catalog no longer agrees with. */
export type PickChange = PickSlot & { groupNumber: string } & (
    | {
        /** The Group is there, and meets at other times: as picked, and as the Catalog has it now. */
        kind: "moved";
        before: PickedMeeting[];
        after: PickedMeeting[];
      }
    /** Its Offering has no such Group any more, whatever another one numbers alike, or the Semester has not the Course at all. */
    | { kind: "gone" }
  );

/** What the comparison reads of an Offering. */
type OfferingGroups = Pick<Offering, "courseNumber" | "semesters" | "groups">;

/** What a Variant's Picks are compared with: this Semester's Offerings in the year's Catalog. */
const inSemester = (offerings: readonly OfferingGroups[], { semester }: Pick<VariantRef, "semester">): OfferingGroups[] =>
  offerings.filter((offering) => offering.semesters.includes(semester));

/** The Semesters a Group meets in, as one comparable string. */
const semestersMet = (meetings: readonly PickedMeeting[]): string =>
  [...new Set(meetings.map(({ semester }) => semester))].sort().join();

/** A Group as the Catalog has it now, and the Semesters of the Offering it is in. */
type GroupNow = { group: Group; semesters: Semester[] };

/**
 * The Group a Pick is of, as the Catalog has it now, or `undefined` when it is gone.
 *
 * It is looked for only in the Offering the Pick says it is of (`offeringsOf` in `./tray.ts`). A Pick
 * that does not say, as one made before #591, may be of any Offering of its Course. One that still meets
 * as picked is then the one. Failing that, it is one given in the Semesters the Pick meets in, so a Fall
 * Group is not compared with the Year-long one of its number while the Fall one is there; then the one of
 * the Offering the Course's other Picks belong to. Such a Pick reads as moved when its own Group is gone
 * and the other Offering has one of its number.
 */
function groupNow(pick: GroupPick, offerings: readonly OfferingGroups[], ofCourse: readonly GroupPick[]): GroupNow | undefined {
  const read = offeringFor(offerings, pick.courseNumber, ofCourse);
  const found = offeringsOf(offerings, pick)
    .sort((a, b) => Number(b === read) - Number(a === read))
    .flatMap(({ groups, semesters }) => groups.map((group) => ({ group, semesters })))
    .filter(({ group }) => group.lessonType === pick.lessonType && group.number === pick.groupNumber);
  return (
    found.find(({ group }) => meetingSet(group.meetings) === meetingSet(pick.meetings)) ??
    found.find(({ group }) => semestersMet(group.meetings) === semestersMet(pick.meetings)) ??
    found[0]
  );
}

/** Each Pick beside its Group now, by this Semester's Offerings out of the whole year's. */
function compared(
  picks: readonly GroupPick[],
  at: Pick<VariantRef, "semester">,
  offerings: readonly OfferingGroups[],
): { pick: GroupPick; now: GroupNow | undefined }[] {
  const here = inSemester(offerings, at);
  return picks.map((pick) => ({
    pick,
    now: groupNow(pick, here, picks.filter((other) => other.courseNumber === pick.courseNumber)),
  }));
}

const hasMoved = (pick: GroupPick, now: GroupNow): boolean => meetingSet(now.group.meetings) !== meetingSet(pick.meetings);

/** The Picks the Catalog no longer agrees with, in the order they are in. `offerings` is the whole year's, or `undefined` with none to ask. */
export function changesAmong(
  picks: readonly GroupPick[],
  at: Pick<VariantRef, "semester">,
  offerings: readonly OfferingGroups[] | undefined,
): PickChange[] {
  if (offerings === undefined || picks.length === 0) return [];
  return compared(picks, at, offerings).flatMap(({ pick, now }): PickChange[] => {
    const { courseNumber, lessonType, groupNumber, meetings } = pick;
    const named = { courseNumber, lessonType, groupNumber };
    if (now === undefined) return [{ ...named, kind: "gone" }];
    return hasMoved(pick, now) ? [{ ...named, kind: "moved", before: [...meetings], after: [...now.group.meetings] }] : [];
  });
}

/** The moved and the gone Picks of one Variant. */
export const pickChanges = (state: State, at: VariantRef, offerings: readonly Offering[] | undefined): PickChange[] =>
  changesAmong(variantAt(state, at)?.picks ?? [], at, offerings);

/** Which kinds of changed Picks a Variant holds: what its tab and an import's answer say of it. */
export type VariantChanges = { moved: boolean; gone: boolean };

/** The same for every Variant of a Semester, in file order, so two of one name are told apart by their place. */
export function variantChanges(
  state: State,
  at: Pick<VariantRef, "academicYear" | "semester">,
  offerings: readonly Offering[] | undefined,
): VariantChanges[] {
  return (timetableAt(state, at)?.variants ?? []).map(({ picks }) => {
    const kinds = new Set(changesAmong(picks, at, offerings).map(({ kind }) => kind));
    return { moved: kinds.has("moved"), gone: kinds.has("gone") };
  });
}

/**
 * "Use the new times": records a moved Pick again with the Meetings its Group has now and the Offering it
 * is in, or every moved Pick of the Variant when no slot is named. With nothing moved there the same State
 * comes back.
 */
export function useNewTimes(
  state: State,
  at: VariantRef,
  offerings: readonly Offering[] | undefined,
  slot?: PickSlot,
): State {
  const picks = compared(variantAt(state, at)?.picks ?? [], at, offerings ?? []).map(({ pick, now }) =>
    now !== undefined &&
    hasMoved(pick, now) &&
    (slot === undefined || (pick.courseNumber === slot.courseNumber && pick.lessonType === slot.lessonType))
      ? { pick: { ...pick, semesters: now.semesters, meetings: now.group.meetings }, moved: true }
      : { pick, moved: false },
  );
  if (!picks.some(({ moved }) => moved)) return state;
  return withVariant(state, at, (variant) => ({ ...variant, picks: picks.map(({ pick }) => pick) }));
}

/** What a moved Pick would Clash with at its new times, were it alone to take them. */
export function clashesAtNewTimes(
  state: State,
  at: VariantRef,
  offerings: readonly Offering[] | undefined,
  change: PickChange,
): TimetableClash[] {
  const isIt = (group: { courseNumber: string; lessonType: string }): boolean =>
    group.courseNumber === change.courseNumber && group.lessonType === change.lessonType;
  return clashesIn(useNewTimes(state, at, offerings, change), at).filter((clash) =>
    clash.kind === "meeting-meeting" ? isIt(clash.first.group) || isIt(clash.second.group) : isIt(clash.group),
  );
}
