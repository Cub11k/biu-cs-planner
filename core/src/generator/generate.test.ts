import { describe, expect, it } from "vitest";
import type { Day, Group, Meeting } from "../catalog/schema.ts";
import { findMeetingClashes } from "../timetable/clashes.ts";
import { generateCandidates, generatorPrioritySchema, type GeneratorCourse, type GeneratorInput } from "./generate.ts";

/** Fixture data is invented (ADR-0006). */
const meeting = (day: Day, start: string, end: string, semester: Meeting["semester"] = "fall"): Meeting => ({
  semester,
  day,
  start,
  end,
});
const group = (number: string, ...meetings: Meeting[]): Group => ({
  number,
  lessonType: "lecture",
  lecturers: [],
  meetings,
});
const tirgul = (number: string, ...meetings: Meeting[]): Group => ({
  ...group(number, ...meetings),
  lessonType: "tirgul",
});
const offered = (courseNumber: string, semesters: Meeting["semester"][], ...groups: Group[]) => ({
  courseNumber,
  semesters,
  groups,
});
const course = (courseNumber: string, ...groups: Group[]): GeneratorCourse => ({
  courseNumber,
  offerings: [offered(courseNumber, ["fall"], ...groups)],
  picks: [],
});

const run = (courses: GeneratorCourse[], over: Partial<GeneratorInput> = {}) =>
  generateCandidates({
    semester: "fall",
    courses,
    blockedTimes: [],
    limits: { maxIterations: 10_000, maxMillis: 1_000, now: () => 0 },
    ...over,
  });

/** The Group numbers of each candidate, best first. */
const numbers = (generated: ReturnType<typeof run>): string[] =>
  generated.candidates.map((candidate) => candidate.choices.map((choice) => choice.groupNumber).join("+"));

it("chooses one Group for every Lesson Type of every Course", () => {
  const generated = run([
    course("89-110", group("01", meeting("sunday", "10:00", "12:00")), tirgul("01", meeting("monday", "10:00", "12:00"))),
    course("89-120", group("02")),
  ]);

  expect(generated).toEqual({
    candidates: [
      {
        choices: [
          { courseNumber: "89-110", lessonType: "lecture", groupNumber: "01" },
          { courseNumber: "89-110", lessonType: "tirgul", groupNumber: "01" },
          { courseNumber: "89-120", lessonType: "lecture", groupNumber: "02" },
        ],
        blockedMinutes: 0,
        freeDays: 4,
        gapMinutes: 0,
        earliestStart: "10:00",
      },
    ],
    leftOut: [],
    passedOver: false,
    stopped: null,
  });
});

describe("a Clash", () => {
  it("never appears in a candidate", () => {
    const at = (hour: number) => meeting("sunday", `${hour}:00`, `${hour + 2}:00`);
    const courses = ["89-110", "89-120", "89-130"].map((number) =>
      course(number, group("01", at(10)), group("02", at(11)), group("03", at(12)), group("04", at(14))),
    );
    const generated = run(courses, { top: 100 });

    // three Courses on 10, 12 and 14, in every order; 11 overlaps both its neighbours
    expect(generated.candidates).toHaveLength(6);
    for (const { choices } of generated.candidates) {
      const picked = choices.map((choice) => ({
        courseNumber: choice.courseNumber,
        lessonType: choice.lessonType,
        number: choice.groupNumber,
        meetings: courses
          .find((held) => held.courseNumber === choice.courseNumber)!
          .offerings[0]!.groups.find((held) => held.number === choice.groupNumber)!.meetings,
      }));
      expect(findMeetingClashes(picked)).toEqual([]);
    }
  });

  it("leaves no candidate when every combination has one", () => {
    const only = group("01", meeting("sunday", "10:00", "12:00"));

    expect(run([course("89-110", only), course("89-120", only)])).toEqual({
      candidates: [],
      leftOut: [],
      passedOver: false,
      stopped: null,
    });
  });

  it("is not made by a Year-long Group's Meetings in the other Semester", () => {
    const yearLong = (number: string, day: Day) =>
      group(number, meeting(day, "10:00", "12:00"), meeting("friday", "08:00", "10:00", "spring"));
    const [candidate] = run([course("89-110", yearLong("01", "sunday")), course("89-120", yearLong("01", "monday"))])
      .candidates;

    expect(candidate).toMatchObject({ freeDays: 4, earliestStart: "10:00" });
  });
});

