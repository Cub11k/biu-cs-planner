import { describe, expect, it } from "vitest";
import type { Day, Group, Meeting, Offering, Semester } from "../catalog/schema.ts";
import { findMeetingClashes } from "../timetable/clashes.ts";
import { generateCandidates } from "./generate.ts";
import { ranksBefore, startMinutes, type GeneratorCourse, type GeneratorKey, type WeekTotals } from "./week.ts";
import { generateYears, type YearInput } from "./year.ts";

/** Fixture data is invented (ADR-0006). */
type Offered = Pick<Offering, "courseNumber" | "semesters" | "groups">;
const HALVES = ["fall", "spring"] as const;
const meeting = (semester: Semester, day: Day, start: string, end: string): Meeting => ({ semester, day, start, end });
const group = (number: string, ...meetings: Meeting[]): Group => ({ number, lessonType: "lecture", lecturers: [], meetings });
const tirgul = (number: string, ...meetings: Meeting[]): Group => ({ ...group(number, ...meetings), lessonType: "tirgul" });
const offered = (courseNumber: string, semesters: Semester[], ...groups: Group[]): Offered => ({
  courseNumber,
  semesters,
  groups,
});
const course = (...offerings: Offered[]): GeneratorCourse => ({
  courseNumber: offerings[0]!.courseNumber,
  offerings,
  picks: [],
});

const run = (fall: GeneratorCourse[], spring: GeneratorCourse[], over: Partial<YearInput> = {}) =>
  generateYears({
    weeks: [
      { semester: "fall", courses: fall, blockedTimes: [] },
      { semester: "spring", courses: spring, blockedTimes: [] },
    ],
    limits: { maxIterations: 1_000_000, maxMillis: 1_000, now: () => 0 },
    ...over,
  });
/** The Groups of each year, best first: Fall's, and Spring's after the bar. */
const numbers = ({ candidates }: ReturnType<typeof run>): string[] =>
  candidates.map(({ weeks }) =>
    weeks.map(({ choices }) => choices.map(({ courseNumber, groupNumber }) => `${courseNumber}/${groupNumber}`).join(" ")).join(" | "),
  );

describe("a Year-long Course", () => {
  const onDays = (number: string, fall: Day, spring: Day) =>
    group(number, meeting("fall", fall, "10:00", "12:00"), meeting("spring", spring, "10:00", "12:00"));
  const long = course(offered("L", ["fall", "spring"], onDays("01", "sunday", "monday"), onDays("02", "tuesday", "tuesday")));

  it("has the same Group in both weeks", () => {
    expect(numbers(run([long], [long]))).toEqual(["L/01 | L/01", "L/02 | L/02"]);
  });

  it("takes its time in both weeks when only one Tray has it", () => {
    const spring = course(
      offered("S", ["spring"], group("01", meeting("spring", "monday", "11:00", "13:00")), group("02", meeting("spring", "friday", "10:00", "12:00"))),
    );
    const generated = run([long], [spring]);

    // 01 of the one Clashes with 01 of the other
    expect(numbers(generated)).toHaveLength(3);
    expect(numbers(generated)).not.toContain("L/01 | L/01 S/01");
    expect(generated.candidates[0]).toMatchObject({ freeDays: 9, weeks: [{ freeDays: 5 }, { freeDays: 4 }] });
    expect(generated.leftOut).toEqual([[], []]);
  });

  it("is taken with the worse Group in Fall when that makes the better year", () => {
    // 01 leaves Fall the better week, and puts Spring's whole Monday inside time to keep free
    const generated = run([long], [long], {
      weeks: [
        { semester: "fall", courses: [long], blockedTimes: [meeting("fall", "tuesday", "10:00", "11:00")] },
        { semester: "spring", courses: [long], blockedTimes: [meeting("spring", "monday", "10:00", "12:00")] },
      ],
    });

    expect(numbers(generated)).toEqual(["L/02 | L/02", "L/01 | L/01"]);
    expect(generated.candidates.map(({ blockedMinutes, weeks }) => [blockedMinutes, weeks[0].blockedMinutes])).toEqual([
      [60, 60],
      [120, 0],
    ]);
  });

  it("is taken Year-long in both weeks or in neither, when it is also given in each by itself", () => {
    const either = course(
      offered("L", ["fall", "spring"], group("01")),
      offered("L", ["fall"], group("02")),
      offered("L", ["spring"], group("03")),
    );
    const generated = run([either], [either]);

    expect(numbers(generated)).toEqual(["L/01 | L/01", "L/02 | L/03"]);
    expect(generated.candidates.map(({ weeks }) => weeks.map(({ choices }) => choices[0]!.semesters))).toEqual([
      [["fall", "spring"], ["fall", "spring"]],
      [["fall"], ["spring"]],
    ]);
    // and where Spring has it in no other way, only Year-long
    const noSpring = course(...either.offerings.slice(0, 2));
    expect(numbers(run([noSpring], [noSpring]))).toEqual(["L/01 | L/01"]);
    expect(numbers(run([noSpring], []))).toEqual(["L/01 | L/01", "L/02 | "]);
  });

  it("is taken though another Offering with more Lesson Types numbers its Group alike (#591)", () => {
    const alike = course(offered("L", ["fall"], group("01"), tirgul("01")), offered("L", ["fall", "spring"], group("01")));

    expect(numbers(run([alike], [alike]))).toEqual(["L/01 | L/01"]);
  });
});

