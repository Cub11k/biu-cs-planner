/// <reference types="@vitest/browser-playwright" />
/**
 * The Exam Timeline beside the week (#485): cards to scale on one axis, the first Moed filled and later
 * ones outlined, the gaps and the Exam Clashes in red, the same as a list on a phone, what each card
 * says to a screen reader, the entries of the line under the week that lead here, unpublished Exams
 * named, a Year-long Course's sittings listed apart (#214), and an answer that carries no exam period
 * never drawn as an empty one (#184's ruling). And the Exam Calendar in its place (#573), with the same
 * period, cards and sentences, which is a list by date on a phone (#574).
 *
 * The exam period is served by the fake as a test sets it: the check is `core`'s and tested there,
 * and this is what the screen does with its answer. Fixture data is invented (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../index.css";
import { t, type Language } from "../i18n/strings.ts";
import type { Offering } from "./catalog.ts";
import { chooseSemester, openCourse, showExams } from "./driving.ts";
import { installFakeApi, type FakeApi, type FakeExams } from "./fakeTimetableApi.ts";
import { dateSaid } from "./exams.ts";
import type { GroupPick } from "./picks.ts";
import { TimetableScreen } from "./TimetableScreen.tsx";

const TODAY = new Date(2026, 9, 15);

const offering = (courseNumber: string, nameEnglish: string, day: "sunday" | "tuesday"): Offering => ({
  courseNumber,
  nameHebrew: `קורס ${courseNumber}`,
  nameEnglish,
  credits: { known: true, total: 4 },
  semesters: ["fall"],
  groups: [
    { number: "01", lessonType: "הרצאה", lecturers: [], meetings: [{ semester: "fall", day, start: "10:00", end: "12:00" }] },
  ],
  exams: { known: true, sittings: [] },
});

const INTRO = offering("89-110", "Intro", "sunday");
const LOGIC = offering("89-112", "Logic", "tuesday");

const pickOf = (course: Offering): GroupPick => ({
  courseNumber: course.courseNumber,
  lessonType: course.groups[0]!.lessonType,
  groupNumber: "01",
  meetings: [...course.groups[0]!.meetings],
});

const sitting = (courseNumber: string, moed: string, date: string, daysSincePrevious: number | undefined) => ({
  courseNumber,
  moed,
  date,
  time: "09:00",
  daysSincePrevious,
  yearLong: false,
});

/** Intro's מועד א, Logic two days later, and Intro's מועד ב two weeks after that. */
const PERIOD: Exclude<FakeExams, "unreadable"> = {
  sittings: [
    sitting("89-110", "מועד א", "2027-01-21", undefined),
    sitting("89-112", "מועד א", "2027-01-23", 2),
    sitting("89-110", "מועד ב", "2027-02-06", 14),
  ],
  warnings: [
    {
      kind: "exam-spacing",
      sitting: { courseNumber: "89-110", moed: "מועד א", date: "2027-01-21", time: "09:00" },
      nearbyCount: 1,
      nearby: [{ courseNumber: "89-112", moed: "מועד א", date: "2027-01-23", time: "09:00" }],
    },
    {
      kind: "exam-spacing",
      sitting: { courseNumber: "89-112", moed: "מועד א", date: "2027-01-23", time: "09:00" },
      nearbyCount: 1,
      nearby: [{ courseNumber: "89-110", moed: "מועד א", date: "2027-01-21", time: "09:00" }],
    },
  ],
  coursesWithoutExams: [],
};

let fake: FakeApi;
let host: HTMLElement | undefined;
let root: Root | undefined;
let startedAt: string;

/** Intro and Logic on one day, and Intro's מועד ב after. */
const CLASH: Exclude<FakeExams, "unreadable"> = {
  sittings: [
    sitting("89-110", "מועד א'", "2027-01-21", undefined),
    sitting("89-112", "מועד א'", "2027-01-21", 0),
    sitting("89-110", "מועד ב'", "2027-02-20", 30),
  ],
  warnings: [
    {
      kind: "exam-clash",
      date: "2027-01-21",
      sittings: [
        { courseNumber: "89-110", moed: "מועד א'", date: "2027-01-21", time: "09:00" },
        { courseNumber: "89-112", moed: "מועד א'", date: "2027-01-21", time: "09:00" },
      ],
    },
  ],
  coursesWithoutExams: [],
};

const DESKTOP = [1440, 900] as const;
const PHONE = [390, 844] as const;

const install = (exams: FakeExams | undefined, picks: GroupPick[] = [pickOf(INTRO), pickOf(LOGIC)]): void => {
  fake?.restore();
  fake = installFakeApi({
    offerings: [INTRO, LOGIC],
    variants: [{ name: "A", primary: true, picks, tray: [] }],
    ...(exams === undefined ? {} : { exams }),
  });
};

beforeEach(async () => {
  await page.viewport(...DESKTOP);
  startedAt = `${location.pathname}${location.search}${location.hash}`;
  history.replaceState(null, "", location.pathname);
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  fake.restore();
  history.replaceState(null, "", startedAt);
});

function mount(language: Language = "en"): HTMLElement {
  const mounted = document.createElement("div");
  host = mounted;
  document.body.append(mounted);
  root = createRoot(mounted);
  root.render(<TimetableScreen language={language} onLanguage={() => {}} today={TODAY} workspaceChanges={0} />);
  return mounted;
}

