import { expect, it } from "vitest";
import type { Day, Group, Meeting, Offering, Semester } from "../timetable/catalog.ts";
import { findCourses, knownFilters, NO_FILTERS, type Filters } from "./search.ts";

/** Which Courses the search and the filters list (#564). Every Course is invented (ADR-0006). */
const meeting = (day: Day, start: string, end: string, semester: Semester = "fall"): Meeting => ({ semester, day, start, end });
const group = (lessonType: string, ...meetings: Meeting[]): Group => ({ number: "01", lessonType, lecturers: [], meetings });
const offering = (courseNumber: string, groups: Group[], extra: Partial<Offering> = {}): Offering => ({
  courseNumber,
  nameHebrew: `קורס ${courseNumber}`,
  credits: { known: false },
  semesters: ["fall"],
  groups,
  exams: { known: false, sittings: [] },
  ...extra,
});
const LECTURE = "הרצאה";
const TIRGUL = "תרגיל";

const found = (offerings: Offering[], filters: Partial<Filters>, semester: Semester = "fall") =>
  findCourses(offerings, semester, { ...NO_FILTERS, ...filters }).map(({ courseNumber, matching, groups }) => `${courseNumber} ${matching}/${groups}`);

const ALGEBRA = offering("88-101", [group(LECTURE, meeting("sunday", "10:00", "12:00"), meeting("tuesday", "14:00", "16:00"))], {
  nameEnglish: "Invented Algebra",
});
const INTRO = offering("89-110", [
  group(LECTURE, meeting("monday", "10:00", "12:00")),
  group(TIRGUL, meeting("sunday", "16:00", "18:00")),
]);
const ONLINE = offering("89-120", [group(LECTURE)]);
const BARE = offering("89-130", []);
const ALL = [ALGEBRA, INTRO, ONLINE, BARE];

it("lists every Course when nothing is asked, one with no Groups too", () => {
  expect(found(ALL, {})).toEqual(["88-101 1/1", "89-110 2/2", "89-120 1/1", "89-130 0/0"]);
});

it.each<[string, Partial<Filters>, string[]]>([
  ["a number", { search: "89-11" }, ["89-110 2/2"]],
  ["an English name, in any case and with spaces around it", { search: " algebra " }, ["88-101 1/1"]],
  ["a Hebrew name", { search: "קורס 88" }, ["88-101 1/1"]],
  ["a department, whole", { department: "88" }, ["88-101 1/1"]],
  ["part of a department", { department: "8" }, []],
  ["a Lesson Type, an Untimed Group's too", { lessonType: LECTURE }, ["88-101 1/1", "89-110 1/2", "89-120 1/1"]],
  ["a day", { day: "sunday" }, ["88-101 1/1", "89-110 1/2"]],
  ["a day and the times of its Meetings, whatever the other days'", { day: "sunday", from: "10:00", until: "12:00" }, ["88-101 1/1"]],
  ["from a time, for every Meeting of the Semester", { from: "10:30" }, ["89-110 1/2"]],
  ["until a time, for every Meeting of the Semester", { until: "15:00" }, ["89-110 1/2"]],
  ["until midnight, which is the end of the day", { until: "00:00" }, ["88-101 1/1", "89-110 2/2"]],
  ["times no Meeting is inside", { from: "18:00", until: "20:00" }, []],
])("finds by %s", (_, filters, expected) => {
  expect(found(ALL, filters)).toEqual(expected);
});

it("asks the Lesson Type, the day and the times of one Group together", () => {
  // the lecture is on Monday and the tirgul on Sunday: no one Group is a lecture on Sunday
  expect(found([INTRO], { lessonType: LECTURE, day: "sunday" })).toEqual([]);
  expect(found([INTRO], { lessonType: TIRGUL, day: "sunday" })).toEqual(["89-110 1/2"]);
  expect(found([INTRO], { day: "sunday", until: "12:00" })).toEqual([]);
  // of one Group with two Meetings on the day, both are inside the times or it does not match
  const twice = offering("89-140", [group(LECTURE, meeting("sunday", "08:00", "10:00"), meeting("sunday", "18:00", "20:00"))]);
  expect(found([twice], { day: "sunday", until: "12:00" })).toEqual([]);
});

it("finds a Year-long Course by each Semester's own Meetings", () => {
  const year = offering("89-150", [group(LECTURE, meeting("sunday", "10:00", "12:00"), meeting("monday", "14:00", "16:00", "spring"))], {
    semesters: ["fall", "spring"],
  });
  expect(found([year], { day: "sunday" }, "fall")).toEqual(["89-150 1/1"]);
  expect(found([year], { day: "sunday" }, "spring")).toEqual([]);
  expect(found([year], { day: "monday", from: "14:00" }, "spring")).toEqual(["89-150 1/1"]);
  expect(found([year], { until: "12:00" }, "fall")).toEqual(["89-150 1/1"]);
});

it("lists a Course once over its Offerings, found by any of them, and counts the Groups of all", () => {
  const second = offering("89-110", [group(LECTURE, meeting("thursday", "08:00", "10:00"))], { nameEnglish: "Invented Again" });
  expect(found([INTRO, ALGEBRA, second], { search: "again" })).toEqual(["89-110 3/3"]);
  expect(found([INTRO, second], { day: "thursday" })).toEqual(["89-110 1/3"]);
});

it("ignores a department and a Lesson Type the Semester does not have", () => {
  const asked = { ...NO_FILTERS, department: "77", lessonType: "constructor", day: "sunday" as const };
  expect(knownFilters(asked, ALL)).toEqual({ ...NO_FILTERS, day: "sunday" });
  const had = { ...NO_FILTERS, department: "88", lessonType: TIRGUL };
  expect(knownFilters(had, ALL)).toEqual(had);
});