it("names for each Semester the Courses it has nothing to choose for", () => {
  const spring = course(offered("S", ["spring"], group("01")));
  const bare = course(offered("B", ["spring"]));

  expect(run([spring], [spring, bare])).toMatchObject({
    candidates: [{ weeks: [{ choices: [] }, { choices: [{ courseNumber: "S" }] }] }],
    leftOut: [[{ courseNumber: "S", why: "no-offering" }], [{ courseNumber: "B", why: "no-groups" }]],
  });
  expect(run([spring], [bare]).candidates).toEqual([]);
});

it("counts the year's minutes and days over both weeks, and starts when the earlier one does", () => {
  const two = (semester: Semester, start: string, end: string) =>
    group("01", meeting(semester, "sunday", "08:00", "09:00"), meeting(semester, "sunday", start, end));
  const generated = run([course(offered("F", ["fall"], two("fall", "10:00", "11:00")))], [
    course(offered("S", ["spring"], group("01", meeting("spring", "monday", "07:30", "09:00"), meeting("spring", "monday", "09:10", "10:00")))),
  ]);

  expect(generated.candidates).toMatchObject([{ gapMinutes: 70, freeDays: 10, blockedMinutes: 0, earliestStart: "07:30" }]);
});

it("takes the week that starts earlier when the other Semester's starts earlier still", () => {
  // by itself Fall's 01 is the better one, as it starts later; beside Spring only its gap is left to tell
  const fall = course(
    offered(
      "F",
      ["fall"],
      group("01", meeting("fall", "sunday", "10:00", "11:00"), meeting("fall", "sunday", "12:00", "13:00")),
      group("02", meeting("fall", "sunday", "09:00", "11:00")),
    ),
  );
  const spring = course(offered("S", ["spring"], group("01", meeting("spring", "sunday", "08:00", "10:00"))));
  const order: GeneratorKey[] = ["start", "gaps", "blocked-time", "free-days"];

  expect(numbers(run([fall], [spring], { order, top: 1 }))).toEqual(["F/02 | S/01"]);
  expect(numbers(run([fall], [], { order, top: 1 }))).toEqual(["F/01 | "]);
});

/** Repeatable, so a failure is the same failure again. */
const random = (seed: number) => (below: number) => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return Math.floor((seed / 2_147_483_648) * below);
};
const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

