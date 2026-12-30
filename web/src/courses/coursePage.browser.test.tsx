/// <reference types="@vitest/browser-playwright" />
/**
 * The page of one Course as a student meets it (#565): each of its parts in both languages, with its empty
 * and its unknown state; and opening it from the list and coming back to the list as it was left. What a
 * Program says of a Course is `app/src/courses.test.ts`'s. Fixture data is invented (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../index.css";
import { AppShell } from "../AppShell.tsx";
import { t, type Language } from "../i18n/strings.ts";
import { SCREENS } from "../screens.tsx";
import { group, installFakeCoursesApi, json, meeting, offering, type FakeCoursesApi } from "./fakeCoursesApi.ts";

const TODAY = new Date(2026, 9, 15);
const LECTURE = "הרצאה";
const TIRGUL = "תרגיל";
const YEAR = { semesters: ["fall", "spring"] as Array<"fall" | "spring"> };
const sitting = (moed: string, date: string, time: string) => ({ moed, date, time });

const STRUCTURES = offering(
  "89-220",
  "Invented Structures",
  [
    group("02", LECTURE, [meeting("monday", "10:00", "12:00"), meeting("wednesday", "08:00", "09:00")], ["ד\"ר מומצאת", "פרופ' מומצא"]),
    group("01", LECTURE, [meeting("sunday", "10:00", "12:00")]),
    group("01", TIRGUL),
  ],
  { exams: { known: true, sittings: [sitting("מועד ב'", "2027-02-25", "13:00"), sitting("מועד א'", "2027-01-28", "09:00")] } },
);
const INTRO = offering("89-110", "Invented Intro", [group("01", LECTURE, [meeting("sunday", "08:00", "10:00")])]);
/** Two Offerings in the Fall, one of them over the year. */
const WORKSHOP = [
  offering("89-140", undefined, [group("01", "סדנה", [meeting("sunday", "16:00", "18:00")])], { exams: { known: true, sittings: [] } }),
  offering("89-140", undefined, [group("02", "סדנה", [meeting("monday", "16:00", "18:00", "spring")])], {
    ...YEAR,
    exams: { known: true, sittings: [sitting("מועד א'", "2027-02-01", "09:00")] },
  }),
];
/** Enough of them for the list to be scrolled, and enough Groups for a page of one to be. */
const OTHERS = Array.from({ length: 40 }, (_, index) =>
  offering(`89-${1000 + index}`, `Invented Other ${index}`, Array.from({ length: 60 }, (_, at) => group(String(at + 1), LECTURE))),
);

const text = (en: string) => ({ he: `${en} בעברית`, en });
const program = (requirementsFile: string, extra: object = {}) => ({
  requirementsFile,
  status: "read",
  program: { id: requirementsFile, name: text(`Program ${requirementsFile}`) },
  listed: true,
  requirements: [],
  ...extra,
});
const NAMES = [
  { courseNumber: "89-110", name: text("Named Intro"), credits: 5 },
  { courseNumber: "88-999", name: text("Named Elsewhere") },
];
const served = (programs: object[], courses: object[] = NAMES) => ({ programs, courses, warnings: [] });

let fake: FakeCoursesApi;
let host: HTMLElement | undefined;
let root: Root | undefined;
let startedAt: string;

beforeEach(() => {
  startedAt = location.pathname + location.search + location.hash;
  fake = installFakeCoursesApi({ 2027: [INTRO, STRUCTURES, ...WORKSHOP, ...OTHERS] });
});
const unmount = (): void => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
};
afterEach(() => {
  unmount();
  fake.restore();
  history.replaceState(null, "", startedAt);
  document.documentElement.dir = "ltr";
});

async function mount(at: string, options: { language?: Language; width?: number } = {}): Promise<void> {
  unmount();
  await page.viewport(options.width ?? 1440, 900);
  history.replaceState(null, "", at);
  document.documentElement.dir = options.language === "he" ? "rtl" : "ltr";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  root.render(<AppShell screens={SCREENS} language={options.language ?? "en"} onLanguage={() => undefined} today={TODAY} />);
}