/** In each, the Group listed first ranks second, so the order found is not the order asked for. */
describe("the ranking", () => {
  it("puts fewer minutes inside a Blocked Time first", () => {
    const generated = run(
      [course("89-110", group("01", meeting("sunday", "10:00", "12:00")), group("02", meeting("monday", "10:00", "12:00")))],
      {
        // overlapping rows block an hour once, and a row of another Semester blocks nothing
        blockedTimes: [
          meeting("sunday", "11:00", "13:00"),
          meeting("sunday", "11:00", "12:00"),
          meeting("monday", "11:30", "13:00"),
          meeting("monday", "10:00", "12:00", "spring"),
        ],
      },
    );

    expect(numbers(generated)).toEqual(["02", "01"]);
    expect(generated.candidates.map((candidate) => candidate.blockedMinutes)).toEqual([30, 60]);
  });

  it("puts more free days first", () => {
    const generated = run([
      course(
        "89-110",
        group("01", meeting("sunday", "10:00", "11:00"), meeting("monday", "10:00", "11:00")),
        group("02", meeting("sunday", "10:00", "11:00"), meeting("sunday", "11:00", "12:00")),
      ),
    ]);

    expect(numbers(generated)).toEqual(["02", "01"]);
    expect(generated.candidates.map((candidate) => candidate.freeDays)).toEqual([5, 4]);
    expect(generated.candidates.map((candidate) => candidate.gapMinutes)).toEqual([0, 0]);
  });

  it("puts fewer gap minutes first", () => {
    const generated = run([
      course(
        "89-110",
        group("01", meeting("sunday", "10:00", "11:00"), meeting("sunday", "13:30", "14:00")),
        group("02", meeting("sunday", "10:00", "11:00"), meeting("sunday", "11:30", "12:00")),
      ),
    ]);

    expect(numbers(generated)).toEqual(["02", "01"]);
    expect(generated.candidates.map((candidate) => candidate.gapMinutes)).toEqual([30, 150]);
  });

  it("puts a later earliest start first, and no Meeting at all before any", () => {
    const generated = run([
      course(
        "89-110",
        group("01", meeting("sunday", "09:00", "10:00")),
        group("02", meeting("sunday", "10:00", "11:00")),
      ),
    ]);

    expect(numbers(generated)).toEqual(["02", "01"]);
    expect(generated.candidates.map((candidate) => candidate.earliestStart)).toEqual(["10:00", "09:00"]);
    expect(run([course("89-110", group("01"))]).candidates[0]).toMatchObject({ freeDays: 6, earliestStart: null });
  });

  it("asks each key only when the ones before it tie", () => {
    const generated = run(
      [
        course(
          "89-110",
          // the latest start, and the only one inside the Blocked Time
          group("01", meeting("friday", "20:00", "21:00")),
          // no gap, and one more day
          group("02", meeting("sunday", "09:00", "10:00"), meeting("monday", "09:00", "10:00")),
          // a later start, and a longer gap than 04
          group("03", meeting("sunday", "11:00", "12:00"), meeting("sunday", "14:00", "15:00")),
          group("04", meeting("sunday", "08:00", "09:00"), meeting("sunday", "10:00", "11:00")),
        ),
      ],
      { blockedTimes: [meeting("friday", "20:00", "21:00")] },
    );

    expect(numbers(generated)).toEqual(["04", "03", "02", "01"]);
  });

  it("keeps ties in the order they were found, and at most `top` of them, 5 unless said", () => {
    const same = ["01", "02", "03", "04", "05", "06", "07"].map((number) => group(number));

    expect(numbers(run([course("89-110", ...same)]))).toEqual(["01", "02", "03", "04", "05"]);
    expect(numbers(run([course("89-110", ...same)], { top: 2 }))).toEqual(["01", "02"]);
  });
});

