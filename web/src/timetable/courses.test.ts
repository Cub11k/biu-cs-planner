import { describe, expect, it } from "vitest";
import type { Offering } from "./catalog.ts";
import { clashingCourses, missingLessonType, namedClashes, semesterCredits, timesSaid, type MovedPick } from "./courses.ts";
import type { Clash, TrayEntry } from "./picks.ts";

/** What the Timetable reads off the server's answers about its Courses (#484). Fixture data is invented. */
const entry = (courseNumber: string, over: Partial<TrayEntry> = {}): TrayEntry =>
  ({ courseNumber, origins: ["added"], known: true, chips: [], complete: false, ...over }) as TrayEntry;

const offering = (courseNumber: string, total: number | undefined, semesters: Offering["semesters"] = ["fall"]): Offering => ({
  courseNumber,
  nameHebrew: courseNumber,
  credits: total === undefined ? { known: false } : { known: true, total },
  semesters,
  groups: [],
  exams: { known: false, sittings: [] },
});

it("asks for the lecture before the tirgul, whatever order the chips come in", () => {
  const chips = [{ lessonType: "תרגיל" }, { lessonType: "הרצאה" }] as TrayEntry["chips"];
  expect(missingLessonType(entry("89-110", { chips }))).toBe("הרצאה");
  expect(missingLessonType(entry("89-110", { chips: [chips[0]!, { lessonType: "הרצאה", groupNumber: "01" }] }))).toBe("תרגיל");
});

it("asks for nothing of a Course that has all it needs, or whose needs are not known", () => {
  const chips = [{ lessonType: "הרצאה" }] as TrayEntry["chips"];
  expect(missingLessonType(entry("89-110", { chips, complete: null }))).toBeUndefined();
  expect(missingLessonType(entry("89-110", { chips: [], complete: true }))).toBeUndefined();
});

it("adds up the credits, a Year-long Course's by half", () => {
  const tray = [entry("89-110"), entry("89-120")];
  expect(semesterCredits(tray, [offering("89-110", 5), offering("89-120", 6, ["fall", "spring"])])).toBe(8);
});

it("gives no sum with one Course's credits not known, or its Offering not in the Catalog", () => {
  const tray = [entry("89-110"), entry("89-120")];
  expect(semesterCredits(tray, [offering("89-110", 5), offering("89-120", undefined)])).toBeUndefined();
  expect(semesterCredits(tray, [offering("89-110", 5)])).toBeUndefined();
});

it("counts a Course of several Offerings by what they agree on, and not at all when they do not", () => {
  const tray = [entry("89-110")];
  const [fall, year] = [offering("89-110", 4), offering("89-110", 4, ["fall", "spring"])];
  expect(semesterCredits(tray, [fall, { ...fall }])).toBe(4);
  expect(semesterCredits(tray, [fall, year])).toBeUndefined();
});

it("names a Clash once however many Meetings make it, and each pair on its own", () => {
  const group = (courseNumber: string) => ({ courseNumber, lessonType: "הרצאה", number: "01" });
  const blockedTime = { semester: "fall", day: "sunday", start: "08:00", end: "20:00", label: "work" } as const;
  const meetings = (first: string, second: string) =>
    ({ kind: "meeting-meeting", first: { group: group(first) }, second: { group: group(second) } }) as unknown as Clash;
  const blocked = (courseNumber: string, blockedTimeIndex: number) =>
    ({ kind: "meeting-blocked", group: group(courseNumber), blockedTime, blockedTimeIndex }) as unknown as Clash;

  const named = namedClashes([
    meetings("89-110", "89-120"),
    meetings("89-110", "89-120"),
    blocked("89-130", 0),
    blocked("89-130", 0),
    blocked("89-130", 1),
  ]);
  expect(named.map((clash) => clash.with)).toEqual([{ group: group("89-120") }, { label: "work" }, { label: "work" }]);
  expect([...clashingCourses(named)]).toEqual(["89-110", "89-120", "89-130"]);
});

describe("the times of a moved Pick (#586)", () => {
  const plain = (said: { before: string; after: string }) =>
    Object.values(said).map((text) => text.replace(/[\u2066-\u2069]/g, ""));
  const fall = { semester: "fall", day: "sunday", start: "10:00", end: "12:00" } as const;
  const spring = { semester: "spring", day: "monday", start: "10:00", end: "12:00" } as const;
  const moved = (before: MovedPick["before"], after: MovedPick["after"]): MovedPick => ({
    kind: "moved", courseNumber: "89-110", lessonType: "הרצאה", groupNumber: "01", before, after, clashes: [],
  });

  it("says the Semester only when one that is not shown changed, and that Semester alone", () => {
    const later = { ...spring, start: "12:00", end: "14:00" };
    const change = moved([fall, spring], [fall, later]);
    expect(plain(timesSaid("en", change, "fall"))).toEqual(["Semester B, Monday 10:00–12:00", "Semester B, Monday 12:00–14:00"]);
    expect(plain(timesSaid("en", change, "spring"))).toEqual(["Monday 10:00–12:00", "Monday 12:00–14:00"]);
  });

  it("says that a Group has no fixed time now", () => {
    expect(plain(timesSaid("en", moved([fall], []), "fall"))).toEqual(["Sunday 10:00–12:00", "no fixed time"]);
  });
});
