import { expect, it } from "vitest";
import { recordPick } from "../state/picks.ts";
import { stateSchema, type Attempt, type GroupPick, type State } from "../state/schema.ts";
import { addToTray } from "../state/tray.ts";
import { createVariant } from "../state/variants.ts";
import {
  applyPlanDiff,
  findPlanDiff,
  isActionable,
  planDiffs,
  planDiffsDigest,
  type PlanDiff,
  type PlanDiffContext,
  type PlanDiffOffering,
} from "./diffs.ts";

/**
 * Plan Diffs (#295): the divergences between one Variant and the Plan's planned Attempts in its
 * Semester, read against this year's Catalog, and the "apply to Plan" edit each actionable one has.
 * Then "mark registered" with and without "apply all" (#297).
 *
 * Fixture data is invented. 89-110, 89-210, 89-230 and 89-385 are real BIU course numbers; which
 * Semester each is given in here is not, and no crawled data is committed to this repo (ADR-0006).
 */
const FALL = { academicYear: 2027, semester: "fall", variant: "A" } as const;
const SPRING = { ...FALL, semester: "spring" } as const;

const empty = (): State => stateSchema.parse({ schemaVersion: 1 });

const pick = (courseNumber: string): GroupPick => ({
  courseNumber,
  lessonType: "הרצאה",
  groupNumber: "01",
  meetings: [{ semester: "fall", day: "sunday", start: "10:00", end: "12:00" }],
});

type Planned = Partial<Attempt> & Pick<Attempt, "courseNumber">;

/** The State with these Attempts, each named `a<n>` and planned in Fall 2027 unless it says otherwise. */
const withAttempts = (state: State, attempts: Planned[]): State => ({
  ...state,
  attempts: attempts.map((attempt, index) => ({
    id: `a${index + 1}`,
    academicYear: 2027,
    semester: "fall",
    status: "planned",
    ...attempt,
  })),
});

const offering = (courseNumber: string, ...semesters: PlanDiffOffering["semesters"]): PlanDiffOffering => ({
  courseNumber,
  semesters,
});

/** 89-110 and 89-210 in Fall, 89-230 in Spring, 89-385 Year-long. */
const CATALOG: PlanDiffContext = {
  offerings: [
    offering("89-110", "fall"),
    offering("89-210", "fall"),
    offering("89-230", "spring"),
    offering("89-385", "fall", "spring"),
  ],
};

let ids = 0;
const newId = () => `new-${++ids}`;

it("offers to add a Course the Variant holds and the Plan does not", () => {
  const state = recordPick(withAttempts(empty(), [{ courseNumber: "89-110" }]), FALL, pick("89-210"));

  expect(planDiffs(state, FALL, CATALOG)).toEqual([
    // 89-110, planned and not in the Variant, is the other direction; the Plan's side is listed first
    { kind: "drop", courseNumber: "89-110", academicYear: 2027, semester: "fall", attemptIds: ["a1"] },
    { kind: "add", courseNumber: "89-210", academicYear: 2027, semester: "fall", semesters: ["fall"] },
  ]);
});

it("counts a Course added to the Tray as in the Variant, as much as a picked one", () => {
  const state = addToTray(withAttempts(empty(), [{ courseNumber: "89-110" }]), FALL, "89-110");

  expect(planDiffs(state, FALL, CATALOG)).toEqual([]);
});

it("offers to drop a planned Attempt the Variant does not hold", () => {
  const state = createVariant(withAttempts(empty(), [{ courseNumber: "89-210" }]), FALL);

  expect(planDiffs(state, FALL, CATALOG)).toEqual([
    { kind: "drop", courseNumber: "89-210", academicYear: 2027, semester: "fall", attemptIds: ["a1"] },
  ]);
});

it("offers to move a planned Course this year's Catalog has in the other Semester", () => {
  const state = withAttempts(empty(), [{ courseNumber: "89-230" }]);

  expect(planDiffs(state, FALL, CATALOG)).toEqual([
    { kind: "move", courseNumber: "89-230", academicYear: 2027, semester: "fall", to: "spring", attemptIds: ["a1"] },
  ]);
});