const FALL = "/courses?year=2027&semester=fall";
const section = (name: string): HTMLElement => host!.querySelector<HTMLElement>(`[data-course-section="${name}"]`)!;
/** Waits for the page of a Course with both of its reads drawn. */
const drawn = (language: Language = "en"): Promise<void> =>
  vi.waitFor(() => {
    expect(section("prerequisites").textContent).not.toContain(t(language, "courseProgramsReading"));
    expect(host!.querySelector("main")!.textContent).not.toContain(t(language, "catalogLoading"));
  });
const heading = (): HTMLElement => host!.querySelector<HTMLElement>("h1")!;
/** What is said without the marks that keep a name whole in a line of the other direction. */
const said = (element: Element): string => element.textContent!.replace(/[\u2066-\u2069]/g, "");

it.each(["en", "he"] as const)("says the Course, its Groups by Lesson Type and its Exams in date order, in %s", async (language) => {
  fake.courses["89-220"] = served([program("cs", { credits: 6 })]);
  // whatever the filters were, every Group is shown
  await mount(`${FALL}&day=sunday&course=89-220`, { language });
  await drawn(language);
  const [name, other] = language === "en" ? ["Invented Structures", "קורס 89-220"] : ["קורס 89-220", "Invented Structures"];
  expect(said(heading()).trim()).toBe(name);
  expect(host!.querySelector("[data-other-name]")!.textContent).toBe(other);
  expect(host!.querySelector("[data-course-facts]")!.textContent).toContain(`89-220 · ${t(language, "courseCredits", { count: 6 })}`);
  expect(document.activeElement).toBe(heading());

  expect([...section("groups").querySelectorAll("h3")].map(said)).toEqual([t(language, "lessonLecture"), t(language, "lessonTirgul")]);
  const groups = [...section("groups").querySelectorAll("[data-course-group]")].map(said);
  expect(groups).toHaveLength(3);
  expect(groups[0]).toBe(`${t(language, "sunday")} 10:00–12:00${t(language, "groupNumber", { number: "01" })}`);
  expect(groups[1]).toBe(
    `${t(language, "monday")} 10:00–12:00, ${t(language, "wednesday")} 08:00–09:00ד"ר מומצאת, פרופ' מומצא, ${t(language, "groupNumber", { number: "02" })}`,
  );
  expect(groups[2]).toContain(t(language, "noFixedTime"));

  const exams = [...section("exams").querySelectorAll("li")].map(said);
  expect(exams[0]).toContain(t(language, "examMoedA"));
  expect(exams[0]).toContain("09:00");
  expect(exams[0]).toContain("2027");
  expect(exams[1]).toContain(t(language, "examMoedB"));
  expect(exams).toHaveLength(2);
  expect(fake.written).toEqual([]);
});

it.each(["en", "he"] as const)("keeps each Offering of a Course apart, and says whose Exams are the whole year's, in %s", async (language) => {
  await mount(`${FALL}&course=89-140`, { language });
  await drawn(language);
  // no English name, so there is one name to say
  expect(host!.querySelector("[data-other-name]")).toBeNull();
  const [first, second] = [...section("groups").querySelectorAll("[data-offering]")];
  expect(first!.querySelector("h3")!.textContent).toContain(t(language, "semesterFall"));
  expect(second!.querySelector("h3")!.textContent).toContain(t(language, "trayYearLong"));
  expect(said(first!)).toContain("16:00–18:00");
  expect(second!.querySelectorAll("[data-course-group]")).toHaveLength(1);
  // it meets, though not in this Semester
  expect(second!.textContent).not.toContain(t(language, "noFixedTime"));
  expect(said(second!)).toContain(t(language, "courseGroupElsewhere", { semester: t(language, "semesterFall") }));
  expect(first!.querySelector("h4")!.textContent).toBe(t(language, "lessonWorkshop"));

  const [none, year] = [...section("exams").querySelectorAll("[data-offering]")];
  expect(none!.textContent).toContain(t(language, "courseExamsNone"));
  expect(year!.textContent).toContain(t(language, "courseExamsYear"));

  fake.catalogs[2027]!.push(offering("89-150", "Invented Empty", []));
  await mount(`${FALL}&course=89-150`, { language });
  await drawn(language);
  expect(section("groups").textContent).toContain(t(language, "courseNoGroups"));

  // not known is not none
  await mount(`${FALL}&course=89-110`, { language });
  await drawn(language);
  expect(section("exams").textContent).toContain(t(language, "courseExamsUnknown"));
  expect(section("exams").textContent).not.toContain(t(language, "courseExamsNone"));
});

