/// <reference types="@vitest/browser-playwright" />
/**
 * The Tray (#283): a Course added from the Catalog, chips that fill when a Pick is made, an
 * incomplete mark that appears and clears, and a Course removed with its Picks.
 *
 * A browser, because what is under test is a click, an effect and a re-render. The API is the
 * fake in `./fakeTimetableApi.ts`, which keeps the revision guard the real server keeps and
 * derives the Tray as far as a page can see it.
 *
 * Fixture data is invented: 89-110 and 89-210 are real BIU course numbers, the names and times
 * are not, and no crawled data is committed to this repo (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../index.css";
import { t, type Language } from "../i18n/strings.ts";
import type { Offering } from "./catalog.ts";
import { addCourse, catalogRow, openCourse, showCourses } from "./driving.ts";
import { installFakeApi, type FakeApi, type FakeVariant } from "./fakeTimetableApi.ts";
import { TimetableScreen } from "./TimetableScreen.tsx";

const TODAY = new Date(2026, 9, 15);

/** A lecture and a tirgul, so it is complete only once both are picked. */
const INTRO: Offering = {
  courseNumber: "89-110",
  nameHebrew: "מבוא למדעי המחשב",
  nameEnglish: "Introduction to Computer Science",
  credits: { known: true, total: 5 },
  semesters: ["fall"],
  groups: [
    {
      number: "01",
      lessonType: "הרצאה",
      lecturers: [],
      meetings: [{ semester: "fall", day: "tuesday", start: "15:00", end: "18:00" }],
    },
    {
      number: "03",
      lessonType: "תרגיל",
      lecturers: [],
      meetings: [{ semester: "fall", day: "wednesday", start: "10:00", end: "12:00" }],
    },
  ],
  exams: { known: false, sittings: [] },
};

const DATA: Offering = {
  courseNumber: "89-210",
  nameHebrew: "מבני נתונים",
  nameEnglish: "Data Structures",
  credits: { known: true, total: 5 },
  semesters: ["fall"],
  groups: [
    {
      number: "01",
      lessonType: "הרצאה",
      lecturers: [],
      meetings: [{ semester: "fall", day: "sunday", start: "10:00", end: "12:00" }],
    },
  ],
  exams: { known: false, sittings: [] },
};

let fake: FakeApi;
let host: HTMLElement | undefined;
let root: Root | undefined;

function setUp(variants: FakeVariant[] = []): void {
  fake = installFakeApi({ offerings: [INTRO, DATA], variants });
}

beforeEach(() => setUp());

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  fake.restore();
});

function render(language: Language, workspaceChanges: number): void {
  root!.render(
    <TimetableScreen
      language={language}
      onLanguage={() => {}}
      today={TODAY}
      workspaceChanges={workspaceChanges}
    />,
  );
}

async function openWeek(language: Language = "en"): Promise<HTMLElement> {
  const mounted = document.createElement("div");
  host = mounted;
  document.body.append(mounted);
  root = createRoot(mounted);
  render(language, 0);
  // the Courses are listed once the State File has been read
  await vi.waitFor(() => {
    if (mounted.querySelector('[data-generator="toggle"]:not([disabled])') === null) throw new Error("the Tray is not there yet");
  });
  return mounted;
}

const until = (check: () => void) => vi.waitFor(check);

const entry = (mounted: HTMLElement, courseNumber: string): HTMLElement | null =>
  mounted.querySelector<HTMLElement>(`.tray-entry[data-course="${courseNumber}"]`);

const trayCourses = (mounted: HTMLElement): string[] =>
  [...mounted.querySelectorAll<HTMLElement>(".tray-entry")].map((li) => li.dataset.course ?? "");

/** What a row says is picked of its Course, and what it still needs. */
const says = (mounted: HTMLElement, courseNumber: string): [picked: string, needs: string | null | undefined] => [
  entry(mounted, courseNumber)?.querySelector("button .block")?.textContent ?? "no row",
  entry(mounted, courseNumber)?.querySelector("button > .tag")?.textContent,
];

const tile = (mounted: HTMLElement, detail: string): HTMLElement => {
  const found = [...mounted.querySelectorAll<HTMLElement>(".day-column .tile")].find((candidate) =>
    candidate.textContent?.includes(detail),
  );
  if (found === undefined) throw new Error(`no tile reading "${detail}"`);
  return found;
};

