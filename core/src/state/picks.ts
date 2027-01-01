import { meetingSet } from "../catalog/meetings.ts";
import type { Semester } from "../catalog/schema.ts";
import { semesterSpelling } from "../shoham/changes.ts";
import {
  findMeetingClashes,
  type MeetingClash,
  type PickedGroup,
} from "../timetable/clashes.ts";
import type { BlockedTime, GroupPick, State, Variant } from "./schema.ts";
import { timetableAt, variantNamed, withTimetable } from "./timetable.ts";

/**
 * The first edits the app can make: recording a Pick and removing one.
 *
 * Both are plain `state -> state` functions, beside the Clashes and Exams logic and with no
 * filesystem anywhere near them ([ADR-0013](../../../docs/adr/0013-undo-is-snapshots-not-commands.md)).
 * `app` wraps them — it keeps the previous value with the label the use case supplied and
 * saves the new one — so undo costs one wrapper rather than an inverse per edit, and there
 * is no command concept for either of these to be.
 *
 * Nothing here refuses anything. A Pick that Clashes is recorded and the Clash is reported
 * by `clashesIn`, because every domain check is a Warning and an edit always goes through
 * (docs/design.md, "API and data rules").
 */

/**
 * The Variant a first Pick goes into when nothing else names one.
 *
 * A Pick lives in a Variant (GLOSSARY.md), so picking requires one, and there is no screen
 * for creating or naming Variants yet. A single letter rather than a translated word:
 * a Variant's name is the student's own text, it is written into their file, and a name
 * that arrived from the UI language would read as the wrong language the moment they
 * switched. `A` is what the Variant tabs in docs/design.md would call the first one.
 */
export const DEFAULT_VARIANT_NAME = "A";

/** One Variant of one Semester's Timetable: everything needed to find the Picks. */
export type VariantRef = {
  academicYear: number;
  semester: Semester;
  /** Variants are named, and the name is what tells them apart (GLOSSARY.md). */
  variant: string;
  /**
   * Which Variant of that name, by its position in file order, while two share it (#322). Absent
   * for every caller that addresses by name alone, which reaches the first of them as before.
   */
  position?: number | undefined;
};

/**
 * What one Pick occupies: one Lesson Type of one Offering. Picking a second Group for a
 * slot already filled replaces what was there, which is what "the choice of one Group"
 * means — and it is why this is a pair rather than a Group number.
 */
export type PickSlot = { courseNumber: string; lessonType: string };

const fills = (pick: GroupPick, slot: PickSlot): boolean =>
  pick.courseNumber === slot.courseNumber && pick.lessonType === slot.lessonType;

/** Whether two Offerings of one Course, each named by its Semesters, are one. */
export const isSameOffering = (a: readonly Semester[], b: readonly Semester[]): boolean =>
  semesterSpelling(a) === semesterSpelling(b);

/**
 * Whether two Picks say the same thing, **snapshot included**. The snapshot is part of the
 * comparison rather than ignored as detail: re-picking the same Group after a re-import is
 * how a stale snapshot gets refreshed, so a Pick whose Meetings have moved is a different
 * Pick and has to be written. So is one that says an Offering the held one does not.
 */
const isSamePick = (held: GroupPick, pick: GroupPick): boolean =>
  fills(held, pick) &&
  held.groupNumber === pick.groupNumber &&
  meetingSet(held.meetings) === meetingSet(pick.meetings) &&
  // one that does not say its Offering has nothing to add to one that does (#591)
  (pick.semesters === undefined || (held.semesters !== undefined && isSameOffering(held.semesters, pick.semesters)));

/** The named Variant, or nothing when neither it nor its Timetable is there yet. */
export function variantAt(state: State, at: VariantRef): Variant | undefined {
  return variantNamed(timetableAt(state, at), at.variant, at.position);
}

/**
 * Rewrites one Variant, making the Timetable and the Variant if they are not there yet.
 *
 * Creating them is what lets a first Pick land in an empty State File, and the created
 * Variant is primary only when it is the Timetable's first: exactly one Variant of a
 * Timetable is primary (core/src/state/schema.ts), and an app that made every new one
 * primary would be writing the file that `parseStateFile` warns about.
 *
 * Exported for the other edits that live inside a Variant — the Tray's (`./tray.ts`) — so a
 * Course added to the Tray of a Semester nobody has opened makes its Variant exactly the way a
 * first Pick does.
 */
export function withVariant(
  state: State,
  at: VariantRef,
  rewrite: (variant: Variant) => Variant,
): State {
  return withTimetable(state, at, (timetable) => {
    const held = variantNamed(timetable, at.variant, at.position);
    const variant: Variant = held ?? {
      name: at.variant,
      primary: timetable.variants.length === 0,
      picks: [],
      tray: [],
    };

    const rewritten = rewrite(variant);
    if (rewritten === variant) return timetable;

    const variants =
      held === undefined
        ? [...timetable.variants, rewritten]
        : timetable.variants.map((existing) => (existing === held ? rewritten : existing));
    return { ...timetable, variants };
  });
}

const inVariant = (
  state: State,
  at: VariantRef,
  rewrite: (picks: GroupPick[]) => GroupPick[],
): State => withVariant(state, at, (variant) => ({ ...variant, picks: rewrite(variant.picks) }));