it("moves rather than drops, even when the Variant holds the Course", () => {
  const state = addToTray(withAttempts(empty(), [{ courseNumber: "89-230" }]), FALL, "89-230");

  expect(planDiffs(state, FALL, CATALOG).map((diff) => diff.kind)).toEqual(["move"]);
});

it("reports a planned Course not in this year's Catalog at all, with nothing to apply", () => {
  const state = addToTray(withAttempts(empty(), [{ courseNumber: "89-999" }]), FALL, "89-999");
  const diffs = planDiffs(state, FALL, CATALOG);

  expect(diffs).toEqual([
    { kind: "not-offered", courseNumber: "89-999", academicYear: 2027, semester: "fall", attemptIds: ["a1"] },
  ]);
  expect(diffs.filter(isActionable)).toEqual([]);
  expect(applyPlanDiff(state, diffs[0]!, newId)).toBe(state);
});

it("never offers to add a Course the Catalog does not give in the Semester", () => {
  const state = recordPick(
    addToTray(withAttempts(empty(), [{ courseNumber: "89-110" }]), FALL, "89-110"),
    FALL,
    pick("89-230"),
  );

  expect(planDiffs(addToTray(state, FALL, "89-999"), FALL, CATALOG)).toEqual([]);
  // without a Catalog nothing says it is not given here, and it is an add
  expect(planDiffs(state, FALL, { offerings: undefined }).map((d) => [d.kind, d.courseNumber])).toEqual([
    ["add", "89-230"],
  ]);
});

it("reads an Offering that lists no Semester as not offered, never as a move to nowhere", () => {
  const state = withAttempts(empty(), [{ courseNumber: "89-110" }]);

  expect(planDiffs(state, FALL, { offerings: [offering("89-110")] }).map((d) => d.kind)).toEqual(["not-offered"]);
});

it("reports only adds and drops without a Catalog, since nothing can say what is offered", () => {
  const state = recordPick(
    withAttempts(empty(), [{ courseNumber: "89-230" }, { courseNumber: "89-999" }]),
    FALL,
    pick("89-210"),
  );

  expect(planDiffs(state, FALL, { offerings: undefined }).map((diff) => [diff.kind, diff.courseNumber])).toEqual([
    ["drop", "89-230"],
    ["drop", "89-999"],
    ["add", "89-210"],
  ]);
});

it("produces no Plan Diffs at all for a student with no planned Attempt in the year", () => {
  const history = withAttempts(empty(), [
    { courseNumber: "89-110", status: "passed" },
    { courseNumber: "89-230", status: "registered" },
    // planned, but in another Academic Year
    { courseNumber: "89-210", academicYear: 2028 },
  ]);
  const state = recordPick(addToTray(history, FALL, "89-999"), FALL, pick("89-385"));

  expect(planDiffs(state, FALL, CATALOG)).toEqual([]);
});

it("never diffs an Attempt that is history: registered, passed or anything else but planned", () => {
  const state = createVariant(
    withAttempts(empty(), [
      { courseNumber: "89-210" },
      { courseNumber: "89-110", status: "registered" },
      { courseNumber: "89-230", status: "failed" },
      { courseNumber: "89-999", status: "passed" },
    ]),
    FALL,
  );

  expect(planDiffs(state, FALL, CATALOG).map((diff) => diff.courseNumber)).toEqual(["89-210"]);
});

it("does not offer to add a Course the Plan already holds in the Semester under another status", () => {
  const state = recordPick(
    withAttempts(empty(), [{ courseNumber: "89-210" }, { courseNumber: "89-110", status: "registered" }]),
    FALL,
    pick("89-110"),
  );

  expect(planDiffs(state, FALL, CATALOG).map((diff) => [diff.kind, diff.courseNumber])).toEqual([
    ["drop", "89-210"],
  ]);
});

