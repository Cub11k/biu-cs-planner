import { expect, it } from "vitest";
import { namesFor } from "./names.ts";

/** #462: what a Course, a Requirement and a Program are called, and what is said when nobody named one. */
const COURSES = [
  { courseNumber: "89-110", name: { he: "מבוא", en: "Intro" } },
  { courseNumber: "89-111", name: { he: "מבנים" } },
  { courseNumber: "89-112", name: { he: "חדו״א", en: " " } },
  { courseNumber: "89-113", name: { he: "" } },
];
const program = (requirementsFile: string, id: string, name: { he: string; en?: string }, requirements: object[] = []) =>
  ({ requirementsFile, program: { id, name }, requirements }) as Parameters<typeof namesFor>[2][number];
const CS = program("cs-2027", "cs", { he: "מדעי המחשב", en: "Computer Science" }, [
  { id: "seminar", name: { he: "סמינריון", en: "Seminar" } },
  { id: "intro", course: "89-110" },
  { id: "new", course: "10-001" },
  { id: "bare" },
  { id: "blank", name: { he: "", en: "" }, course: "89-111" },
  { id: "shared", name: { he: "אנגלית", en: "English" } },
]);
const MATH = program("math-2027", "math", { he: "" }, [{ id: "shared", name: { he: "עברית", en: "Hebrew" } }]);

const isolated = (name: string): string => `\u2068${name}\u2069`;

it("says a Course by number and name, in the other language before none, and by number alone", () => {
  const { course } = namesFor("en", COURSES, []);
  expect(["89-110", "89-111", "89-112", "89-113", "10-001"].map(course)).toEqual([
    isolated("89-110 Intro"),
    isolated("89-111 מבנים"),
    isolated("89-112 חדו״א"),
    "89-113",
    "10-001",
  ]);
  expect(namesFor("he", COURSES, []).course("89-110")).toBe(isolated("89-110 מבוא"));
});

it("says a Requirement by its name, its Course, or its id, and never a blank", () => {
  const { requirement } = namesFor("en", COURSES, [CS]);
  expect(["seminar", "intro", "new", "bare", "blank", "gone"].map((id) => requirement(id, "cs-2027"))).toEqual([
    isolated("Seminar"),
    isolated("89-110 Intro"),
    "10-001",
    "bare",
    isolated("89-111 מבנים"),
    "gone",
  ]);
});

it("reads an id in the file it is of, and names it neither way when no file is given and two differ", () => {
  const { requirement } = namesFor("en", COURSES, [CS, MATH]);
  expect(requirement("shared", "math-2027")).toBe(isolated("Hebrew"));
  expect(requirement("shared")).toBe("shared");
  expect(requirement("seminar")).toBe(isolated("Seminar"));
});

it("says a Program by its name, by its file when it has none, and tells two files of one apart", () => {
  const { program: said } = namesFor("en", [], [CS, MATH]);
  expect(["cs-2027", "cs", "math-2027", "gone"].map(said)).toEqual([
    isolated("Computer Science"),
    isolated("Computer Science"),
    "math-2027",
    "gone",
  ]);
  const older = { ...CS, requirementsFile: "cs-2026" };
  expect(namesFor("en", [], [CS, older]).program("cs-2026")).toBe(`${isolated("Computer Science")} (cs-2026)`);
});