const until = (check: () => void) => vi.waitFor(check);
const timeline = (mounted: HTMLElement): HTMLElement | null => mounted.querySelector("[data-exam-timeline]");
const cards = (mounted: HTMLElement): HTMLButtonElement[] => [
  ...mounted.querySelectorAll<HTMLButtonElement>("[data-exam-lane] button[data-exam-sitting]"),
];
const card = (mounted: HTMLElement, courseNumber: string, date: string): HTMLButtonElement =>
  cards(mounted).find(({ dataset }) => dataset.examSitting!.startsWith(courseNumber) && dataset.examSitting!.includes(date))!;
const line = (mounted: HTMLElement): HTMLElement => mounted.querySelector<HTMLElement>(".week-line")!;
const named = (element: HTMLElement): string => element.getAttribute("aria-label")!;
/** The names in view: what is hidden by the style sheet takes no room. */
const inView = (element: Element): boolean => element.getClientRects().length > 0;

/** Mounted, with the Exams chosen and as many cards as given. */
async function mountExams(count: number, language: Language = "en"): Promise<HTMLElement> {
  const mounted = mount(language);
  await showExams(mounted);
  await until(() => expect(cards(mounted)).toHaveLength(count));
  return mounted;
}

it("puts the timeline in place of the week and back, with the choice said on its buttons", async () => {
  install(PERIOD);
  const mounted = mount();
  await until(() => expect(mounted.querySelector(".week")).not.toBeNull());
  expect(timeline(mounted)).toBeNull();
  const [week, exams] = [...mounted.querySelectorAll<HTMLButtonElement>("[data-view]")] as [HTMLButtonElement, HTMLButtonElement];
  expect([week.ariaPressed, exams.ariaPressed]).toEqual(["true", "false"]);

  exams.click();
  await until(() => expect(cards(mounted)).toHaveLength(3));
  expect(mounted.querySelector(".week")).toBeNull();
  expect([week.ariaPressed, exams.ariaPressed]).toEqual(["false", "true"]);

  // kept over a change of Semester
  await chooseSemester(mounted, "spring");
  await until(() => expect(timeline(mounted)?.textContent).toBe(t("en", "examsNonePicked")));
  mounted.querySelector<HTMLButtonElement>('[data-view="week"]')!.click();
  await until(() => expect(mounted.querySelector(".week")).not.toBeNull());
});

it.each(["en", "he"] as const)("draws the cards to scale from the start side, a line per Course (%s)", async (language) => {
  install(PERIOD);
  const mounted = await mountExams(3, language);

  const start = (element: Element): number => {
    const box = element.getBoundingClientRect();
    return language === "he" ? -box.right : box.left;
  };
  const [first, second, third] = [
    card(mounted, "89-110", "01-21"),
    card(mounted, "89-112", "01-23"),
    card(mounted, "89-110", "02-06"),
  ];
  // sixteen days is eight times two
  expect((start(third) - start(first)) / (start(second) - start(first))).toBeCloseTo(8, 0);
  expect(first.getBoundingClientRect().top).toBe(third.getBoundingClientRect().top);
  expect(second.getBoundingClientRect().top).toBeGreaterThan(first.getBoundingClientRect().bottom);
  // the axis is the days between, in order, and the red band is on the gap the Warning names
  expect([...mounted.querySelectorAll(".exam-gap")].map((gap) => gap.textContent)).toEqual(["2", "14"]);
  expect([...mounted.querySelectorAll(".exam-gap.is-tight")].map((gap) => gap.textContent)).toEqual(["2"]);
  const band = mounted.querySelector(".exam-band")!.getBoundingClientRect();
  const lanes = mounted.querySelector(".exam-lanes")!.getBoundingClientRect();
  expect(band.height).toBeGreaterThanOrEqual(lanes.height);
  expect(band.width).toBeGreaterThan(0);
  expect(mounted.querySelector(".exam-zero")).toBeNull();
});

it("fills the first Moed and outlines a later one", async () => {
  install(PERIOD);
  const mounted = await mountExams(3);

  const fill = (element: Element): string => getComputedStyle(element).backgroundColor;
  const [first, later] = [card(mounted, "89-110", "01-21"), card(mounted, "89-110", "02-06")];
  expect(fill(later)).toBe(fill(mounted.querySelector(".week-panel")!));
  expect(fill(first)).not.toBe(fill(later));
  expect(getComputedStyle(later).borderTopColor).toBe(getComputedStyle(first).borderInlineStartColor);
});

/**
 * #428's item 3: one Course can have two Offerings whose Moed A dates differ, so a later sitting is a
 * later Moed only when its Moed says so, not because it comes second.
 */