it("says there are no Courses, and adds one from the Catalog with nothing picked", async () => {
  const mounted = await openWeek();
  expect(mounted.textContent).toContain(t("en", "trayEmpty"));

  await addCourse(mounted, "89-110");

  // the Course just added is open, its Groups on the week
  await until(() => tile(mounted, "89-110 · Lecture · 01"));
  await until(() => expect(fake.labels).toHaveLength(1));
  await showCourses(mounted);
  await until(() => expect(trayCourses(mounted)).toEqual(["89-110"]));
  expect(fake.sent.find((request) => request.method === "POST")).toMatchObject({
    pathname: "/api/timetable/2027/fall/tray",
    body: { courseNumber: "89-110", basedOn: "v0" },
  });
  expect(says(mounted, "89-110")).toEqual([t("en", "trayNothingPicked"), "Pick: lecture"]);
  expect(entry(mounted, "89-110")?.textContent).toContain("Introduction to Computer Science");
  // added is added: the search has nothing left to do for this Course
  const row = await catalogRow(mounted, "89-110");
  expect(row.querySelector<HTMLButtonElement>("[data-tray-add]")!.disabled).toBe(true);
});

/** Adding opens the Course at once, so a Group of it can be pressed before the add is answered (#566). */
it("holds a Pick made while the Course is still being added, and sends it after", async () => {
  const mounted = await openWeek();
  let answer = (): void => {};
  fake.saveGate = new Promise((resolve) => (answer = resolve));
  await addCourse(mounted, "89-110");
  await until(() => tile(mounted, "89-110 · Lecture · 01"));
  tile(mounted, "89-110 · Lecture · 01").click();
  await until(() => expect(mounted.textContent).toContain(t("en", "picksHeldForReread")));

  fake.saveGate = undefined;
  answer();
  await until(() => expect(tile(mounted, "89-110 · Lecture · 01").classList.contains("is-picked")).toBe(true));
  expect(fake.sent.flatMap(({ method, body }) => (method === "POST" ? [body] : []))).toMatchObject([
    { courseNumber: "89-110", basedOn: "v0" },
    { groupNumber: "01", basedOn: "v1" },
  ]);
  expect(mounted.textContent).not.toContain(t("en", "picksStale"));
});

it("keeps a Course added when the week is read again", async () => {
  setUp([{ name: "A", primary: true, picks: [], tray: ["89-210"] }]);
  const mounted = await openWeek();
  await until(() => expect(trayCourses(mounted)).toEqual(["89-210"]));

  render("en", 1);

  await until(() =>
    expect(fake.sent.filter((request) => request.pathname === "/api/timetable/2027/fall").length).toBe(2),
  );
  expect(trayCourses(mounted)).toEqual(["89-210"]);
});

it("shows a Course's Groups as pencil options when its row is pressed", async () => {
  setUp([{ name: "A", primary: true, picks: [], tray: ["89-210"] }]);
  const mounted = await openWeek();
  await until(() => expect(trayCourses(mounted)).toEqual(["89-210"]));

  entry(mounted, "89-210")!.querySelector("button")!.click();

  await until(() => {
    const option = tile(mounted, "89-210 · Lecture · 01");
    expect(option.classList.contains("is-picked")).toBe(false);
  });
  expect(mounted.querySelector('[data-course-panel="89-210"]')).not.toBeNull();
});

it("says what is picked and what is next, until every Lesson Type is", async () => {
  const mounted = await openWeek();
  await addCourse(mounted, "89-110");
  // the answer, not the tile: a Pick made before it is held, and this is about one that is not (#396)
  await until(() => expect(mounted.querySelector("[data-tray-remove]")).not.toBeNull());

  tile(mounted, "89-110 · Lecture · 01").click();
  await until(() => expect(tile(mounted, "89-110 · Lecture · 01").classList.contains("is-picked")).toBe(true));
  await showCourses(mounted);
  await until(() => expect(says(mounted, "89-110")).toEqual(["Lecture 01", "Pick: tirgul"]));

  entry(mounted, "89-110")!.querySelector("button")!.click();
  await until(() => tile(mounted, "89-110 · Tirgul · 03"));
  tile(mounted, "89-110 · Tirgul · 03").click();
  await until(() => expect(tile(mounted, "89-110 · Tirgul · 03").classList.contains("is-picked")).toBe(true));
  await showCourses(mounted);
  await until(() => expect(says(mounted, "89-110")).toEqual(["Lecture 01, Tirgul 03", `✓${t("en", "trayReady")}`]));
  expect(entry(mounted, "89-110")?.dataset.complete).toBe("true");
});