/**
 * Records a Pick: one Group chosen for one Lesson Type of an Offering, which it names, carrying the
 * snapshot of that Group's Meetings the caller took. The snapshot is required rather than
 * an optimisation — it is compared with the Catalog to show "changed since picked"
 * (`./pickChanges.ts`) — and nothing here reads or reconstructs it.
 *
 * A Pick already filling the slot is replaced where it stood, so re-picking a Lesson Type
 * does not shuffle the Variant. A file that somehow holds two Picks for one slot — hand
 * edited, and reported by `parseStateFile` as `pick-not-unique` — comes back with one.
 */
export function recordPick(state: State, at: VariantRef, pick: GroupPick): State {
  // Already exactly there, and once: nothing to record. The same State comes back, so a
  // caller that saves what changed writes nothing — a save moves the Workspace change
  // count, reloads every open page and would leave an undo entry that undoes nothing.
  // A slot holding two Picks is not "already there": recording is what collapses them.
  const held = variantAt(state, at)?.picks.filter((existing) => fills(existing, pick)) ?? [];
  if (held.length === 1 && isSamePick(held[0]!, pick)) return state;

  return inVariant(state, at, (picks) => {
    const held = picks.findIndex((existing) => fills(existing, pick));
    if (held === -1) return [...picks, pick];

    return picks
      .map((existing, index) => (index === held ? pick : existing))
      .filter((existing, index) => index === held || !fills(existing, pick));
  });
}

/** Records several Picks in one edit, each as `recordPick` does: what filling in a Variant adds to it (#583). */
export const recordPicks = (state: State, at: VariantRef, picks: readonly GroupPick[]): State =>
  picks.reduce((held, pick) => recordPick(held, at, pick), state);

/**
 * Removes the Pick filling one slot. A slot nothing fills — or a Variant, Timetable or
 * State File that does not hold it — hands the same State back rather than a copy, so a
 * caller that saves what changed writes nothing at all.
 */
export function removePick(state: State, at: VariantRef, slot: PickSlot): State {
  const variant = variantAt(state, at);
  if (variant === undefined) return state;
  if (!variant.picks.some((pick) => fills(pick, slot))) return state;

  return inVariant(state, at, (picks) => picks.filter((pick) => !fills(pick, slot)));
}

/**
 * A Pick as the Clashes module reads a Group, in one Semester: its snapshot is already the
 * shape of a weekly span, so this is the whole of the translation and neither module
 * imports the other (core/src/timetable/clashes.ts).
 *
 * **The snapshot is filtered to the Semester the Variant belongs to.** A Year-long Group is
 * given in both Fall and Spring and is picked once for the year, so its snapshot carries
 * both Semesters' Meetings — and two such Groups whose *Spring* Meetings overlap are not a
 * Clash in a Fall Variant. `findMeetingClashes` compares Semesters and so would report that
 * overlap under the Fall Timetable, against a Meeting no Fall week draws.
 */
const asPickedGroup = (pick: GroupPick, semester: Semester): PickedGroup => ({
  courseNumber: pick.courseNumber,
  lessonType: pick.lessonType,
  number: pick.groupNumber,
  meetings: pick.meetings.filter((meeting) => meeting.semester === semester),
});

/**
 * A Clash as the Timetable reports it. A Clash with a Blocked Time names **the Blocked Time** —
 * the whole row, label included, and its position in the Timetable's list — and not only the
 * span the Clashes module compares (#282): "clashes with work" is what a student can act on, and
 * the position is how the screen points at the row. The Clashes module reads a Blocked Time as a
 * bare `WeeklySpan` and knows nothing of a label, so this is where the label is put back.
 */
export type TimetableClash =
  | Extract<MeetingClash, { kind: "meeting-meeting" }>
  | (Omit<Extract<MeetingClash, { kind: "meeting-blocked-time" }>, "blockedTime"> & {
      blockedTime: BlockedTime;
      blockedTimeIndex: number;
    });

/**
 * Every Clash among one Variant's Picks, and between them and that Semester's Blocked
 * Times. A Warning and never a refusal: this is what the app reports after an edit has
 * already gone through.
 */
export function clashesIn(state: State, at: VariantRef): TimetableClash[] {
  const variant = variantAt(state, at);
  if (variant === undefined) return [];

  const blockedTimes = timetableAt(state, at)?.blockedTimes ?? [];
  return findMeetingClashes(
    variant.picks.map((pick) => asPickedGroup(pick, at.semester)),
    blockedTimes,
  ).map((clash): TimetableClash => {
    if (clash.kind === "meeting-meeting") return clash;
    // `findMeetingClashes` hands back the very span it was given, so identity finds the row; a
    // content match backs it up should that ever stop being true, rather than a -1 reaching a page
    const byIdentity = blockedTimes.findIndex((row) => row === clash.blockedTime);
    const blockedTimeIndex =
      byIdentity !== -1
        ? byIdentity
        : blockedTimes.findIndex(
            (row) =>
              row.semester === clash.blockedTime.semester &&
              row.day === clash.blockedTime.day &&
              row.start === clash.blockedTime.start &&
              row.end === clash.blockedTime.end,
          );
    const row = blockedTimes[blockedTimeIndex] ?? { ...clash.blockedTime, label: "" };
    return { ...clash, blockedTime: row, blockedTimeIndex };
  });
}