describe("what comes first", () => {
  /** Of any two keys, some two of these disagree on them while tying on every key compared before. */
  const groups = [
    // no minute blocked
    group("01", meeting("sunday", "08:00", "09:00"), meeting("monday", "08:00", "09:00")), // 4 free, no gap
    group("02", meeting("sunday", "08:00", "09:00"), meeting("sunday", "10:00", "11:00")), // 5 free, an hour's gap
    group("03", meeting("sunday", "09:00", "10:00"), meeting("sunday", "11:00", "12:00")), // the same, later
    group(
      "04", // 4 free, an hour's gap, the latest start
      meeting("sunday", "12:00", "13:00"),
      meeting("sunday", "14:00", "15:00"),
      meeting("monday", "12:00", "13:00"),
    ),
    // an hour blocked, 5 free, no gap
    group("05", meeting("friday", "08:00", "09:00")),
    group("06", meeting("friday", "12:00", "13:00")),
  ];
  const blockedTimes = [meeting("friday", "08:00", "20:00")];
  const first = (priority: GeneratorInput["priority"]) =>
    numbers(run([course("89-110", ...groups)], { blockedTimes, priority, top: 10 }));

  it.each([
    // blocked, free days, gaps, start
    ["blocked-time", ["03", "02", "01", "04", "06", "05"]],
    // free days, blocked, gaps, start
    ["free-days", ["03", "02", "06", "05", "01", "04"]],
    // gaps, blocked, free days, start
    ["gaps", ["01", "06", "05", "03", "02", "04"]],
    // start, blocked, free days, gaps
    ["start", ["04", "06", "03", "02", "01", "05"]],
  ] as const)("compares %s first, and the others after it in the default order", (priority, expected) => {
    expect(first(priority)).toEqual(expected);
  });

  it("is time to keep free unless said", () => {
    expect(first(undefined)).toEqual(first("blocked-time"));
    expect(generatorPrioritySchema.options[0]).toBe("blocked-time");
  });

  it("compares the next key when neither has a Meeting to start by", () => {
    const generated = run(
      [course("89-110", group("01", meeting("sunday", "08:00", "09:00")), group("02"), group("03"))],
      { priority: "start" },
    );

    expect(numbers(generated)).toEqual(["02", "03", "01"]);
  });

  it("lists the best by it though the default's first five leave it out", () => {
    // five weeks of one day with a gap, and one of two days with none
    const gapped = ["01", "02", "03", "04", "05"].map((number) =>
      group(number, meeting("sunday", "08:00", "09:00"), meeting("sunday", "10:00", "11:00")),
    );
    const compact = group("06", meeting("sunday", "08:00", "09:00"), meeting("monday", "08:00", "09:00"));
    const courses = [course("89-110", ...gapped, compact)];

    expect(numbers(run(courses))).toEqual(["01", "02", "03", "04", "05"]);
    expect(numbers(run(courses, { priority: "gaps" }))).toEqual(["06", "01", "02", "03", "04"]);
  });
});

describe("the limits", () => {
  const courses = [
    course("89-110", group("01", meeting("sunday", "08:00", "09:00")), group("02", meeting("sunday", "09:00", "10:00"))),
    course("89-120", group("01"), group("02")),
  ];

  it("stops at the iteration limit, with the best found up to then", () => {
    // 01, 01+01, 01+02, and the fourth would be 02
    const generated = run(courses, { limits: { maxIterations: 3, maxMillis: 1_000, now: () => 0 } });

    expect(generated.stopped).toBe("iterations");
    expect(numbers(generated)).toEqual(["01+01", "01+02"]);
  });

  it("stops at the time limit, with the best found up to then", () => {
    let millis = 0;
    // read once for the deadline and once per combination
    const generated = run(courses, { limits: { maxIterations: 10_000, maxMillis: 3, now: () => millis++ } });

    expect(generated.stopped).toBe("time");
    expect(numbers(generated)).toEqual(["01+01"]);
  });

  it("does not claim to have stopped when the last combination was the last allowed", () => {
    const generated = run(courses, { limits: { maxIterations: 6, maxMillis: 1_000, now: () => 0 } });

    expect(generated.stopped).toBeNull();
    expect(generated.candidates).toHaveLength(4);
  });
});