it("puts a Course picked but never added in the Tray, because it is on the week", async () => {
  setUp([
    {
      name: "A",
      primary: true,
      tray: [],
      picks: [
        {
          courseNumber: "89-210",
          lessonType: "הרצאה",
          groupNumber: "01",
          meetings: [{ semester: "fall", day: "sunday", start: "10:00", end: "12:00" }],
        },
      ],
    },
  ]);
  const mounted = await openWeek();

  await until(() => expect(trayCourses(mounted)).toEqual(["89-210"]));
  expect(says(mounted, "89-210")[0]).toBe("Lecture 01");
});

it("removes a Course with its Picks, and its Groups leave the week", async () => {
  setUp([
    {
      name: "A",
      primary: true,
      tray: ["89-110"],
      picks: [
        {
          courseNumber: "89-110",
          lessonType: "הרצאה",
          groupNumber: "01",
          meetings: [{ semester: "fall", day: "tuesday", start: "15:00", end: "18:00" }],
        },
      ],
    },
  ]);
  const mounted = await openWeek();
  await until(() => expect(tile(mounted, "89-110 · Lecture · 01").classList.contains("is-picked")).toBe(true));

  (await openCourse(mounted, "89-110")).querySelector<HTMLButtonElement>('[data-tray-remove="89-110"]')!.click();

  // the panel closes with its Course, and the list has the place back
  await until(() => expect(mounted.querySelector("[data-add-course]")).not.toBeNull());
  await until(() => expect(trayCourses(mounted)).toEqual([]));
  expect(mounted.querySelectorAll(".day-column .tile")).toHaveLength(0);
  expect(fake.sent.find((request) => request.method === "DELETE")).toMatchObject({
    pathname: "/api/timetable/2027/fall/tray",
    body: { courseNumber: "89-110" },
  });
  expect(fake.labels).toEqual(["remove-from-tray"]);
});

it("lists a Course this Semester's Catalog does not have, saying what is not known", async () => {
  setUp([{ name: "A", primary: true, picks: [], tray: ["89-999"] }]);
  const mounted = await openWeek();

  await until(() => expect(trayCourses(mounted)).toEqual(["89-999"]));
  // and never that a Group is to be picked: what it needs is not known, so nothing is known to be missing
  expect(says(mounted, "89-999")[1]).toBe(t("en", "trayNotInCatalog"));
  expect(entry(mounted, "89-999")?.dataset.complete).toBe("unknown");
});

it("gives each Variant its own Tray", async () => {
  setUp([
    { name: "A", primary: true, picks: [], tray: ["89-110"] },
    { name: "B", primary: false, picks: [], tray: ["89-210"] },
  ]);
  const mounted = await openWeek();
  await until(() => expect(trayCourses(mounted)).toEqual(["89-110"]));

  mounted.querySelector<HTMLButtonElement>('[role="tab"][data-variant="B"]')!.click();

  await until(() => expect(trayCourses(mounted)).toEqual(["89-210"]));
});

it("lists the Courses in Hebrew, what they need said in Hebrew", async () => {
  setUp([{ name: "A", primary: true, picks: [], tray: ["89-110"] }]);
  const mounted = await openWeek("he");

  await until(() => expect(trayCourses(mounted)).toEqual(["89-110"]));
  expect(mounted.textContent).toContain(t("he", "trayHeading"));
  expect(entry(mounted, "89-110")?.textContent).toContain("מבוא למדעי המחשב");
  expect(entry(mounted, "89-110")?.textContent).toContain(t("he", "trayNothingPicked"));
  expect(says(mounted, "89-110")[1]).toBe(t("he", "trayPick", { lessonType: t("he", "lessonLecture") }));
});

/** A Course with two Offerings in Fall (#459), whose untimed Group both number 01. */
const PROJECT: Offering = {
  courseNumber: "89-100",
  nameHebrew: "פרויקט חונכות",
  nameEnglish: "Tutoring Project",
  credits: { known: true, total: 0 },
  semesters: ["fall", "spring"],
  groups: [
    { number: "01", lessonType: "הדרכה", lecturers: [], meetings: [] },
    {
      number: "02",
      lessonType: "הדרכה",
      lecturers: [],
      meetings: [{ semester: "fall", day: "monday", start: "10:00", end: "12:00" }],
    },
  ],
  exams: { known: false, sittings: [] },
};
const PROJECT_FALL: Offering = {
  ...PROJECT,
  semesters: ["fall"],
  groups: [
    { number: "01", lessonType: "הדרכה", lecturers: [], meetings: [] },
    {
      number: "03",
      lessonType: "הדרכה",
      lecturers: [],
      meetings: [{ semester: "fall", day: "thursday", start: "14:00", end: "16:00" }],
    },
  ],
};