const TREE = {
  kind: "allOf",
  of: [
    { kind: "passed", course: "89-110", minGrade: 70 },
    {
      kind: "anyOf",
      of: [
        { kind: "passed", course: "88-999", allowConcurrent: true },
        { kind: "set", set: "first-year", name: text("First year"), courses: ["89-110", "88-999"], allowConcurrent: true },
        { kind: "set", set: "unnamed", courses: [] },
      ],
    },
    { kind: "manual", text: text("Approval") },
  ],
};

it.each(["en", "he"] as const)("says the Prerequisites as nested lists, each named all of or any of, in %s", async (language) => {
  fake.courses["89-220"] = served([program("cs", { prerequisites: TREE })]);
  await mount(`${FALL}&course=89-220`, { language });
  await drawn(language);
  const label = (list: Element): string => document.getElementById(list.getAttribute("aria-labelledby")!)!.textContent!;
  const [all, any] = [...section("prerequisites").querySelectorAll("ul")];
  expect(label(all!)).toBe(t(language, "courseAllOf"));
  expect(label(any!)).toBe(t(language, "courseAnyOf"));
  expect(all!.contains(any!)).toBe(true);

  const named = (en: string): string => (language === "en" ? en : `${en} בעברית`);
  const [passed, , manual] = [...all!.children];
  expect(said(passed!)).toBe(`89-110 ${named("Named Intro")}, ${t(language, "courseMinGrade", { grade: 70 })}`);
  expect(said(manual!)).toBe(named("Approval"));
  const [concurrent, set, unnamed] = [...any!.children];
  expect(said(concurrent!)).toBe(`88-999 ${named("Named Elsewhere")}, ${t(language, "courseConcurrent")}`);
  // the Semester's Catalog has the first of them alone
  expect(passed!.querySelector("a")!.getAttribute("href")).toBe(`${FALL}&course=89-110`);
  expect(concurrent!.querySelector("a")).toBeNull();

  const summary = set!.querySelector("summary")!;
  expect(said(summary)).toBe(`${named("First year")}, ${t(language, "courseConcurrent")}`);
  expect(set!.querySelector("details")!.open).toBe(false);
  summary.focus();
  await userEvent.keyboard("{Enter}");
  expect(set!.querySelector("details")!.open).toBe(true);
  expect(label(set!.querySelector("ul")!)).toBe(t(language, "courseAllOf"));
  expect([...set!.querySelectorAll("li")].map(said)).toEqual([`89-110 ${named("Named Intro")}`, `88-999 ${named("Named Elsewhere")}`]);
  expect(unnamed!.textContent).toContain("unnamed");
  expect(unnamed!.textContent).toContain(t(language, "courseSetUnknown"));
});

it.each(["en", "he"] as const)("says what each Program of a double major says, and one that cannot be read beside them, in %s", async (language) => {
  fake.courses["89-220"] = served([
    program("cs", {
      countsAs: "89-110",
      requirements: [{ id: "core", name: text("Core") }, { id: "intro", course: "89-110" }],
    }),
    program("math", { listed: false, incomplete: true }),
    { requirementsFile: "gone", status: "missing" },
  ]);
  await mount(`${FALL}&course=89-220`, { language });
  await drawn(language);
  const named = (en: string): string => (language === "en" ? en : `${en} בעברית`);
  const programs = (name: string): string[] => [...section(name).querySelectorAll("[data-course-program]")].map(said);

  const [cs, math, gone] = programs("prerequisites");
  expect(cs).toContain(named("Program cs"));
  expect(cs).toContain(t(language, "coursePrerequisitesNone"));
  expect(math).toContain(named("Program math"));
  expect(math).toContain(t(language, "coursePrerequisitesUnknown"));
  expect(math).not.toContain(t(language, "coursePrerequisitesNone"));
  expect(math).toContain(t(language, "courseProgramIncomplete"));
  expect(cs).not.toContain(t(language, "courseProgramIncomplete"));
  expect(gone).toContain(t(language, "progressProgramMissing", { file: "gone" }));

  const [toward, toNone, alsoGone] = programs("counts-toward");
  expect(toward).toContain(t(language, "courseCountsAs", { course: `89-110 ${named("Named Intro")}` }));
  expect([...section("counts-toward").querySelectorAll("li")].map(said)).toEqual([named("Core"), `89-110 ${named("Named Intro")}`]);
  expect(toNone).toContain(t(language, "courseCountsNone"));
  expect(alsoGone).toContain(t(language, "progressProgramMissing", { file: "gone" }));
  // no Program gives credits, and the Catalog's 99 are hours
  expect(host!.querySelector("[data-course-facts]")!.textContent).toContain(t(language, "courseCreditsUnknown"));
  expect(host!.textContent).not.toContain("99 ");
});