describe("a Course with several Offerings", () => {
  const sunday = meeting("sunday", "10:00", "12:00");
  const monday = meeting("monday", "10:00", "12:00");
  const yearLong = (...groups: Group[]) => offered("89-100", ["fall", "spring"], ...groups);
  const fallOnly = (...groups: Group[]) => offered("89-100", ["fall"], ...groups);
  const either = (offerings: GeneratorCourse["offerings"], picks: GeneratorCourse["picks"] = []): GeneratorCourse => ({
    courseNumber: "89-100",
    offerings,
    picks,
  });

  it("yields the clash-free candidate only a later Offering has", () => {
    const generated = run([
      course("89-110", group("01", sunday)),
      either([yearLong(group("01", sunday)), fallOnly(group("02", monday), tirgul("02"))]),
    ]);

    expect(generated.candidates.map((candidate) => candidate.choices)).toEqual([
      [
        { courseNumber: "89-110", lessonType: "lecture", groupNumber: "01" },
        { courseNumber: "89-100", lessonType: "lecture", groupNumber: "02", semesters: ["fall"] },
        { courseNumber: "89-100", lessonType: "tirgul", groupNumber: "02", semesters: ["fall"] },
      ],
    ]);
  });

  it("never mixes the Groups of two", () => {
    const generated = run(
      [either([yearLong(group("01"), tirgul("01")), fallOnly(group("02"), tirgul("02"))]), course("89-110", group("05"))],
      { top: 100 },
    );

    expect(numbers(generated)).toEqual(["01+01+05", "02+02+05"]);
  });

  it("says which Offering a Group is of when both number theirs alike", () => {
    const generated = run([either([yearLong(group("01", sunday)), fallOnly(group("01", monday))])]);

    expect(generated.candidates.map((candidate) => candidate.choices[0]?.semesters)).toEqual([["fall", "spring"], ["fall"]]);
  });

  it("offers no candidate the Tray would describe by an earlier Offering's other Lesson Types", () => {
    // the Tray reads a lone lecture 01 as the first Offering's, and would ask for a tirgul
    const both = yearLong(group("01"), tirgul("01"));

    expect(numbers(run([either([both, fallOnly(group("01"), group("02"))])]))).toEqual(["01+01", "02"]);
    // and listed the other way round it is the lone lecture's own
    expect(numbers(run([either([fallOnly(group("01")), both])]))).toEqual(["01", "01+01"]);
  });

  it("says it passed one over when no other combination is free of a Clash", () => {
    // the only week without a Clash is the lone Monday lecture, which the Tray reads as the first Offering's
    const generated = run([
      course("89-110", group("01", sunday)),
      either([yearLong(group("01", sunday), tirgul("01")), fallOnly(group("01", monday))]),
    ]);

    expect(generated).toMatchObject({ candidates: [], passedOver: true, stopped: null });
  });

  it("tries the Offering its Picks belong to first, so a stopped search has tried it", () => {
    const picks = [{ courseNumber: "89-100", lessonType: "lecture", groupNumber: "02", meetings: [] }];
    const generated = run([either([yearLong(group("01")), fallOnly(group("02"))], picks)], {
      limits: { maxIterations: 1, maxMillis: 1_000, now: () => 0 },
    });

    expect(numbers(generated)).toEqual(["02"]);
    expect(generated.stopped).toBe("iterations");
  });

  it("counts every Offering's combinations against the limits", () => {
    const courses = [either([yearLong(group("01")), fallOnly(group("02"))]), course("89-110", group("01"))];
    const within = (maxIterations: number, maxMillis = 1_000) => {
      let millis = 0;
      return run(courses, { limits: { maxIterations, maxMillis, now: () => millis++ } });
    };

    expect(within(4)).toMatchObject({ stopped: null, candidates: [{}, {}] });
    expect(within(3)).toMatchObject({ stopped: "iterations", candidates: [{}] });
    expect(within(100, 3)).toMatchObject({ stopped: "time", candidates: [{}] });
  });

  it("skips one that lists no Group, and leaves the Course out only when none does", () => {
    expect(run([either([yearLong(), fallOnly(group("02"))])])).toMatchObject({
      candidates: [{ choices: [{ groupNumber: "02" }] }],
      leftOut: [],
    });
    expect(run([either([yearLong(), fallOnly()])])).toMatchObject({
      candidates: [],
      leftOut: [{ courseNumber: "89-100", why: "no-groups" }],
    });
  });
});

describe("a Course with nothing to choose", () => {
  it("is reported as left out, and the others are still combined", () => {
    const generated = run([
      { courseNumber: "89-999", offerings: [], picks: [] },
      course("89-998"),
      course("89-110", group("01")),
    ]);

    expect(generated.leftOut).toEqual([
      { courseNumber: "89-999", why: "no-offering" },
      { courseNumber: "89-998", why: "no-groups" },
    ]);
    expect(numbers(generated)).toEqual(["01"]);
  });

  it("makes no candidate on its own, rather than one that chooses nothing", () => {
    expect(run([{ courseNumber: "89-999", offerings: [], picks: [] }]).candidates).toEqual([]);
    expect(run([]).candidates).toEqual([]);
  });
});