/** Types a search into the Catalog, as a student does. */
function search(mounted: HTMLElement, text: string): void {
  const input = mounted.querySelector<HTMLInputElement>('input[type="search"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const addsOf = (mounted: HTMLElement, courseNumber: string): HTMLButtonElement[] => [
  ...mounted.querySelectorAll<HTMLButtonElement>(`button[data-tray-add="${courseNumber}"]`),
];

it("lists a Course of two Offerings once, however often the search changes", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  fake.restore();
  fake = installFakeApi({ offerings: [PROJECT, INTRO, PROJECT_FALL, DATA] });
  const mounted = await openWeek();
  const listed = (): string[] =>
    [...mounted.querySelectorAll<HTMLElement>("[data-catalog-course]")].map((row) => row.dataset.catalogCourse!);
  await catalogRow(mounted, "89-100");

  for (const [text, rows] of [
    ["89-210", ["89-210"]],
    ["", ["89-100", "89-110", "89-210"]],
    ["89-1", ["89-100", "89-110"]],
    ["89-2", ["89-210"]],
    ["tutoring", ["89-100"]],
  ] as const) {
    search(mounted, text);
    await until(() => expect(listed()).toEqual(rows));
  }
  expect(errors.mock.calls).toEqual([]);
  errors.mockRestore();
});

it("bases every Add in the list on the revision shown, with a Course of two Offerings in it", async () => {
  fake.restore();
  fake = installFakeApi({ offerings: [PROJECT, INTRO, PROJECT_FALL, DATA] });
  const mounted = await openWeek();
  await catalogRow(mounted, "89-210");
  search(mounted, "89-210");
  await until(() => expect(addsOf(mounted, "89-110")).toHaveLength(0));
  addsOf(mounted, "89-210")[0]!.click();
  await until(() => expect(fake.labels).toHaveLength(1));
  await catalogRow(mounted, "89-100");
  search(mounted, "tutoring");
  await until(() => expect(addsOf(mounted, "89-210")).toHaveLength(0));

  // the first row, where one left over from the first search would stand
  addsOf(mounted, "89-100")[0]!.click();
  await until(() => expect(fake.sent.filter((request) => request.method === "POST")).toHaveLength(2));
  expect(fake.sent.filter((request) => request.method === "POST").at(-1)!.body).toMatchObject({ basedOn: "v1" });
  await until(() => expect(fake.labels).toHaveLength(2));
  await showCourses(mounted);
  await until(() => expect(trayCourses(mounted)).toEqual(["89-210", "89-100"]));
});

it("draws the Groups of every Offering of the Course chosen, and picks one of the second", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  fake.restore();
  fake = installFakeApi({ offerings: [PROJECT, PROJECT_FALL] });
  const mounted = await openWeek();
  await openCourse(mounted, "89-100");

  await until(() => tile(mounted, "· 03"));
  tile(mounted, "· 02");
  expect(mounted.querySelectorAll(".untimed .tile")).toHaveLength(2);
  tile(mounted, "· 03").click();

  await until(() => expect(tile(mounted, "· 03").classList.contains("is-picked")).toBe(true));
  expect(fake.variants[0]!.picks).toEqual([
    {
      courseNumber: "89-100",
      lessonType: "הדרכה",
      groupNumber: "03",
      // the Offering it is of, which is the second (#591)
      semesters: ["fall"],
      meetings: [{ semester: "fall", day: "thursday", start: "14:00", end: "16:00" }],
    },
  ]);
  expect(errors.mock.calls).toEqual([]);
  errors.mockRestore();
});

it("keeps the focus on an untimed Group that picking moves up the strip", async () => {
  fake.restore();
  fake = installFakeApi({ offerings: [{ ...PROJECT, groups: [PROJECT.groups[0]!, { ...PROJECT.groups[0]!, number: "05" }] }] });
  const mounted = await openWeek();
  await openCourse(mounted, "89-100");
  const fifth = await vi.waitFor(() => {
    const found = [...mounted.querySelectorAll<HTMLElement>(".untimed .tile")].find((tile) => tile.textContent?.includes("· 05"));
    if (found === undefined) throw new Error("no untimed Group 05");
    return found;
  });
  fifth.focus();
  fifth.click();

  await until(() => expect(mounted.querySelector(".untimed .is-picked")).not.toBeNull());
  expect(document.activeElement).toBe(mounted.querySelector(".untimed .is-picked"));
});