it("draws a second Moed A of one Course as a Moed A, and in a row of its own when it is close", async () => {
  install({
    sittings: [
      sitting("89-110", "מועד א", "2027-01-21", undefined),
      sitting("89-110", "מועד א", "2027-01-23", 2),
      sitting("89-110", "מועד ב", "2027-02-26", 34),
    ],
    warnings: [],
    coursesWithoutExams: [],
  });
  const mounted = await mountExams(3);

  expect(cards(mounted).map((each) => each.dataset.later)).toEqual(["false", "false", "true"]);
  const [first, second, third] = cards(mounted).map((each) => each.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
  expect(second.top).toBeGreaterThanOrEqual(first.bottom);
  expect(third.top).toBe(first.top);
});

it("says on each card its Course, Moed, date, the days since the one before, and what it is too close to", async () => {
  install(PERIOD);
  const mounted = await mountExams(3);

  const close = t("en", "examSpacingOne", { spacing: 3 });
  expect(cards(mounted).map(named)).toEqual([
    `Intro, Moed A: ${dateSaid("en", "2027-01-21")} at 09:00. ${close}`,
    `Intro, Moed B: ${dateSaid("en", "2027-02-06")} at 09:00. 14 days after the exam before`,
    `Logic, Moed A: ${dateSaid("en", "2027-01-23")} at 09:00. 2 days after the exam before. ${close}`,
  ]);
});

it.each(["en", "he"] as const)("draws an Exam Clash in red pen, and names the other Course (%s)", async (language) => {
  install(CLASH);
  const mounted = await mountExams(3, language);

  const probe = document.createElement("i");
  probe.style.color = "var(--red-pen)";
  mounted.append(probe);
  const redPen = getComputedStyle(probe).color;
  const [intro, logic] = [card(mounted, "89-110", "01-21"), card(mounted, "89-112", "01-21")];
  const names = language === "he" ? ["קורס 89-110", "קורס 89-112"] : ["Intro", "Logic"];
  expect([intro, logic].map((each) => getComputedStyle(each).borderTopColor)).toEqual([redPen, redPen]);
  expect(getComputedStyle(card(mounted, "89-110", "02-20")).borderTopColor).not.toBe(redPen);
  expect(named(intro)).toContain(t(language, "examSameDay", { courses: names[1]! }));
  expect(named(logic)).toContain(t(language, "examSameDay", { courses: names[0]! }));

  // the 0 is in the row of days, in view, and the line goes through every lane at that day
  expect(mounted.querySelector(".exam-zero")!.textContent).toBe("0");
  const across = mounted.querySelector(".exam-clash-day")!.getBoundingClientRect();
  expect(getComputedStyle(mounted.querySelector(".exam-clash-day")!).backgroundColor).toBe(redPen);
  const lanes = [...mounted.querySelectorAll("[data-exam-lane]")].map((lane) => lane.getBoundingClientRect());
  expect(across.top).toBeLessThanOrEqual(lanes[0]!.top);
  expect(across.bottom).toBeGreaterThanOrEqual(lanes.at(-1)!.bottom);
});

it("says an Exam Clash in the line under the week, which opens the timeline and gives it the focus", async () => {
  install(CLASH);
  const mounted = mount();
  await until(() => expect(line(mounted).querySelector("[data-exam-clash]")).not.toBeNull());
  const entry = line(mounted).querySelector<HTMLButtonElement>("[data-exam-clash]")!;
  expect(entry.textContent).toBe(
    t("en", "weekExamClash", { date: dateSaid("en", "2027-01-21"), courses: "Intro and Logic" }),
  );
  expect(line(mounted).textContent).not.toContain(t("en", "weekAllSet"));

  entry.focus();
  await userEvent.keyboard("{Enter}");

  await until(() => expect(document.activeElement).toBe(timeline(mounted)));
  await until(() => expect(cards(mounted)).toHaveLength(3));
});

it("counts the gaps the spacing Warning names in the line under the week, at the student's own threshold", async () => {
  install({ ...PERIOD, spacingDays: 5 });
  const mounted = mount();

  await until(() =>
    expect(line(mounted).querySelector("[data-exam-gaps]")?.textContent).toBe(t("en", "weekExamGapsOne", { spacing: 5 })),
  );
  line(mounted).querySelector<HTMLButtonElement>("[data-exam-gaps]")!.click();
  await until(() => expect(cards(mounted)).toHaveLength(3));
  expect(named(card(mounted, "89-112", "01-23"))).toContain(t("en", "examSpacingOne", { spacing: 5 }));
});

it("names the picked Courses with no published Exam, with others and alone", async () => {
  install({ ...PERIOD, sittings: PERIOD.sittings.slice(0, 1), warnings: [], coursesWithoutExams: ["89-112"] });
  const mounted = await mountExams(1);
  expect(mounted.querySelector("[data-exam-unpublished]")?.textContent).toBe(t("en", "examUnpublished", { courses: "Logic" }));

  root!.unmount();
  host!.remove();
  install({ sittings: [], warnings: [], coursesWithoutExams: ["89-110", "89-112"] });
  const none = await mountExams(0);
  await until(() =>
    expect(none.querySelector("[data-exam-unpublished]")?.textContent).toBe(
      t("en", "examUnpublished", { courses: "Intro and Logic" }),
    ),
  );
  expect(timeline(none)!.textContent).toContain(t("en", "examsNone"));
});

it("lists a Year-long Course's sittings under the timeline, one in an Exam Clash in red (#214)", async () => {
  const own = { courseNumber: "89-110", moed: "מועד א", date: "2027-01-21", time: "09:00" };
  const yearLong = { ...own, courseNumber: "89-112" };
  install({
    sittings: [
      { ...own, daysSincePrevious: undefined, yearLong: false },
      { ...yearLong, daysSincePrevious: undefined, yearLong: true },
      { ...yearLong, date: "2027-06-30", daysSincePrevious: undefined, yearLong: true },
    ],
    warnings: [{ kind: "exam-clash", date: own.date, sittings: [own, yearLong] }],
    coursesWithoutExams: [],
  });
  // the timeline holds only the Semester's sitting
  const mounted = await mountExams(1);

  const apart = mounted.querySelector<HTMLElement>("[data-exam-year-long]")!;
  expect(apart.textContent).toContain(t("en", "examYearLongHeading"));
  expect(apart.textContent).toContain(t("en", "examYearLongWhy"));
  const [clashing, other] = [...apart.querySelectorAll<HTMLElement>("li")] as [HTMLElement, HTMLElement];
  expect(clashing.textContent).toContain("Logic, Moed A");
  expect(clashing.textContent).toContain(t("en", "examSameDay", { courses: "Intro" }));
  expect(getComputedStyle(clashing).color).not.toBe(getComputedStyle(other).color);
  expect(other.textContent).not.toContain("Same day");
  expect(named(cards(mounted)[0]!)).toContain(t("en", "examSameDay", { courses: "Logic" }));
  expect(mounted.querySelector(".exam-zero")).not.toBeNull();
});

it("opens a Course from its line and from a card, and takes the colour of the others", async () => {
  install(PERIOD);
  const mounted = await mountExams(3);

  mounted.querySelector<HTMLButtonElement>('[data-exam-lane="89-112"] > button')!.click();
  await until(() => expect(mounted.querySelector('[data-course-panel="89-112"]')).not.toBeNull());
  expect(mounted.querySelector('[data-exam-lane="89-110"]')!.classList).toContain("is-other");
  expect(mounted.querySelector('[data-exam-lane="89-112"]')!.classList).not.toContain("is-other");

  card(mounted, "89-110", "01-21").click();
  await until(() => expect(mounted.querySelector('[data-course-panel="89-110"]')).not.toBeNull());
});

it("follows a Pick without a reload", async () => {
  install(PERIOD);
  const mounted = await mountExams(3);

  // the server's exam period once Logic is no longer picked
  fake.exams = { sittings: [sitting("89-110", "מועד א", "2027-01-21", undefined)], warnings: [], coursesWithoutExams: [] };
  // pressing the Group picked, in its Course's list, removes its Pick
  const panel = await openCourse(mounted, "89-112");
  panel.querySelector<HTMLButtonElement>('.group-row[aria-pressed="true"]')!.click();

  await until(() => expect(cards(mounted)).toHaveLength(1));
  expect(fake.labels).toEqual(["remove-pick"]);
});

/**
 * #428's item 1: two Variants can share a name (#322), and the exam period is matched to the Variant
 * shown by its position as well. Switching between two "A"s draws no exam period until the new one's
 * read answers, rather than the other "A"'s.
 */
it("draws no exam period of another Variant of the same name while the new one's is read", async () => {
  fake = installFakeApi({
    offerings: [INTRO, LOGIC],
    variants: [
      { name: "A", primary: true, picks: [pickOf(INTRO), pickOf(LOGIC)], tray: [] },
      { name: "A", primary: false, picks: [pickOf(INTRO)], tray: [] },
    ],
    exams: PERIOD,
  });
  const mounted = await mountExams(3);
  let release: () => void = () => {};
  fake.examGate = new Promise((resolve) => {
    release = resolve;
  });

  const second = mounted.querySelectorAll<HTMLButtonElement>('[role="tab"][data-variant="A"]')[1]!;
  second.click();

  await until(() => expect(second.getAttribute("aria-selected")).toBe("true"));
  await until(() => expect(fake.sent.some((r) => r.pathname.endsWith("/exams") && r.search.includes("position=1"))).toBe(true));
  expect(cards(mounted)).toEqual([]);
  expect(timeline(mounted)!.textContent).toBe(t("en", "examsLoading"));
  expect(chooses(mounted, "calendar")).toBeNull();
  release();
  await until(() => expect(cards(mounted)).toHaveLength(3));
});

it("calls nothing clear of Clashes before the Exams are read", async () => {
  install({ sittings: [], warnings: [], coursesWithoutExams: [] });
  let release: () => void = () => {};
  fake.examGate = new Promise((resolve) => {
    release = resolve;
  });
  const mounted = mount();
  await until(() => expect(fake.sent.some((r) => r.pathname.endsWith("/exams"))).toBe(true));
  await until(() => expect(mounted.querySelector('[data-complete="true"]')).not.toBeNull());
  expect(line(mounted).textContent).toBe("");

  release();
  await until(() => expect(line(mounted).textContent).toBe(t("en", "weekAllSet")));
});

it("never draws an exam period it could not read as an empty one, and says so under the week (#184's ruling)", async () => {
  install("unreadable");
  const mounted = mount();

  await until(() => expect(line(mounted).querySelector("[data-exams-unread]")).not.toBeNull());
  expect(line(mounted).textContent).not.toContain(t("en", "weekAllSet"));
  line(mounted).querySelector<HTMLButtonElement>("[data-exams-unread]")!.click();

  await until(() => expect(timeline(mounted)?.textContent).toBe(t("en", "examsUnread")));
});

it("says with no Catalog that the dates could not be read, and links to where one is imported", async () => {
  fake = installFakeApi({
    offerings: [],
    catalogs: { "2027/fall": null },
    variants: [{ name: "A", primary: true, picks: [pickOf(INTRO)], tray: [] }],
    exams: { sittings: [], warnings: [], coursesWithoutExams: ["89-110"] },
  });
  const mounted = mount();
  await showExams(mounted);

  await until(() => expect(timeline(mounted)?.textContent).toContain(t("en", "examsUnread")));
  expect(timeline(mounted)!.querySelector("a")).not.toBeNull();
  expect(chooses(mounted, "calendar")).toBeNull();
  expect(mounted.querySelector("[data-exam-unpublished]")).toBeNull();
});

it("asks for no exam period while nothing is picked, and says what to do", async () => {
  install(PERIOD, []);
  const mounted = mount();
  await showExams(mounted);

  await until(() => expect(timeline(mounted)?.textContent).toBe(t("en", "examsNonePicked")));
  expect(fake.sent.some((request) => request.pathname.endsWith("/exams"))).toBe(false);
});

it("is a list on a phone, before the Courses, where a clashing and a crowded card say so in words", async () => {
  await page.viewport(...PHONE);
  install(CLASH);
  const mounted = await mountExams(3);

  expect(inView(mounted.querySelector(".exam-days")!)).toBe(false);
  expect(inView(mounted.querySelector(".exam-months")!)).toBe(false);
  const words = card(mounted, "89-110", "01-21").querySelector(".exam-words")!;
  expect(inView(words)).toBe(true);
  expect(words.textContent).toBe(t("en", "examSameDay", { courses: "Logic" }));
  expect(timeline(mounted)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    mounted.querySelector("[data-courses]")!.getBoundingClientRect().top,
  );

  root!.unmount();
  host!.remove();
  install(PERIOD);
  const tight = await mountExams(3);
  expect(cards(tight).map((each) => each.querySelector(".exam-words")?.textContent)).toEqual([
    undefined,
    undefined,
    t("en", "examAfterAnother", { days: 2 }),
  ]);
});

/** Seven Courses, two sittings each, crowded at both ends, with two Exams on one day. */
const SEVEN = Array.from({ length: 7 }, (_, index) => offering(`89-1${index}0`, `A Course With a Rather Long Name ${index}`, "sunday"));

function crowdedPeriod(): Exclude<FakeExams, "unreadable"> {
  const dates = ["01-21", "01-21", "01-22", "01-25", "01-31", "02-05", "02-08"].map((day) => `2027-${day}`);
  const resits = ["02-01", "02-19", "02-20", "02-23", "03-01", "03-05", "03-08"].map((day) => `2027-${day}`);
  const day = (date: string): number => Date.parse(date) / 86_400_000;
  const all = SEVEN.flatMap(({ courseNumber }, index) => [
    { courseNumber, moed: "מועד א'", date: dates[index]!, time: "09:00" },
    { courseNumber, moed: "מועד ב'", date: resits[index]!, time: "13:00" },
  ]).sort((a, b) => a.date.localeCompare(b.date));
  return {
    sittings: all.map((one, index) => ({
      ...one,
      daysSincePrevious: index === 0 ? undefined : day(one.date) - day(all[index - 1]!.date),
      yearLong: false,
    })),
    warnings: [{ kind: "exam-clash", date: dates[0], sittings: [all[0], all[1]] }],
    coursesWithoutExams: [],
  };
}

it.each([
  ["en", 1440, 900],
  ["he", 1440, 900],
  ["en", 390, 844],
  ["he", 390, 844],
  // the narrowest panel with an axis, and the widest without one
  ["en", 1212, 900],
  ["en", 1190, 900],
] as const)("puts no card over another with seven Courses (%s, %i by %i)", async (language, width, height) => {
  await page.viewport(width, height);
  fake = installFakeApi({
    offerings: SEVEN,
    variants: [{ name: "A", primary: true, picks: SEVEN.map(pickOf), tray: [] }],
    exams: crowdedPeriod(),
  });
  const mounted = await mountExams(14, language);

  const panel = mounted.querySelector(".week-panel")!.getBoundingClientRect();
  const boxes = cards(mounted).map((each) => ({ what: named(each), box: each.getBoundingClientRect() }));
  for (const { what, box } of boxes) {
    expect(box.width, what).toBeGreaterThan(60);
    expect(box.left, what).toBeGreaterThanOrEqual(panel.left);
    expect(box.right, what).toBeLessThanOrEqual(panel.right);
  }
  // nor is a card's text cut
  for (const each of cards(mounted)) expect(each.scrollWidth, named(each)).toBeLessThanOrEqual(each.clientWidth);
  const over = boxes.flatMap((a, index) =>
    boxes
      .slice(index + 1)
      .filter(
        (b) =>
          a.box.left < b.box.right && b.box.left < a.box.right && a.box.top < b.box.bottom && b.box.top < a.box.bottom,
      )
      .map((b) => `${a.what} | ${b.what}`),
  );
  expect(over).toEqual([]);
});

const inCalendar = (mounted: HTMLElement): HTMLButtonElement[] => [
  ...mounted.querySelectorAll<HTMLButtonElement>("[data-exam-calendar] button[data-exam-sitting]"),
];
const chooses = (mounted: HTMLElement, which: "timeline" | "calendar"): HTMLButtonElement | null =>
  mounted.querySelector(`[data-exams-as="${which}"]`);
const dayOf = (mounted: HTMLElement, date: string): HTMLElement => mounted.querySelector(`[data-exam-day="${date}"]`)!;
/** The date of a card in the calendar, in full. */
const whole = (language: Language, date: string): string =>
  dateSaid(language, date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const resolved = (mounted: HTMLElement, token: string): string => {
  const probe = document.createElement("i");
  probe.style.color = `var(${token})`;
  mounted.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
};

/** Mounted, with the Exam Calendar chosen and as many cards as given. */
async function mountCalendar(count: number, language: Language = "en"): Promise<HTMLElement> {
  const mounted = mount(language);
  await showExams(mounted);
  await until(() => expect(chooses(mounted, "calendar")).not.toBeNull());
  chooses(mounted, "calendar")!.click();
  await until(() => expect(inCalendar(mounted)).toHaveLength(count));
  return mounted;
}
const remount = (language: Language = "en"): HTMLElement => {
  root!.unmount();
  host!.remove();
  return mount(language);
};

it.each(["en", "he"] as const)("draws the Exam Calendar when it is chosen, kept over the week and a reload (%s)", async (language) => {
  install(PERIOD);
  let mounted = mount(language);
  await showExams(mounted);
  await until(() => expect(cards(mounted)).toHaveLength(3));
  // the timeline is what opens first
  expect([chooses(mounted, "timeline")!.ariaPressed, chooses(mounted, "calendar")!.ariaPressed]).toEqual(["true", "false"]);

  chooses(mounted, "calendar")!.focus();
  await userEvent.keyboard("{Enter}");
  await until(() => expect(inCalendar(mounted)).toHaveLength(3));
  expect(cards(mounted)).toEqual([]);
  expect(document.activeElement).toBe(chooses(mounted, "calendar"));
  expect(chooses(mounted, "calendar")!.ariaPressed).toBe("true");
  expect(new URLSearchParams(location.search).get("view")).toBe("exams");

  mounted = remount(language);
  await until(() => expect(inCalendar(mounted)).toHaveLength(3));

  mounted.querySelector<HTMLButtonElement>('[data-view="week"]')!.click();
  await until(() => expect(mounted.querySelector(".week")).not.toBeNull());
  // the line under the week goes to the one shown last
  await until(() => expect(line(mounted).querySelector("[data-exam-gaps]")).not.toBeNull());
  line(mounted).querySelector<HTMLButtonElement>("[data-exam-gaps]")!.click();
  await until(() => expect(inCalendar(mounted)).toHaveLength(3));
  expect(document.activeElement).toBe(timeline(mounted));

  chooses(mounted, "timeline")!.click();
  await until(() => expect(cards(mounted)).toHaveLength(3));
  mounted = remount(language);
  await until(() => expect(cards(mounted)).toHaveLength(3));
});

it.each(["en", "he"] as const)("puts each day under its weekday, from Sunday on the start side (%s)", async (language) => {
  install(PERIOD);
  const mounted = await mountCalendar(3, language);

  expect([...mounted.querySelectorAll("[data-exam-month] h2")].map((heading) => heading.textContent)).toEqual(
    language === "he" ? ["ינואר 2027", "פברואר 2027"] : ["January 2027", "February 2027"],
  );
  const start = (element: Element): number => {
    const box = element.getBoundingClientRect();
    return Math.round(language === "he" ? -box.right : box.left);
  };
  const heads = [...mounted.querySelector(".exam-weekdays")!.children];
  expect(heads.map((head) => head.textContent)).toEqual(
    Array.from({ length: 7 }, (_, index) => dateSaid(language, `2027-01-0${index + 3}`, { weekday: "long" })),
  );
  expect(heads.map(start)).toEqual(heads.map(start).toSorted((a, b) => a - b));
  // 1 January 2027 is a Friday, 21 January a Thursday and 1 February a Monday
  for (const [date, column] of [["2027-01-01", 5], ["2027-01-03", 0], ["2027-01-21", 4], ["2027-01-23", 6], ["2027-02-01", 1]] as const) {
    expect(start(dayOf(mounted, date)), date).toBe(start(heads[column]!));
  }
  expect(dayOf(mounted, "2027-01-21").getBoundingClientRect().top).toBe(dayOf(mounted, "2027-01-23").getBoundingClientRect().top);
  expect(dayOf(mounted, "2027-01-24").getBoundingClientRect().top).toBeGreaterThan(dayOf(mounted, "2027-01-23").getBoundingClientRect().top);
});

it.each(["en", "he"] as const)("says a gap that is too short in the calendar, in red, and each card its whole date (%s)", async (language) => {
  install(PERIOD);
  const mounted = await mountCalendar(3, language);

  const since = [...mounted.querySelectorAll<HTMLElement>(".exam-since")].filter(inView);
  expect(since.map((each) => each.textContent)).toEqual([t(language, "examGap", { days: 2 })]);
  expect(dayOf(mounted, "2027-01-23").contains(since[0]!)).toBe(true);
  expect(getComputedStyle(since[0]!).color).toBe(resolved(mounted, "--red-pen"));

  const [intro, logic] = language === "he" ? ["קורס 89-110", "קורס 89-112"] : ["Intro", "Logic"];
  const close = t(language, "examSpacingOne", { spacing: 3 });
  const said = (course: string, moed: "examMoedA" | "examMoedB", date: string): string =>
    t(language, "examSitting", { course, moed: t(language, moed), date: whole(language, date), time: "09:00" });
  expect(inCalendar(mounted).map(named)).toEqual([
    `${said(intro!, "examMoedA", "2027-01-21")}. ${close}`,
    `${said(logic!, "examMoedA", "2027-01-23")}. ${t(language, "examGap", { days: 2 })}. ${close}`,
    `${said(intro!, "examMoedB", "2027-02-06")}. ${t(language, "examGap", { days: 14 })}`,
  ]);
  expect(whole("en", "2027-01-21")).toMatch(/^Thursday,? 21 January 2027$/);
  expect(inCalendar(mounted).map((each) => each.dataset.later)).toEqual(["false", "false", "true"]);
});

it.each(["en", "he"] as const)("draws two Exams on one day in red pen in the calendar, and names the other (%s)", async (language) => {
  install(CLASH);
  const mounted = await mountCalendar(3, language);

  const redPen = resolved(mounted, "--red-pen");
  const [intro, logic, later] = inCalendar(mounted) as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
  expect([...dayOf(mounted, "2027-01-21").querySelectorAll("button")]).toEqual([intro, logic]);
  expect([intro, logic, later].map((each) => getComputedStyle(each).borderTopColor === redPen)).toEqual([true, true, false]);
  const names = language === "he" ? ["קורס 89-110", "קורס 89-112"] : ["Intro", "Logic"];
  expect(named(intro)).toContain(t(language, "examSameDay", { courses: names[1]! }));
  expect(named(logic)).toContain(t(language, "examSameDay", { courses: names[0]! }));
});

it.each(["en", "he"] as const)("opens a Course from the calendar by the keyboard, and takes the colour of the others (%s)", async (language) => {
  install(PERIOD);
  const mounted = await mountCalendar(3, language);

  chooses(mounted, "calendar")!.focus();
  await userEvent.keyboard("{Tab}{Tab}");
  expect(document.activeElement).toBe(inCalendar(mounted)[1]);
  await userEvent.keyboard("{Enter}");
  await until(() => expect(mounted.querySelector('[data-course-panel="89-112"]')).not.toBeNull());

  expect(inCalendar(mounted).map((each) => each.classList.contains("is-other"))).toEqual([true, false, true]);
  const [other, own] = inCalendar(mounted).map((each) => getComputedStyle(each).borderInlineStartColor);
  expect(own).toBe(resolved(mounted, "--accent"));
  expect(other).toBe(resolved(mounted, "--rule"));
});

it.each(["en", "he"] as const)("marks today in the calendar when its month is shown (%s)", async (language) => {
  // the page opens on 15 October 2026
  install({ sittings: [sitting("89-110", "מועד א", "2026-10-20", undefined)], warnings: [], coursesWithoutExams: [] });
  const mounted = await mountCalendar(1, language);
  const marked = [...mounted.querySelectorAll<HTMLElement>('[data-exam-calendar] [aria-current="date"]')];
  expect(marked.map((each) => each.dataset.examDay)).toEqual(["2026-10-15"]);
  const fill = (date: string): string => getComputedStyle(dayOf(mounted, date).querySelector(".exam-day-number")!).backgroundColor;
  expect(fill("2026-10-15")).toBe(resolved(mounted, "--accent"));
  expect(fill("2026-10-16")).not.toBe(fill("2026-10-15"));
});

it.each(["en", "he"] as const)("lists under the calendar what is under the timeline, and puts no Year-long sitting in it (%s)", async (language) => {
  install({
    sittings: [sitting("89-110", "מועד א", "2027-01-21", undefined), { ...sitting("89-112", "מועד א", "2027-06-30", undefined), yearLong: true }],
    warnings: [],
    coursesWithoutExams: ["89-230"],
  });
  const mounted = await mountCalendar(1, language);

  expect([...mounted.querySelectorAll<HTMLElement>("[data-exam-month]")].map((month) => month.dataset.examMonth)).toEqual(["2027-01"]);
  expect(mounted.querySelector("[data-exam-year-long]")!.textContent).toContain(dateSaid(language, "2027-06-30"));
  expect(mounted.querySelector("[data-exam-unpublished]")!.textContent).toBe(t(language, "examUnpublished", { courses: "89-230" }));
});

const yearLongOnly: FakeExams = { sittings: [{ ...sitting("89-110", "מועד א", "2027-01-21", undefined), yearLong: true }], warnings: [], coursesWithoutExams: [] };
const NOTHING: Array<[when: string, FakeExams, picks: GroupPick[] | undefined, Parameters<typeof t>[1]]> = [
  ["nothing is picked", PERIOD, [], "examsNonePicked"],
  ["they could not be read", "unreadable", undefined, "examsUnread"],
  ["none is published", { sittings: [], warnings: [], coursesWithoutExams: ["89-110"] }, undefined, "examsNone"],
  ["all are Year-long", yearLongOnly, undefined, "examYearLongHeading"],
];
it.each(
  (["en", "he"] as const).flatMap((language) => NOTHING.map((state) => [language, ...state] as const)),
)("has no choice where there is nothing to draw, though the URL asks for the calendar (%s, %s)", async (language, _when, exams, picks, sentence) => {
  history.replaceState(null, "", `${location.pathname}?view=exams&exams=calendar`);
  install(exams, picks);
  const mounted = mount(language);

  await until(() => expect(timeline(mounted)?.textContent).toContain(t(language, sentence)));
  expect(chooses(mounted, "calendar")).toBeNull();
  expect(mounted.querySelector("[data-exam-calendar]")).toBeNull();
});

/** Intro and Logic on one day, Logic two days later, and Intro in the month after. */
const BOTH: Exclude<FakeExams, "unreadable"> = {
  sittings: [
    ...CLASH.sittings.slice(0, 2),
    sitting("89-112", "מועד ב'", "2027-01-23", 2),
    sitting("89-110", "מועד ב'", "2027-02-20", 28),
  ],
  warnings: [
    ...CLASH.warnings,
    {
      kind: "exam-spacing",
      sitting: { courseNumber: "89-112", moed: "מועד ב'", date: "2027-01-23", time: "09:00" },
      nearbyCount: 2,
      nearby: ["89-110", "89-112"].map((courseNumber) => ({ courseNumber, moed: "מועד א'", date: "2027-01-21", time: "09:00" })),
    },
  ],
  coursesWithoutExams: [],
};

/** What a screen reader is given of the calendar, in order: what is in view and not hidden from it. */
const heard = (mounted: HTMLElement): string[] =>
  [...mounted.querySelectorAll<HTMLElement>("[data-exam-calendar] :is(h2, li, p, span, button)")]
    .filter((each) => inView(each) && each.closest('[aria-hidden="true"]') === null && each.parentElement!.closest("button") === null)
    .map((each) => `${each.localName} ${each.ariaLabel ?? (each.localName === "li" ? (each.ariaCurrent ?? "") : each.textContent)}`);

it.each(["en", "he"] as const)("is a list by date on a phone, with the days between, and says what the grid says (%s, #574)", async (language) => {
  install(BOTH);
  const mounted = await mountCalendar(4, language);
  const inTheGrid = heard(mounted);
  expect(inView(dayOf(mounted, "2027-01-22"))).toBe(true);

  await page.viewport(...PHONE);
  await until(() => expect(inView(dayOf(mounted, "2027-01-22"))).toBe(false));
  expect(heard(mounted)).toEqual(inTheGrid);
  expect(inTheGrid).toHaveLength(2 + 3 + 4);

  // from the top: a month, its days, and what is between them
  const redPen = resolved(mounted, "--red-pen");
  const rows = [...mounted.querySelectorAll<HTMLElement>("[data-exam-calendar] :is(h2, .exam-since, .exam-day-date, button)")].filter(inView);
  // a day's date is beside its first card, and everything else is under what comes before it
  const under = rows.filter((row) => !row.matches(".exam-day-date")).map((row) => row.getBoundingClientRect().top);
  expect(under).toEqual(under.toSorted((a, b) => a - b));
  const names = language === "he" ? ["קורס 89-110", "קורס 89-112"] : ["Intro", "Logic"];
  const month = (date: string): string => dateSaid(language, date, { month: "long", year: "numeric" });
  expect(rows.map((row) => row.querySelector(".exam-date")?.textContent ?? row.textContent)).toEqual([
    month("2027-01-21"),
    dateSaid(language, "2027-01-21"),
    names[0],
    names[1],
    t(language, "examGap", { days: 2 }),
    dateSaid(language, "2027-01-23"),
    names[1],
    month("2027-02-20"),
    t(language, "examGap", { days: 28 }),
    dateSaid(language, "2027-02-20"),
    names[0],
  ]);
  expect([...mounted.querySelectorAll(".exam-since")].map((since) => getComputedStyle(since).color === redPen)).toEqual([true, false]);

  // both cards of the one day are in its one entry, in red pen, and say in words why
  const both = [...dayOf(mounted, "2027-01-21").querySelectorAll("button")];
  expect(both.map((each) => getComputedStyle(each).borderTopColor)).toEqual([redPen, redPen]);
  expect(both.map((each) => inView(each.querySelector(".exam-words")!))).toEqual([true, true]);
});

it.each([
  ["en", 390, 844],
  ["he", 390, 844],
  // the narrowest panel with the grid, and the widest without one
  ["en", 1212, 900],
  ["he", 1212, 900],
  ["en", 1190, 900],
] as const)("cuts no name in the calendar and runs over no side with seven Courses (%s, %i by %i)", async (language, width, height) => {
  await page.viewport(width, height);
  fake = installFakeApi({
    offerings: SEVEN.map((course) => ({ ...course, nameEnglish: `${course.nameEnglish} Introductory-Electroencephalography`, nameHebrew: `${course.nameHebrew} מבוא לאלקטרואנצפלוגרפיה חישובית` })),
    variants: [{ name: "A", primary: true, picks: SEVEN.map(pickOf), tray: [] }],
    exams: crowdedPeriod(),
  });
  const mounted = await mountCalendar(14, language);
  expect(inView(mounted.querySelector(".exam-weekdays")!)).toBe(width === 1212);

  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  const panel = mounted.querySelector(".week-panel")!.getBoundingClientRect();
  for (const each of inCalendar(mounted)) {
    const box = each.getBoundingClientRect();
    expect(box.left, named(each)).toBeGreaterThanOrEqual(panel.left);
    expect(box.right, named(each)).toBeLessThanOrEqual(panel.right);
    expect(each.scrollWidth, named(each)).toBeLessThanOrEqual(each.clientWidth);
    expect(each.scrollHeight, named(each)).toBeLessThanOrEqual(each.clientHeight);
  }
  // nor is a card over the next one of its day
  const [first, second] = [...dayOf(mounted, "2027-01-21").querySelectorAll("button")].map((each) => each.getBoundingClientRect());
  expect(second!.top).toBeGreaterThanOrEqual(first!.bottom);
});