it("treats Courses an Equivalence makes one as the same Course on both sides", () => {
  // the Plan has the old number, the Catalog and the Variant the new one
  const state = recordPick(withAttempts(empty(), [{ courseNumber: "89-100" }]), FALL, pick("89-110"));
  const context = { ...CATALOG, equivalences: [{ from: "89-100", to: "89-110" }] };

  expect(planDiffs(state, FALL, context)).toEqual([]);
  // and without it, the two numbers are two Courses
  expect(planDiffs(state, FALL, CATALOG).map((diff) => diff.kind)).toEqual(["not-offered", "add"]);
});

it("follows an Equivalence chain, and reads a loop as one Course", () => {
  const state = recordPick(withAttempts(empty(), [{ courseNumber: "89-001" }]), FALL, pick("89-003"));
  const chain = { offerings: undefined, equivalences: [{ from: "89-001", to: "89-002" }, { from: "89-002", to: "89-003" }] };
  const loop = { offerings: undefined, equivalences: [{ from: "89-001", to: "89-003" }, { from: "89-003", to: "89-001" }] };

  expect(planDiffs(state, FALL, chain)).toEqual([]);
  expect(planDiffs(state, FALL, loop)).toEqual([]);
});

it("adds both halves of a Year-long Course, and only the half the Plan lacks", () => {
  const state = recordPick(withAttempts(empty(), [{ courseNumber: "89-110" }]), FALL, pick("89-385"));
  const both = planDiffs(addToTray(state, FALL, "89-110"), FALL, CATALOG);

  expect(both).toEqual([
    { kind: "add", courseNumber: "89-385", academicYear: 2027, semester: "fall", semesters: ["fall", "spring"] },
  ]);

  const springHalf = withAttempts(empty(), [{ courseNumber: "89-385", semester: "spring" }]);
  expect(planDiffs(recordPick(springHalf, FALL, pick("89-385")), FALL, CATALOG)).toEqual([
    { kind: "add", courseNumber: "89-385", academicYear: 2027, semester: "fall", semesters: ["fall"] },
  ]);
});

it("drops a Year-long Course as one unit, both planned halves, from either Semester", () => {
  const state = withAttempts(empty(), [
    { courseNumber: "89-385", semester: "fall" },
    { courseNumber: "89-385", semester: "spring" },
  ]);

  expect(planDiffs(createVariant(state, FALL), FALL, CATALOG)).toEqual([
    { kind: "drop", courseNumber: "89-385", academicYear: 2027, semester: "fall", attemptIds: ["a1", "a2"] },
  ]);
  expect(planDiffs(createVariant(state, SPRING), SPRING, CATALOG)).toEqual([
    { kind: "drop", courseNumber: "89-385", academicYear: 2027, semester: "spring", attemptIds: ["a2", "a1"] },
  ]);
});

it("never drops a Year-long Course a Variant of its other half holds, so the two weeks agree", () => {
  const state = withAttempts(empty(), [
    { courseNumber: "89-385", semester: "fall" },
    { courseNumber: "89-385", semester: "spring" },
  ]);
  const fallHolds = recordPick(state, FALL, pick("89-385"));

  // the Spring week, not built yet, does not offer to take away what the Fall week holds
  expect(planDiffs(createVariant(fallHolds, SPRING), SPRING, CATALOG)).toEqual([]);
  // and a Course that is not Year-long is still a drop there
  const single = recordPick(withAttempts(empty(), [{ courseNumber: "89-230", semester: "spring" }]), FALL, pick("89-230"));
  expect(planDiffs(createVariant(single, SPRING), SPRING, CATALOG).map((d) => d.kind)).toEqual(["drop"]);
});

it("never reports a Year-long half as offered elsewhere: the Course is given in both its Semesters", () => {
  const state = withAttempts(empty(), [
    { courseNumber: "89-385", semester: "fall" },
    { courseNumber: "89-385", semester: "spring" },
  ]);

  expect(planDiffs(recordPick(state, SPRING, pick("89-385")), SPRING, CATALOG)).toEqual([]);
});