it.each(["en", "he"] as const)("sends a student with no Program to choose one, in %s", async (language) => {
  fake.courses["89-110"] = served([]);
  await mount(`${FALL}&course=89-110`, { language });
  await drawn(language);
  for (const name of ["prerequisites", "counts-toward"]) {
    expect(section(name).textContent).toContain(t(language, "courseNoProgram"));
    expect(section(name).querySelector("a")!.getAttribute("href")).toBe("/progress");
  }
  // known all the same from a Requirements File nobody chose
  expect(host!.querySelector("[data-course-facts]")!.textContent).toContain(t(language, "courseCredits", { count: 5 }));
});

it.each(["en", "he"] as const)("never draws a read that failed as nothing said, in %s", async (language) => {
  fake.instead["/api/courses/"] = () => json({ reason: "state-file-unreadable", warnings: [] }, 409);
  await mount(`${FALL}&course=89-110`, { language });
  await vi.waitFor(() => expect(section("prerequisites").textContent).toContain(t(language, "courseProgramsUnread")));
  expect(section("counts-toward").textContent).toContain(t(language, "courseProgramsUnread"));
  expect(host!.textContent).not.toContain(t(language, "courseNoProgram"));
  expect(host!.textContent).not.toContain(t(language, "courseCreditsUnknown"));
});

it.each(["en", "he"] as const)("opens a Course the Semester does not offer, with what the Programs know of it, in %s", async (language) => {
  fake.courses["88-999"] = served([program("cs", { requirements: [{ id: "core", name: text("Core") }] })]);
  await mount(`${FALL}&course=88-999`, { language });
  await drawn(language);
  expect(said(heading())).toContain("Named Elsewhere");
  const year = t(language, "academicYear", { first: "2026", second: "27" });
  expect(host!.querySelector("[data-not-offered]")!.textContent).toBe(
    t(language, "courseNotOffered", { semester: `${t(language, "semesterFall")}, ${year}` }),
  );
  expect(section("groups")).toBeNull();
  // one sentence, whose year is an element of its own, is not laid out as three rows
  expect(getComputedStyle(host!.querySelector("[data-not-offered]")!).display).toBe("block");
  expect(said(section("counts-toward"))).toContain("Core");

  // and one no Catalog can be asked about is not said to be not offered
  fake.catalogs = {};
  await mount(`${FALL}&course=88-999`, { language });
  await drawn(language);
  expect(host!.querySelector("[data-not-offered]")).toBeNull();
  expect(host!.textContent).toContain(t(language, "catalogMissing", { year }));
});

