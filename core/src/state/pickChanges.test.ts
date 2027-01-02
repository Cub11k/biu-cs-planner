import { describe, expect, it } from "vitest";
import type { Meeting, Offering } from "../catalog/schema.ts";
import { clashesAtNewTimes, pickChanges, useNewTimes, variantChanges } from "./pickChanges.ts";
import { clashesIn, recordPick, type VariantRef } from "./picks.ts";
import { stateSchema, type State } from "./schema.ts";

/**
 * Comparing each Pick with the year's Catalog (#586): moved, gone, and not known.
 *
 * Fixture data is invented. The course numbers are real BIU ones; the Groups and the Meetings are
 * not, and no crawled data is committed to this repo (ADR-0006).
 */
const A = { academicYear: 2027, semester: "fall", variant: "A" } as const satisfies VariantRef;
const B = { ...A, variant: "B" } as const;

const LECTURE = "הרצאה";
const TIRGUL = "תרגיל";

const meets = (day: Meeting["day"], start: string, end: string, semester: Meeting["semester"] = "fall"): Meeting => ({
  semester,
  day,
  start,
  end,
});
const SUNDAY = meets("sunday", "10:00", "12:00");
const MONDAY = meets("monday", "14:00", "16:00");
const SPRING = meets("sunday", "10:00", "12:00", "spring");

const offering = (
  courseNumber: string,
  groups: [lessonType: string, number: string, meetings: Meeting[]][],
  semesters: Offering["semesters"] = ["fall"],
): Offering => ({
  courseNumber,
  nameHebrew: "קורס",
  credits: { known: false },
  semesters,
  groups: groups.map(([lessonType, number, meetings]) => ({ lessonType, number, lecturers: [], meetings })),
  exams: { known: false, sittings: [] },
});

/** A State with these Picks in Variant A, each with the Meetings it was picked with. */
const picked = (...picks: [courseNumber: string, lessonType: string, groupNumber: string, meetings: Meeting[]][]): State =>
  picks.reduce(
    (state, [courseNumber, lessonType, groupNumber, meetings]) =>
      recordPick(state, A, { courseNumber, lessonType, groupNumber, meetings }),
    stateSchema.parse({ schemaVersion: 1 }),
  );

const LECTURE_01 = { courseNumber: "89-110", lessonType: LECTURE, groupNumber: "01" };

describe("what the Catalog says of a Pick", () => {
  const state = picked(["89-110", LECTURE, "01", [SUNDAY, MONDAY]]);

  it("says nothing of a Group that meets as it was picked, in whatever order", () => {
    expect(pickChanges(state, A, [offering("89-110", [[LECTURE, "01", [MONDAY, SUNDAY]]])])).toEqual([]);
  });

  it("is moved when the Group is there at other times, with the old ones and the new", () => {
    const catalog = [offering("89-110", [[LECTURE, "01", [SUNDAY]]])];

    expect(pickChanges(state, A, catalog)).toEqual([
      { ...LECTURE_01, kind: "moved", before: [SUNDAY, MONDAY], after: [SUNDAY] },
    ]);
  });

  it("is gone when the Course is offered without the Group: a Lesson Type of its number is another Group", () => {
    const catalog = [offering("89-110", [[LECTURE, "02", [SUNDAY]], [TIRGUL, "01", [SUNDAY]]])];

    expect(pickChanges(state, A, catalog)).toEqual([{ ...LECTURE_01, kind: "gone" }]);
  });

  it("is gone when the Semester has no such Offering any more", () => {
    const inSpring = offering("89-110", [[LECTURE, "01", [SPRING]]], ["spring"]);

    expect(pickChanges(state, A, [])).toEqual([{ ...LECTURE_01, kind: "gone" }]);
    expect(pickChanges(state, A, [inSpring])).toEqual([{ ...LECTURE_01, kind: "gone" }]);
  });

  it("is not known with no Catalog to ask", () => {
    expect(pickChanges(state, A, undefined)).toEqual([]);
    expect(variantChanges(state, A, undefined)).toEqual([{ moved: false, gone: false }]);
  });

  it("is moved when a Year-long Group moved in the other Semester only, in both Semesters' Variants", () => {
    const moved = meets("tuesday", "08:00", "10:00", "spring");
    const catalog = [offering("89-110", [[LECTURE, "01", [SUNDAY, moved]]], ["fall", "spring"])];
    const inSpring = { ...A, semester: "spring" } as const;
    const pick = { ...LECTURE_01, meetings: [SUNDAY, SPRING] };
    const yearLong = recordPick(recordPick(picked(), A, pick), inSpring, pick);
    const change = { ...LECTURE_01, kind: "moved", before: [SUNDAY, SPRING], after: [SUNDAY, moved] };

    expect(pickChanges(yearLong, A, catalog)).toEqual([change]);
    expect(pickChanges(yearLong, inSpring, catalog)).toEqual([change]);
  });

  it("is moved when the Group has no fixed time any more", () => {
    expect(pickChanges(state, A, [offering("89-110", [[LECTURE, "01", []]])])).toMatchObject([{ kind: "moved", after: [] }]);
  });
});