/** Every combination tried, with the counting done by the minute and nothing of `./week.ts` in it. */
describe("the best five of a year", () => {
  const DAYS: Day[] = ["sunday", "monday", "tuesday"];
  const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

  const KEYS: GeneratorKey[][] = [
    ["blocked-time", "free-days", "gaps", "start"],
    ["start", "gaps", "free-days", "blocked-time"],
    ["gaps", "start", "blocked-time", "free-days"],
    ["free-days", "start", "gaps", "blocked-time"],
  ];

  function invented(pick: (below: number) => number) {
    const meets = (semester: Semester) => {
      const start = 8 + pick(6);
      return meeting(semester, DAYS[pick(DAYS.length)]!, clock(start), clock(start + 1 + pick(2)));
    };
    const groups = (count: number, from: number, semesters: readonly Semester[]) =>
      Array.from({ length: count }, (_, index) => group(String(from + index), ...semesters.flatMap((each) => [meets(each), ...(pick(3) === 0 ? [meets(each)] : [])])));
    const courses = [
      course(offered("Y", ["fall", "spring"], ...groups(2, 1, HALVES))),
      course(offered("E", ["fall", "spring"], ...groups(2, 1, HALVES)), offered("E", ["fall"], ...groups(1, 11, ["fall"])), offered("E", ["spring"], ...groups(1, 21, ["spring"]))),
      course(offered("F", ["fall"], ...groups(3, 1, ["fall"]))),
      course(offered("G", ["fall"], ...groups(2, 1, ["fall"]))),
      course(offered("S", ["spring"], ...groups(3, 1, ["spring"]))),
      course(offered("T", ["spring"], ...groups(2, 1, ["spring"]))),
    ];
    const trays = HALVES.map((semester) =>
      courses.filter(({ offerings }) => offerings.some(({ semesters }) => semesters.includes(semester)) && pick(4) > 0),
    );
    const blockedTimes = HALVES.map((semester) => [meets(semester), meets(semester)]);
    return { trays, blockedTimes };
  }

  type Chosen = { courseNumber: string; lessonType: string; number: string; meetings: readonly Meeting[] };
  function everyYear({ trays, blockedTimes }: ReturnType<typeof invented>): number[][] {
    /** What one Course can be: for each Semester the Group taken there, if any. */
    const waysOf = (courseNumber: string): (Chosen | undefined)[][] => {
      const { offerings } = trays.flat().find((held) => held.courseNumber === courseNumber)!;
      const taken = ({ semesters, groups }: Offered) => groups.map((each) => ({ courseNumber, ...each, semesters }));
      const year = offerings.filter(({ semesters }) => semesters.length === 2).flatMap(taken).map((each) => [each, each]);
      const alone = HALVES.map((semester, which) =>
        trays[which]!.some((held) => held.courseNumber === courseNumber)
          ? offerings.filter(({ semesters }) => semesters.join() === semester).flatMap(taken)
          : [undefined],
      );
      return [...year, ...alone[0]!.flatMap((fall) => alone[1]!.map((spring) => [fall, spring]))];
    };
    let all: Chosen[][][] = [[[], []]];
    for (const courseNumber of new Set(trays.flat().map((held) => held.courseNumber))) {
      all = all.flatMap((year) =>
        waysOf(courseNumber).map((way) => year.map((week, which) => (way[which] === undefined ? week : [...week, way[which]]))),
      );
    }
    return all
      .map((year) =>
        year.map((week, which) =>
          week.map((each) => ({ ...each, meetings: each.meetings.filter(({ semester }) => semester === HALVES[which]) })),
        ),
      )
      .filter((year) => year.every((week) => findMeetingClashes(week).length === 0))
      .map((year) => {
        let [blocked, free, gaps, start] = [0, 0, 0, Infinity];
        year.forEach((week, which) => {
          for (const day of ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday"]) {
            const within = (spans: readonly Meeting[], minute: number) =>
              spans.some((span) => span.day === day && minutes(span.start) <= minute && minute < minutes(span.end));
            const busy = Array.from({ length: 1440 / 30 }, (_, half) => half * 30).filter((minute) =>
              within(week.flatMap(({ meetings }) => meetings), minute),
            );
            if (busy.length === 0) {
              free += 1;
              continue;
            }
            start = Math.min(start, busy[0]!);
            gaps += busy.at(-1)! - busy[0]! + 30 - busy.length * 30;
            blocked += busy.filter((minute) => within(blockedTimes[which]!, minute)).length * 30;
          }
        });
        return [blocked, -free, gaps, -start];
      });
  }

  it.each(Array.from({ length: 40 }, (_, seed) => seed))("are found, as trying every combination finds them (%i)", (seed) => {
    const made = invented(random(seed * 7919 + 1));
    const every = everyYear(made);
    const order = KEYS[seed % KEYS.length]!;
    const at = order.map((key) => KEYS[0]!.indexOf(key));
    const ranked = (rows: number[][]) =>
      rows
        .map((row) => at.map((column) => row[column]!))
        .sort((a, b) => a.map((value, index) => (value === b[index] ? 0 : value - b[index]!)).find((by) => by !== 0) ?? 0);

    const generated = run([], [], {
      weeks: [
        { semester: "fall", courses: made.trays[0]!, blockedTimes: made.blockedTimes[0]! },
        { semester: "spring", courses: made.trays[1]!, blockedTimes: made.blockedTimes[1]! },
      ],
      order,
    });

    const found = generated.candidates.map((year) => [
      year.blockedMinutes,
      -year.freeDays,
      year.gapMinutes,
      year.earliestStart === null ? -Infinity : -minutes(year.earliestStart),
    ]);
    expect(generated.stopped).toBeNull();
    expect(ranked(found)).toEqual(ranked(every).slice(0, 5));
    // best first, and no year twice
    expect(found.map((row) => at.map((column) => row[column]))).toEqual(ranked(found));
    expect(new Set(numbers(generated)).size).toBe(found.length);
    // and each is one of the Groups it names, with one Group of a Year-long Offering for both
    for (const { weeks } of generated.candidates) {
      const long = weeks.map(({ choices }) =>
        choices.filter(({ courseNumber, groupNumber }) => "YE".includes(courseNumber) && Number(groupNumber) < 10),
      );
      expect(long[0]).toEqual(long[1]);
    }
  });
});