it("takes a Year-long Course from the Offering Pattern when there is no Catalog to say", () => {
  const state = recordPick(withAttempts(empty(), [{ courseNumber: "89-110" }]), FALL, pick("89-385"));

  expect(planDiffs(addToTray(state, FALL, "89-110"), FALL, { offerings: undefined, yearLong: ["89-385"] })).toEqual([
    { kind: "add", courseNumber: "89-385", academicYear: 2027, semester: "fall", semesters: ["fall", "spring"] },
  ]);
});

it("finds a Plan Diff by its kind and its Course, and finds nothing once it is gone", () => {
  const state = withAttempts(empty(), [{ courseNumber: "89-230" }]);
  const diffs = planDiffs(state, FALL, CATALOG);

  expect(findPlanDiff(diffs, { kind: "move", courseNumber: "89-230" })).toBe(diffs[0]);
  expect(findPlanDiff(diffs, { kind: "drop", courseNumber: "89-230" })).toBeUndefined();
  expect(findPlanDiff(diffs, { kind: "move", courseNumber: "89-110" })).toBeUndefined();
});

/** Everything in a State but its Attempts, which an apply must leave exactly as it was. */
const allButAttempts = ({ attempts: _attempts, ...rest }: State) => rest;

it("applies an add as planned Attempts in the Variant's Semester, and touches nothing else", () => {
  const before = recordPick(withAttempts(empty(), [{ courseNumber: "89-110" }]), FALL, pick("89-385"));
  const diff = planDiffs(before, FALL, CATALOG).find((d) => d.kind === "add")!;
  ids = 0;

  const after = applyPlanDiff(before, diff, newId);

  expect(after.attempts).toEqual([
    ...before.attempts,
    { id: "new-1", courseNumber: "89-385", academicYear: 2027, semester: "fall", status: "planned" },
    { id: "new-2", courseNumber: "89-385", academicYear: 2027, semester: "spring", status: "planned" },
  ]);
  expect(allButAttempts(after)).toEqual(allButAttempts(before));
  expect(planDiffs(after, FALL, CATALOG).find((d) => d.kind === "add")).toBeUndefined();
});

it("applies a drop by removing the Attempts it names, and touches nothing else", () => {
  const before = addToTray(
    withAttempts(empty(), [
      { courseNumber: "89-385", semester: "spring" },
      { courseNumber: "89-210" },
      { courseNumber: "89-385" },
      { courseNumber: "89-210", status: "passed", academicYear: 2026 },
    ]),
    FALL,
    "89-210",
  );
  const diff = planDiffs(before, FALL, CATALOG)[0]!;

  const after = applyPlanDiff(before, diff, newId);

  expect(after.attempts.map((attempt) => attempt.id)).toEqual(["a2", "a4"]);
  expect(allButAttempts(after)).toEqual(allButAttempts(before));
});

it("applies a move by moving the Attempt to the Semester it names, and touches nothing else", () => {
  const before = addToTray(withAttempts(empty(), [{ courseNumber: "89-230", grade: undefined }]), FALL, "89-230");
  const diff = planDiffs(before, FALL, CATALOG)[0]!;

  const after = applyPlanDiff(before, diff, newId);

  expect(after.attempts).toEqual([
    { id: "a1", courseNumber: "89-230", academicYear: 2027, semester: "spring", status: "planned", grade: undefined },
  ]);
  expect(allButAttempts(after)).toEqual(allButAttempts(before));
  expect(planDiffs(after, FALL, CATALOG)).toEqual([]);
});

/* #355: no apply leaves a Course planned twice in one Academic Year. */

/** 89-220 is given in Fall and again in Spring, as two Offerings: not Year-long, and either Semester will do. */
const TWICE: PlanDiffContext = {
  offerings: [...CATALOG.offerings!, offering("89-220", "fall"), offering("89-220", "spring")],
};

