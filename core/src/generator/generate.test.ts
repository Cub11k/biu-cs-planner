import { describe, expect, it } from "vitest";
import type { Day, Group, Meeting } from "../catalog/schema.ts";
import { findMeetingClashes } from "../timetable/clashes.ts";
import { generateCandidates, missingGroups, type GeneratorInput } from "./generate.ts";
import { generatorOrderSchema, type GeneratorCourse } from "./week.ts";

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

describe("the order of the keys", () => {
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
  const ranked = (order: GeneratorInput["order"]) =>
    numbers(run([course("89-110", ...groups)], { blockedTimes, order, top: 10 }));

  it.each([
    [["blocked-time", "free-days", "gaps", "start"], ["03", "02", "01", "04", "06", "05"]],
    // the second key settles what the first leaves tied: 03 and 02 have more free days than 01 and 04
    [["blocked-time", "gaps", "free-days", "start"], ["01", "03", "02", "04", "06", "05"]],
    [["blocked-time", "start", "free-days", "gaps"], ["04", "03", "02", "01", "06", "05"]],
    [["free-days", "blocked-time", "gaps", "start"], ["03", "02", "06", "05", "01", "04"]],
    [["free-days", "gaps", "blocked-time", "start"], ["06", "05", "03", "02", "01", "04"]],
    [["gaps", "blocked-time", "free-days", "start"], ["01", "06", "05", "03", "02", "04"]],
    [["gaps", "free-days", "blocked-time", "start"], ["06", "05", "01", "03", "02", "04"]],
    [["start", "blocked-time", "free-days", "gaps"], ["04", "06", "03", "02", "01", "05"]],
    // and the third and the fourth: 04 and 06 start alike, as do 02, 01 and 05
    [["start", "free-days", "blocked-time", "gaps"], ["06", "04", "03", "02", "05", "01"]],
    [["start", "free-days", "gaps", "blocked-time"], ["06", "04", "03", "05", "02", "01"]],
    [["start", "gaps", "blocked-time", "free-days"], ["06", "04", "03", "01", "05", "02"]],
  ] as const)("compares the keys in the order %s", (order, expected) => {
    expect(ranked(order)).toEqual(expected);
  });

  it("is the default order unless said", () => {
    expect(ranked(undefined)).toEqual(ranked(["blocked-time", "free-days", "gaps", "start"]));
  });

  it("takes each key once", () => {
    const valid = (order: unknown) => generatorOrderSchema.safeParse(order).success;

    expect(valid(["start", "gaps", "blocked-time", "free-days"])).toBe(true);
    expect(valid(["start", "gaps", "blocked-time"])).toBe(false);
    expect(valid(["start", "gaps", "blocked-time", "gaps"])).toBe(false);
    expect(valid(["start", "gaps", "blocked-time", "exams"])).toBe(false);
  });

  it("compares the next key when neither has a Meeting to start by", () => {
    const generated = run(
      [course("89-110", group("01", meeting("sunday", "08:00", "09:00")), group("02"), group("03"))],
      { order: ["start", "blocked-time", "free-days", "gaps"] },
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
    expect(numbers(run(courses, { order: ["gaps", "blocked-time", "free-days", "start"] }))).toEqual(["06", "01", "02", "03", "04"]);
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

  it("are not spent on what one Course with no room left rules out", () => {
    const sunday = group("01", meeting("sunday", "10:00", "12:00"));
    const many = Array.from({ length: 10 }, (_, index) => group(String(index).padStart(2, "0")));
    const between = ["89-120", "89-130", "89-140"].map((number) => course(number, ...many));
    const generated = run(
      [course("89-110", sunday, group("02", meeting("monday", "10:00", "12:00"))), ...between, course("89-150", sunday)],
      { limits: { maxIterations: 10, maxMillis: 1_000, now: () => 0 } },
    );

    // the thousand combinations beside the first 01 all Clash with the last one
    expect(numbers(generated)[0]).toBe("02+00+00+00+01");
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

  it("offers the candidate whose Groups an earlier Offering with more Lesson Types numbers alike (#591)", () => {
    const both = yearLong(group("01"), tirgul("01"));

    expect(numbers(run([either([both, fallOnly(group("01"), group("02"))])]))).toEqual(["01+01", "01", "02"]);
    expect(numbers(run([either([fallOnly(group("01")), both])]))).toEqual(["01", "01+01"]);
  });

  it("finds the only week without a Clash in the later Offering, numbered as the first one's", () => {
    const generated = run([
      course("89-110", group("01", sunday)),
      either([yearLong(group("01", sunday), tirgul("01")), fallOnly(group("01", monday))]),
    ]);

    expect(generated.candidates.map(({ choices }) => choices[1])).toEqual([{ courseNumber: "89-100", lessonType: "lecture", groupNumber: "01", semesters: ["fall"] }]);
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

describe("filling in a Variant", () => {
  const sunday = meeting("sunday", "10:00", "12:00");
  const monday = meeting("monday", "10:00", "12:00");
  const tuesday = meeting("tuesday", "10:00", "12:00");
  const pick = (courseNumber: string, { number, lessonType, meetings }: Group) => ({
    courseNumber,
    lessonType,
    groupNumber: number,
    meetings,
  });
  const fill = (courses: GeneratorCourse[], over: Partial<GeneratorInput> = {}) =>
    run(courses, { keepPicks: true, top: 100, ...over });
  const picked = (of: GeneratorCourse, ...groups: Group[]): GeneratorCourse => ({
    ...of,
    picks: groups.map((each) => pick(of.courseNumber, each)),
  });

  it("chooses only for the Lesson Types with no Pick, and ranks the whole week", () => {
    const lecture = group("01", sunday);
    const generated = fill(
      [
        picked(course("89-110", lecture, group("02", tuesday), tirgul("01", meeting("sunday", "13:00", "14:00"))), lecture),
        course("89-120", group("01", tuesday), group("02", meeting("sunday", "12:00", "13:00"))),
      ],
      { blockedTimes: [meeting("sunday", "11:00", "12:00")] },
    );

    expect(generated).toEqual({
      candidates: [
        {
          choices: [
            { courseNumber: "89-110", lessonType: "tirgul", groupNumber: "01" },
            { courseNumber: "89-120", lessonType: "lecture", groupNumber: "02" },
          ],
          // the Pick's hour inside the Blocked Time, its day and its start are the week's too
          blockedMinutes: 60,
          freeDays: 5,
          gapMinutes: 0,
          earliestStart: "10:00",
        },
        {
          choices: [
            { courseNumber: "89-110", lessonType: "tirgul", groupNumber: "01" },
            { courseNumber: "89-120", lessonType: "lecture", groupNumber: "01" },
          ],
          blockedMinutes: 60,
          freeDays: 4,
          gapMinutes: 60,
          earliestStart: "10:00",
        },
      ],
      leftOut: [],
      stopped: null,
    });
  });

  it("never chooses a Group that Clashes with a Pick, and goes on over two Picks that Clash", () => {
    const first = group("01", sunday);
    const second = group("01", meeting("sunday", "11:00", "13:00"));
    const generated = fill([
      picked(course("89-110", first), first),
      picked(course("89-120", second), second),
      course("89-130", group("01", meeting("sunday", "12:00", "14:00")), group("02", monday)),
    ]);

    expect(numbers(generated)).toEqual(["02"]);
    expect(fill([picked(course("89-110", first), first), course("89-130", group("01", sunday))])).toMatchObject({
      candidates: [],
      stopped: null,
    });
  });

  it("fills a Course with several Offerings from the one its Picks are of", () => {
    const yearLong = offered("89-100", ["fall", "spring"], group("01"), tirgul("01"));
    const fallOnly = offered("89-100", ["fall"], group("02"), tirgul("02"), tirgul("03"));
    const both = { courseNumber: "89-100", offerings: [yearLong, fallOnly], picks: [] };

    const generated = fill([picked(both, group("02"))]);
    expect(generated.candidates.map(({ choices }) => choices)).toEqual(
      ["02", "03"].map((groupNumber) => [
        { courseNumber: "89-100", lessonType: "tirgul", groupNumber, semesters: ["fall"] },
      ]),
    );
    // and with no Pick of it, from either
    expect(numbers(fill([both]))).toEqual(["01+01", "02+02", "02+03"]);
  });

  it("keeps to the Offering a Pick says, though another has its number (#591)", () => {
    const yearLong = offered("89-100", ["fall", "spring"], group("01", sunday), tirgul("01"));
    const fallOnly = offered("89-100", ["fall"], group("01", sunday), tirgul("02"));
    const says = (...semesters: Meeting["semester"][]): GeneratorCourse => ({
      courseNumber: "89-100",
      offerings: [yearLong, fallOnly],
      picks: [{ ...pick("89-100", group("01", sunday)), semesters }],
    });

    expect(numbers(fill([says("fall")]))).toEqual(["02"]);
    expect(numbers(fill([says("fall", "spring")]))).toEqual(["01"]);
    // and once its Group is gone from there
    const gone = { ...says("fall"), offerings: [yearLong, offered("89-100", ["fall"], group("02"), tirgul("02"))] };
    expect(numbers(fill([gone]))).toEqual(["02+02"]);
  });

  it("replaces a Pick that is no longer offered, and is free of its old hours", () => {
    const gone = group("09", sunday);
    const held = tirgul("01", monday);
    const generated = fill([picked(course("89-110", group("01", sunday), group("02", monday), held), gone, held)]);

    // 02 is at the hour of the tirgul kept
    expect(generated.candidates.map(({ choices }) => choices)).toEqual([
      [{ courseNumber: "89-110", lessonType: "lecture", groupNumber: "01" }],
    ]);
    expect(generated.candidates[0]).toMatchObject({ freeDays: 4 });
  });

  it("replaces as many as can be of the Picks of a Course with none offered any longer", () => {
    const bare = offered("89-100", ["fall", "spring"], group("01"));
    const whole = offered("89-100", ["fall"], group("02"), tirgul("02"));
    const generated = fill([
      picked({ courseNumber: "89-100", offerings: [bare, whole], picks: [] }, group("08"), tirgul("09")),
    ]);

    expect(numbers(generated)).toEqual(["02+02"]);
  });

  it("keeps a Pick no longer offered that nothing can replace, with the Meetings it stored", () => {
    const gone = group("09", sunday);
    const lab: Group = { ...group("07", tuesday), lessonType: "lab" };
    const generated = fill([
      // the Semester has the Course no longer, and of the next one no lab
      picked({ courseNumber: "89-999", offerings: [], picks: [] }, gone),
      picked(course("89-110", group("01", monday)), lab),
      course("89-120", group("01", sunday), group("02", tuesday), group("03", meeting("thursday", "10:00", "12:00"))),
    ]);

    expect(numbers(generated)).toEqual(["01+03"]);
    expect(generated.candidates[0]).toMatchObject({ freeDays: 2 });
    expect(generated.leftOut).toEqual([]);
  });

  it("keeps a Pick that has moved at the times it stored, and is clear of its new ones too", () => {
    const now = group("01", monday);
    const generated = fill([
      picked(course("89-110", now), group("01", sunday)),
      course("89-120", group("01", sunday), group("02", monday), group("03", tuesday)),
    ]);

    expect(numbers(generated)).toEqual(["03"]);
    // ranked at its old times alone
    expect(generated.candidates[0]).toMatchObject({ freeDays: 4 });
  });

  it("finds the Groups that are missing, and none when nothing is or nothing can be had", () => {
    const whole = course("89-110", group("01"), tirgul("01"), tirgul("02"));

    expect(missingGroups([picked(whole, group("01"))])).toMatchObject([{ groups: [{ number: "01" }, { number: "02" }] }]);
    expect(missingGroups([picked(whole, group("01"), tirgul("02"))])).toEqual([]);
    expect(missingGroups([picked({ courseNumber: "89-999", offerings: [], picks: [] }, group("01"))])).toEqual([]);
  });
});