it.each(["back", "link"] as const)("returns to the list as it was left, by the %s", async (by) => {
  await mount(`${FALL}&search=invented&department=89`);
  await vi.waitFor(() => expect(host!.querySelectorAll("a[data-course]")).toHaveLength(42));
  const row = (): HTMLElement => host!.querySelector<HTMLElement>('a[data-course="89-1030"]')!;
  row().scrollIntoView({ block: "center" });
  const top = window.scrollY;
  expect(top).toBeGreaterThan(500);
  row().click();

  await vi.waitFor(() => expect(said(heading()).trim()).toBe("Invented Other 30"));
  expect(document.activeElement).toBe(heading());
  expect(window.scrollY).toBe(0);
  if (by === "back") history.back();
  else host!.querySelector<HTMLElement>("[data-course-back]")!.click();

  await vi.waitFor(() => expect(document.activeElement).toBe(row()));
  // the browser puts a history entry back where it was too, a moment later
  for (let frame = 0; frame < 5; frame++) await new Promise(requestAnimationFrame);
  expect(window.scrollY).toBe(top);
  expect(location.search).toBe("?year=2027&semester=fall&search=invented&department=89");
  expect(host!.querySelector<HTMLInputElement>('[data-filter="search"]')!.value).toBe("invented");
});

it("goes from a Course to its Prerequisite and back, a page at a time, and to the list from either", async () => {
  fake.courses["89-220"] = served([program("cs", { prerequisites: TREE })]);
  await mount(`${FALL}&department=89`);
  await vi.waitFor(() => expect(host!.querySelector('a[data-course="89-220"]')).not.toBeNull());
  host!.querySelector<HTMLElement>('a[data-course="89-220"]')!.click();
  await vi.waitFor(() => expect(host!.querySelector('[data-course-link="89-110"]')).not.toBeNull());
  host!.querySelector<HTMLElement>('[data-course-link="89-110"]')!.click();
  await vi.waitFor(() => expect(said(heading()).trim()).toBe("Invented Intro"));
  expect(location.search).toBe("?year=2027&semester=fall&department=89&course=89-110");
  history.back();
  await vi.waitFor(() => expect(said(heading()).trim()).toBe("Invented Structures"));
  history.forward();
  await vi.waitFor(() => expect(said(heading()).trim()).toBe("Invented Intro"));
  host!.querySelector<HTMLElement>("[data-course-back]")!.click();
  await vi.waitFor(() => expect((document.activeElement as HTMLElement).dataset.course).toBe("89-220"));
  expect(location.search).toBe("?year=2027&semester=fall&department=89");
});

it("goes from a Course to the whole list by the bar's own link, and back to the Course (#568)", async () => {
  await mount(`${FALL}&department=89&course=89-220`);
  await drawn();
  const entries = history.length;
  const press = (): void => host!.querySelector<HTMLElement>('nav a[data-screen="/courses"]')!.click();
  press();
  await vi.waitFor(() => expect(host!.querySelector('a[data-course="89-220"]')).not.toBeNull());
  expect(host!.querySelector("[data-course-page]")).toBeNull();
  expect(location.pathname + location.search).toBe("/courses");
  expect(host!.querySelector<HTMLSelectElement>('[data-filter="department"]')!.value).toBe("");
  // already there, so a second press is no place to come back from
  press();
  expect(history.length).toBe(entries + 1);

  history.back();
  await vi.waitFor(() => expect(said(heading()).trim()).toBe("Invented Structures"));
  expect(location.search).toBe("?year=2027&semester=fall&department=89&course=89-220");
});

it("links to the Timetable of the Semester and to the Plan", async () => {
  await mount("/courses?year=2027&semester=spring&course=89-140");
  await drawn();
  expect(host!.querySelector("[data-timetable-link]")!.getAttribute("href")).toBe("/?year=2027&semester=spring");
  expect(host!.querySelector("[data-plan-link]")!.getAttribute("href")).toBe("/plan");
});

it.each(["en", "he"] as const)("has an outline of headings and fits a phone's width, in %s", async (language) => {
  fake.courses["89-140"] = served([program("cs", { prerequisites: TREE }), program(`math${"long".repeat(20)}`, { requirements: [{ id: "x".repeat(80) }] })]);
  await mount(`${FALL}&course=89-140`, { language, width: 390 });
  await drawn(language);
  for (const details of host!.querySelectorAll("details")) details.open = true;
  const levels = [...host!.querySelectorAll("main :is(h1, h2, h3, h4)")].map(({ tagName }) => Number(tagName[1]));
  expect(levels[0]).toBe(1);
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  levels.forEach((level, index) => expect(level - (levels[index - 1] ?? 0)).toBeLessThanOrEqual(1));
  expect(document.documentElement.scrollWidth).toBe(390);
});