it("offers to move a Course planned in another Semester here, rather than adding it a second time", () => {
  const state = addToTray(withAttempts(empty(), [{ courseNumber: "89-220", semester: "spring" }]), FALL, "89-220");

  expect(planDiffs(state, FALL, TWICE)).toEqual([
    { kind: "move-here", courseNumber: "89-220", academicYear: 2027, semester: "fall", from: "spring", attemptIds: ["a1"] },
  ]);
});

it("moves a Course here from the summer as well, and only planned Attempts", () => {
  const summer = addToTray(withAttempts(empty(), [{ courseNumber: "89-210", semester: "summer" }]), FALL, "89-210");
  const passed = addToTray(
    withAttempts(empty(), [{ courseNumber: "89-110" }, { courseNumber: "89-210", semester: "summer", status: "failed" }]),
    FALL,
    "89-110",
  );

  expect(planDiffs(summer, FALL, CATALOG).map((d) => [d.kind, d.courseNumber])).toEqual([["move-here", "89-210"]]);
  // an Attempt that is history is never moved: a Course failed in the summer is added again
  expect(planDiffs(addToTray(passed, FALL, "89-210"), FALL, CATALOG).map((d) => [d.kind, d.courseNumber])).toEqual([
    ["add", "89-210"],
  ]);
});

it("applies a move-here by moving the Attempt into the Variant's Semester, and touches nothing else", () => {
  const before = addToTray(withAttempts(empty(), [{ courseNumber: "89-220", semester: "spring" }]), FALL, "89-220");
  const diff = planDiffs(before, FALL, TWICE)[0]!;

  const after = applyPlanDiff(before, diff, newId);

  expect(after.attempts).toEqual([
    { id: "a1", courseNumber: "89-220", academicYear: 2027, semester: "fall", status: "planned" },
  ]);
  expect(allButAttempts(after)).toEqual(allButAttempts(before));
  expect(planDiffs(after, FALL, TWICE)).toEqual([]);
});

it("reports a move whose target Semester already holds the Course, with nothing to apply", () => {
  const twice = withAttempts(empty(), [{ courseNumber: "89-230" }, { courseNumber: "89-230", semester: "spring" }]);
  const registered = withAttempts(empty(), [
    { courseNumber: "89-230" },
    { courseNumber: "89-230", semester: "spring", status: "registered" },
  ]);

  for (const state of [twice, registered]) {
    const diffs = planDiffs(state, FALL, CATALOG);
    expect(diffs).toEqual([
      {
        kind: "move",
        courseNumber: "89-230",
        academicYear: 2027,
        semester: "fall",
        to: "spring",
        attemptIds: ["a1"],
        targetHolds: true,
      },
    ]);
    expect(diffs.filter(isActionable)).toEqual([]);
    expect(applyPlanDiff(state, diffs[0]!, newId)).toBe(state);
  }
});