describe("the limits", () => {
  const many = (courseNumber: string, semester: Semester) =>
    course(offered(courseNumber, [semester], ...Array.from({ length: 12 }, (_, index) => group(String(index + 1).padStart(2, "0")))));
  const fall = ["A", "B", "C", "D", "E"].map((name) => many(name, "fall"));
  const spring = ["P", "Q", "R", "S", "T"].map((name) => many(name, "spring"));

  it("stop the whole search, with a week found for both Semesters", () => {
    const iterations = run(fall, spring, { limits: { maxIterations: 1_000, maxMillis: 1_000, now: () => 0 } });
    expect(iterations.stopped).toBe("iterations");
    expect(iterations.candidates).toHaveLength(5);
    expect(iterations.candidates[0]!.weeks.map(({ choices }) => choices.length)).toEqual([5, 5]);

    let millis = 0;
    const time = run(fall, spring, { limits: { maxIterations: 1_000_000, maxMillis: 1_000, now: () => millis++ } });
    expect(time.stopped).toBe("time");
    expect(time.candidates).toHaveLength(5);
  });

  /** #593: seven Courses a Semester with Groups all over the week, one of them Year-long, as hard Trays have. */
  it("leave a year no worse than the two Semesters searched alone with them, where those agree", () => {
    const limits = { maxIterations: 3_000, maxMillis: 1_000, now: () => 0 };
    const order: GeneratorKey[] = ["blocked-time", "free-days", "gaps", "start"];
    const sum = (a: WeekTotals, b: WeekTotals): WeekTotals => ({
      blockedMinutes: a.blockedMinutes + b.blockedMinutes,
      freeDays: a.freeDays + b.freeDays,
      gapMinutes: a.gapMinutes + b.gapMinutes,
      earliestStart: startMinutes(a) < startMinutes(b) ? a.earliestStart : b.earliestStart,
    });
    let agreed = 0;
    let better = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const pick = random(seed * 7919);
      const meets = (semester: Semester) => {
        const start = 8 + pick(10);
        return meeting(semester, (["sunday", "monday", "tuesday", "wednesday", "thursday"] as const)[pick(5)]!, clock(start), clock(start + 2));
      };
      const given = (name: string, count: number, semesters: Semester[]) =>
        course(offered(name, semesters, ...Array.from({ length: count }, (_, index) => group(String(index + 1), ...semesters.map(meets)))));
      const long = given("Y", 2, [...HALVES]);
      const trays = HALVES.map((semester) => [long, ...["A", "B", "C", "D", "E", "F"].map((name) => given(name + semester, 6, [semester]))]);

      const year = run(trays[0]!, trays[1]!, { limits, order });
      expect(year.stopped).toBe("iterations");
      const alone = HALVES.map(
        (semester, which) => generateCandidates({ semester, courses: trays[which]!, blockedTimes: [], limits, order }).candidates[0],
      );
      const groupOfLong = alone.map((week) => week?.choices.find(({ courseNumber }) => courseNumber === "Y")?.groupNumber);
      if (alone[0] === undefined || alone[1] === undefined || groupOfLong[0] !== groupOfLong[1]) continue;
      agreed += 1;
      const separate = sum(alone[0], alone[1]);
      expect(year.candidates).not.toEqual([]);
      expect(ranksBefore(separate, year.candidates[0]!, order), `seed ${seed}`).toBe(false);
      if (ranksBefore(year.candidates[0]!, separate, order)) better += 1;
      // and no year is listed twice, once from each way it is found
      const listed = year.candidates.map(({ weeks }) => JSON.stringify(weeks.map(({ choices }) => choices)));
      expect(new Set(listed).size).toBe(listed.length);
    }
    expect(agreed).toBeGreaterThan(10);
    expect(better).toBeGreaterThan(0);
  });

  it("leave time for the second Semester when the first alone would use it all", () => {
    const days = ["sunday", "monday", "tuesday", "wednesday", "thursday"] as const;
    const apart = (name: string) =>
      course(offered(name, ["fall"], ...days.flatMap((day) => [8, 9].map((hour) => group(`${day}${hour}`, meeting("fall", day, clock(hour), clock(hour + 1)))))));
    let millis = 0;
    const generated = run(["A", "B", "C", "D", "E", "F", "G"].map(apart), spring.slice(0, 1), {
      limits: { maxIterations: 1_000_000, maxMillis: 300, now: () => millis++ },
    });
    expect(generated.stopped).toBe("time");
    expect(generated.candidates).not.toEqual([]);
  });

  it("list a week alone with a Course not Year-long, though it is given Year-long too", () => {
    // ten Year-long Groups come first and use up the search of both Semesters
    const long = Array.from({ length: 10 }, (_, at) =>
      group(`Y${at}`, ...HALVES.map((semester) => meeting(semester, "sunday", clock(8 + at), clock(9 + at)))),
    );
    const either = course(offered("X", [...HALVES], ...long), offered("X", ["fall"], group("F")));
    const generated = run([either, ...fall], spring, { limits: { maxIterations: 1_000, maxMillis: 1_000, now: () => 0 } });
    expect(generated.stopped).toBe("iterations");
    expect(generated.candidates[0]!.weeks[0].choices).toContainEqual(expect.objectContaining({ courseNumber: "X", groupNumber: "F" }));
  });

  it("are for both Semesters together, and not multiplied", () => {
    // 12 + 144 a Semester and 2 more for each alone, where pairing them would take thousands
    const generated = run(fall.slice(0, 2), spring.slice(0, 2), {
      limits: { maxIterations: 316, maxMillis: 1_000, now: () => 0 },
    });
    expect(generated.stopped).toBeNull();
  });

  it("do not keep the first choice of a Year-long Group to itself", () => {
    // beside 01 every week of Fall is a long search, and 02 is the free one
    const long = course(
      offered(
        "Y",
        ["fall", "spring"],
        group("01", meeting("fall", "sunday", "08:00", "09:00")),
        group("02"),
      ),
    );
    const generated = run([long, ...fall], spring, { limits: { maxIterations: 2_000, maxMillis: 1_000, now: () => 0 } });
    expect(generated.stopped).toBe("iterations");
    expect(generated.candidates[0]!.weeks[0].choices[0]).toMatchObject({ groupNumber: "02" });
  });
});