describe("a Course with several Offerings in the Semester", () => {
  const yearLong = (meetings: Meeting[]) => offering("89-110", [[LECTURE, "01", meetings]], ["fall", "spring"]);
  const fallOnly = (meetings: Meeting[]) =>
    offering("89-110", [[LECTURE, "01", meetings], [TIRGUL, "05", [MONDAY]]]);

  it("says nothing while either numbers a Group alike that meets as picked", () => {
    const state = picked(["89-110", LECTURE, "01", [SUNDAY]]);

    expect(pickChanges(state, A, [yearLong([MONDAY, SPRING]), fallOnly([SUNDAY])])).toEqual([]);
  });

  it("takes the new times of the one given in the Semesters the Pick meets in", () => {
    const state = picked(["89-110", LECTURE, "01", [SUNDAY]]);

    expect(pickChanges(state, A, [yearLong([SUNDAY, SPRING]), fallOnly([MONDAY])])).toMatchObject([
      { kind: "moved", after: [MONDAY] },
    ]);
  });

  it("then of the one the Course's other Picks belong to", () => {
    const state = picked(["89-110", LECTURE, "01", [SUNDAY]], ["89-110", TIRGUL, "05", [MONDAY]]);
    const other = offering("89-110", [[LECTURE, "01", [meets("thursday", "08:00", "10:00")]]]);

    expect(pickChanges(state, A, [other, fallOnly([MONDAY])])).toMatchObject([{ kind: "moved", after: [MONDAY] }]);
  });

  it("is gone only when none of them has the Group", () => {
    const state = picked(["89-110", LECTURE, "01", [SUNDAY]], ["89-110", TIRGUL, "09", [MONDAY]]);

    expect(pickChanges(state, A, [yearLong([SUNDAY, SPRING]), fallOnly([SUNDAY])])).toEqual([
      { courseNumber: "89-110", lessonType: TIRGUL, groupNumber: "09", kind: "gone" },
    ]);
  });
});

/** #591: a Year-long Offering listed first and a Fall one, which both number a lecture 01. */
describe("a Pick of one of two Offerings that number a Group alike", () => {
  const TUESDAY = meets("tuesday", "08:00", "10:00");
  const yearLong = offering("89-110", [[LECTURE, "01", [TUESDAY, SPRING]], [TIRGUL, "01", [MONDAY]]], ["fall", "spring"]);
  const fall = (...groups: Parameters<typeof offering>[1]) => offering("89-110", groups);
  const pick = { ...LECTURE_01, meetings: [SUNDAY] };
  const says = recordPick(picked(), A, { ...pick, semesters: ["fall"] });
  const silent = recordPick(picked(), A, pick);
  const moved = (after: Meeting[]) => [{ ...LECTURE_01, kind: "moved", before: [SUNDAY], after }];

  it.each([
    ["says nothing of it while it is unchanged", fall([LECTURE, "01", [SUNDAY]]), [], []],
    ["has it moved with its own Offering's times", fall([LECTURE, "01", [MONDAY]]), moved([MONDAY]), moved([MONDAY])],
    [
      "has it gone with its own Group, and moved only when it does not say its Offering",
      fall([LECTURE, "02", [SUNDAY]]),
      [{ ...LECTURE_01, kind: "gone" }],
      moved([TUESDAY, SPRING]),
    ],
  ] as const)("%s", (_what, now, ofOneThatSays, ofOneThatDoesNot) => {
    expect(pickChanges(says, A, [yearLong, now])).toEqual(ofOneThatSays);
    expect(pickChanges(silent, A, [yearLong, now])).toEqual(ofOneThatDoesNot);
  });

  it("is moved though the other Offering's Group meets exactly as it was picked", () => {
    const same = offering("89-110", [[LECTURE, "01", [SUNDAY]]], ["fall", "spring"]);
    const now = fall([LECTURE, "01", [MONDAY]]);

    expect(pickChanges(says, A, [same, now])).toEqual(moved([MONDAY]));
    expect(pickChanges(silent, A, [same, now])).toEqual([]);
  });

  it("leaves one that is gone as it is, and never takes the other Offering's times", () => {
    expect(useNewTimes(says, A, [yearLong, fall([LECTURE, "02", [SUNDAY]])])).toBe(says);
  });

  it("is compared with the Offering as it is now when that moved to other Semesters (ADR-0011)", () => {
    // given Year-long from now on, and no longer in Fall by itself
    expect(pickChanges(says, A, [yearLong])).toEqual(moved([TUESDAY, SPRING]));
    const next = useNewTimes(says, A, [yearLong]);
    expect(next.timetables[0]!.variants[0]!.picks).toEqual([
      { ...LECTURE_01, semesters: ["fall", "spring"], meetings: [TUESDAY, SPRING] },
    ]);

    // and gone when it is no longer given in this Semester at all
    const inSpring = offering("89-110", [[LECTURE, "01", [SPRING]]], ["spring"]);
    expect(pickChanges(says, A, [inSpring])).toEqual([{ ...LECTURE_01, kind: "gone" }]);
  });

  it("says its Offering once its new times are used", () => {
    const next = useNewTimes(silent, A, [yearLong, fall([LECTURE, "01", [MONDAY]])]);

    expect(next.timetables[0]!.variants[0]!.picks).toEqual([{ ...LECTURE_01, semesters: ["fall"], meetings: [MONDAY] }]);
  });
});