it("never offers to drop a Course another Semester's primary Variant holds: it says where it is being scheduled", () => {
  // 89-220 planned in Fall; Fall's Variant holds something else, Spring's primary Variant holds 89-220
  const fall = addToTray(withAttempts(empty(), [{ courseNumber: "89-220" }]), FALL, "89-110");
  const both = addToTray(fall, SPRING, "89-220");
  const plain = { kind: "drop", courseNumber: "89-220", academicYear: 2027, semester: "fall", attemptIds: ["a1"] };

  // Spring offers to move it there; Fall offers nothing that contradicts it, only a note
  expect(planDiffs(both, SPRING, TWICE)).toEqual([
    { kind: "move-here", courseNumber: "89-220", academicYear: 2027, semester: "spring", from: "fall", attemptIds: ["a1"] },
  ]);
  const notes = planDiffs(both, FALL, TWICE).filter((diff) => diff.courseNumber === "89-220");
  expect(notes).toEqual([{ ...plain, scheduledIn: "spring" }]);
  expect(notes.filter(isActionable)).toEqual([]);
  // ADR-0008: nothing applies on its own, and this one has nothing to apply at all
  expect(applyPlanDiff(both, notes[0]!, newId)).toBe(both);
  expect(planDiffsDigest(notes)).not.toBe(planDiffsDigest([plain as PlanDiff]));

  // only the primary Variant counts: a Spring Variant the student is merely trying out leaves the drop
  const tryingOut = addToTray(createVariant(addToTray(fall, SPRING, "89-230"), { ...SPRING, variant: "B" }), { ...SPRING, variant: "B" }, "89-220");
  expect(planDiffs(tryingOut, FALL, TWICE).filter((diff) => diff.courseNumber === "89-220")).toEqual([plain]);

  // planned in Spring as well, the Course is a double: Spring offers nothing, and Fall's drop is what removes it
  const double = { ...both, attempts: [...both.attempts, { id: "a2", courseNumber: "89-220", academicYear: 2027, semester: "spring" as const, status: "planned" as const }] };
  expect(planDiffs(double, SPRING, TWICE)).toEqual([]);
  expect(planDiffs(double, FALL, TWICE).filter((diff) => diff.courseNumber === "89-220")).toEqual([plain]);

  // a hand-edited file that marks no Spring Variant primary is read by its first, as the Spring read shows it
  const unmarked = { ...both, timetables: both.timetables.map((t) => ({ ...t, variants: t.variants.map((v) => ({ ...v, primary: false })) })) };
  expect(planDiffs(unmarked, FALL, TWICE).filter((diff) => diff.courseNumber === "89-220")).toEqual([{ ...plain, scheduledIn: "spring" }]);
});

/** How many planned Attempts of each Course the Academic Year holds, by course number. */
const plannedCounts = (state: State): Map<string, number> =>
  state.attempts
    .filter((attempt) => attempt.status === "planned" && attempt.academicYear === 2027)
    .reduce((counts, attempt) => counts.set(attempt.courseNumber, (counts.get(attempt.courseNumber) ?? 0) + 1), new Map());

it("never leaves a Course planned twice in one Academic Year, whichever Plan Diff is applied", () => {
  // every arrangement of one Course between the Plan's Semesters and a Fall or a summer Variant, for a Course
  // given in Fall only, in Spring only, in both as two Offerings, and Year-long
  const courses = ["89-110", "89-230", "89-220", "89-385"];
  const placements: Attempt["semester"][][] = [[], ["fall"], ["spring"], ["summer"], ["fall", "spring"]];
  let applied = 0;

  for (const courseNumber of courses) {
    for (const semesters of placements) {
      for (const held of [false, true]) {
        for (const [context, at] of [TWICE, { offerings: undefined, yearLong: ["89-385"] }].flatMap(
          (context) => [[context, FALL], [context, SUMMER]] as const,
        )) {
          const attempts: Planned[] = [{ courseNumber: "89-999", semester: "spring" }];
          attempts.push(...semesters.map((semester) => ({ courseNumber, semester })));
          const base = createVariant(withAttempts(empty(), attempts), at);
          const state = held ? addToTray(base, at, courseNumber) : base;
          // a Year-long Course is planned once per half, so its unit is the pair
          const limit = (n: string) => (n === "89-385" ? 2 : 1);
          const already = plannedCounts(state);

          for (const diff of planDiffs(state, at, context).filter(isActionable)) {
            const after = applyPlanDiff(state, diff, newId);
            applied += 1;
            // a Year-long Course planned in a half is planned in both, never split
            const halves = after.attempts.filter(
              (a) => a.courseNumber === "89-385" && a.status === "planned" && a.semester !== "summer",
            );
            if (courseNumber === "89-385" && halves.length > 0) {
              expect(new Set(halves.map((a) => a.semester)).size, `${diff.kind} split 89-385`).toBe(2);
            }
            for (const [course, count] of plannedCounts(after)) {
              expect(count, `${diff.kind} ${courseNumber} from [${semesters.join(",")}]`).toBeLessThanOrEqual(
                Math.max(limit(course), already.get(course) ?? 0),
              );
            }
          }
        }
      }
    }
  }
  expect(applied).toBeGreaterThan(20);
});

it("digests a list of Plan Diffs so that any change to it, and only a change, changes the digest", () => {
  const state = recordPick(withAttempts(empty(), [{ courseNumber: "89-230" }]), FALL, pick("89-210"));
  const diffs = planDiffs(state, FALL, CATALOG);

  expect(planDiffsDigest(planDiffs(state, FALL, CATALOG))).toBe(planDiffsDigest(diffs));
  // a Catalog that now gives 89-230 in Fall: no move any more
  const moved = planDiffs(state, FALL, { offerings: [...CATALOG.offerings!, offering("89-230", "fall")] });
  expect(planDiffsDigest(moved)).not.toBe(planDiffsDigest(diffs));
  // a Year-long Course whose halves changed is a different add, though its kind and Course are the same
  const yearLong = recordPick(withAttempts(empty(), [{ courseNumber: "89-110" }]), FALL, pick("89-385"));
  expect(planDiffsDigest(planDiffs(yearLong, FALL, CATALOG))).not.toBe(
    planDiffsDigest(planDiffs(yearLong, FALL, { offerings: [...CATALOG.offerings!.slice(0, 3), offering("89-385", "fall")] })),
  );
  expect(planDiffsDigest([])).toBe(planDiffsDigest([]));
});

/* Review of #358: a Year-long Course stays one unit when it is moved here. */

const SUMMER = { ...FALL, semester: "summer" } as const;

it("offers nothing to apply in the summer for a Course the Plan holds as a Year-long unit", () => {
  const state = addToTray(
    withAttempts(empty(), [{ courseNumber: "89-385" }, { courseNumber: "89-385", semester: "spring" }]),
    SUMMER,
    "89-385",
  );
  const summerToo: PlanDiffContext = { offerings: [...CATALOG.offerings!, offering("89-385", "summer")] };

  // moving one half here would leave two one-Semester plans of one Course
  for (const context of [summerToo, { offerings: undefined, yearLong: ["89-385"] }]) {
    expect(planDiffs(state, SUMMER, context).filter(isActionable)).toEqual([]);
  }
});

it("moves a Year-long Course here from the summer with the half it lacks, so it stays one unit", () => {
  const before = addToTray(withAttempts(empty(), [{ courseNumber: "89-385", semester: "summer" }]), FALL, "89-385");
  const diffs = planDiffs(before, FALL, CATALOG);
  ids = 0;

  expect(diffs).toEqual([
    {
      kind: "move-here",
      courseNumber: "89-385",
      academicYear: 2027,
      semester: "fall",
      from: "summer",
      attemptIds: ["a1"],
      alsoAdds: ["spring"],
    },
  ]);
  expect(applyPlanDiff(before, diffs[0]!, newId).attempts).toEqual([
    { id: "a1", courseNumber: "89-385", academicYear: 2027, semester: "fall", status: "planned" },
    { id: "new-1", courseNumber: "89-385", academicYear: 2027, semester: "spring", status: "planned" },
  ]);
});

it("moves a Year-long Course planned in the summer into one half with the other half, so it stays one unit", () => {
  const before = withAttempts(empty(), [{ courseNumber: "89-385", semester: "summer" }]);
  const diff = planDiffs(before, SUMMER, CATALOG)[0]!;
  ids = 0;

  expect(diff).toEqual({
    kind: "move",
    courseNumber: "89-385",
    academicYear: 2027,
    semester: "summer",
    to: "fall",
    attemptIds: ["a1"],
    alsoAdds: ["spring"],
  });
  expect(applyPlanDiff(before, diff, newId).attempts.map((a) => [a.id, a.semester])).toEqual([
    ["a1", "fall"],
    ["new-1", "spring"],
  ]);
});