it("says of each Variant of the Semester, by its place, whether it holds a moved or a gone Pick", () => {
  let state = picked(["89-110", LECTURE, "01", [SUNDAY]]);
  state = recordPick(state, B, { ...LECTURE_01, groupNumber: "07", meetings: [SUNDAY] });
  state = recordPick(state, { ...A, variant: "C" }, { ...LECTURE_01, meetings: [MONDAY] });

  expect(variantChanges(state, A, [offering("89-110", [[LECTURE, "01", [MONDAY]]])])).toEqual([
    { moved: true, gone: false },
    { moved: false, gone: true },
    { moved: false, gone: false },
  ]);
  expect(variantChanges(state, { ...A, semester: "summer" }, [])).toEqual([]);
});

describe("using the new times", () => {
  /** A lecture and a tirgul that Clash as picked, and another Course's lecture on Monday. */
  const state = picked(
    ["89-110", LECTURE, "01", [SUNDAY]],
    ["89-110", TIRGUL, "02", [SUNDAY]],
    ["89-210", LECTURE, "01", [MONDAY]],
  );
  const WEDNESDAY = meets("wednesday", "10:00", "12:00");
  const catalog = [
    offering("89-110", [[LECTURE, "01", [MONDAY]], [TIRGUL, "02", [WEDNESDAY]]]),
    offering("89-210", [[LECTURE, "01", [MONDAY]]]),
  ];
  const meetings = (of: State) => of.timetables[0]!.variants[0]!.picks.map((pick) => pick.meetings);

  it("records one Pick again with the Catalog's Meetings, where it stood", () => {
    const next = useNewTimes(state, A, catalog, { courseNumber: "89-110", lessonType: LECTURE });

    expect(meetings(next)).toEqual([[MONDAY], [SUNDAY], [MONDAY]]);
    expect(pickChanges(next, A, catalog)).toMatchObject([{ lessonType: TIRGUL }]);
    // the Clash it was in is over, and the one at its new times is there
    expect(clashesIn(state, A)).toMatchObject([{ second: { group: { lessonType: TIRGUL } } }]);
    expect(clashesIn(next, A)).toMatchObject([{ second: { group: { courseNumber: "89-210" } } }]);
  });

  it("records every moved Pick of the Variant, and no other Variant's", () => {
    const both = recordPick(state, B, { ...LECTURE_01, meetings: [SUNDAY] });
    const next = useNewTimes(both, A, catalog);

    expect(meetings(next)).toEqual([[MONDAY], [WEDNESDAY], [MONDAY]]);
    expect(pickChanges(next, B, catalog)).toHaveLength(1);
  });

  it("hands the same State back with nothing moved, a Group gone, or no Catalog", () => {
    expect(useNewTimes(state, A, catalog, { courseNumber: "89-210", lessonType: LECTURE })).toBe(state);
    expect(useNewTimes(state, A, [])).toBe(state);
    expect(useNewTimes(state, A, undefined)).toBe(state);
    expect(useNewTimes(state, { ...A, variant: "Z" }, catalog)).toBe(state);
  });

  it("says what a moved Pick would Clash with at its new times, and no other Clash", () => {
    const [lecture, tirgul] = pickChanges(state, A, catalog);

    expect(clashesAtNewTimes(state, A, catalog, lecture!)).toMatchObject([
      { kind: "meeting-meeting", first: { group: { lessonType: LECTURE } }, second: { group: { courseNumber: "89-210" } } },
    ]);
    expect(clashesAtNewTimes(state, A, catalog, tirgul!)).toEqual([]);
  });
});
