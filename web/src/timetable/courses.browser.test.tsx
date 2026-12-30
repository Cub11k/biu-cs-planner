/// <reference types="@vitest/browser-playwright" />
/**
 * The list of Courses and the Course opened from it (#484): looking at one without adding it, what the
 * Plan alone put there, where the focus goes, the line under the week, and the other Courses stepping
 * back without fading. A browser, because it is about presses, focus and what is drawn how large.
 *
 * Fixture data is invented (ADR-0006): the shapes of the course numbers are real, the names are not.
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../index.css";
import { brokenAcross } from "../i18n/broken.ts";
import { t, type Language } from "../i18n/strings.ts";
import type { Offering } from "./catalog.ts";
import { catalogRow, chooseSemester, openCourse, shownSemester, showCourses } from "./driving.ts";
import { installFakeApi, type FakeApi, type FakeVariant } from "./fakeTimetableApi.ts";
import { TimetableScreen } from "./TimetableScreen.tsx";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday"] as const;

/** A Course of one lecture and one tirgul, on a Day of its own, or on the first one's. */
const course = (index: number, day = DAYS[index % 5]!): Offering => ({
  courseNumber: `89-11${index}`,
  nameHebrew: `קורס ארוך למדי מספר ${index}`,
  nameEnglish: `A Course With a Rather Long Name ${index}`,
  credits: { known: true, total: 5 },
  semesters: ["fall"],
  groups: [
    {
      number: "01",
      lessonType: "הרצאה",
      lecturers: ["ד״ר בדויה"],
      meetings: [{ semester: "fall", day, start: "10:00", end: "12:00" }],
    },
    {
      number: "02",
      lessonType: "תרגיל",
      lecturers: [],
      meetings: [{ semester: "fall", day, start: "14:00", end: "16:00" }],
    },
  ],
  exams: { known: false, sittings: [] },
});
const SEVEN = [0, 1, 2, 3, 4, 5, 6].map((index) => course(index));
const [FIRST, SECOND] = SEVEN as [Offering, Offering];

const lectureOf = (offering: Offering): FakeVariant["picks"][number] => ({
  courseNumber: offering.courseNumber,
  lessonType: "הרצאה",
  groupNumber: "01",
  meetings: [...offering.groups[0]!.meetings],
});

let fake: FakeApi;
let host: HTMLElement | undefined;
let root: Root | undefined;
let startedAt = "";

beforeEach(() => {
  startedAt = `${location.pathname}${location.search}${location.hash}`;
});

afterEach(async () => {
  history.replaceState(null, "", startedAt);
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  fake.restore();
  await page.viewport(1920, 900);
});

async function openWeek(
  options: Partial<Parameters<typeof installFakeApi>[0]> = {},
  language: Language = "en",
): Promise<HTMLElement> {
  fake = installFakeApi({ offerings: SEVEN, ...options });
  const mounted = document.createElement("div");
  host = mounted;
  document.body.append(mounted);
  root = createRoot(mounted);
  root.render(
    <TimetableScreen language={language} onLanguage={() => {}} today={new Date(2026, 9, 15)} workspaceChanges={0} />,
  );
  await vi.waitFor(() => {
    if (mounted.querySelector('[data-generator="toggle"]:not([disabled])') === null) throw new Error("not read yet");
  });
  return mounted;
}

const until = (check: () => void) => vi.waitFor(check);
const saves = () => fake.sent.filter((request) => request.method !== "GET");
const tiles = (mounted: HTMLElement, courseNumber: string): HTMLElement[] =>
  [...mounted.querySelectorAll<HTMLElement>(".day-column .tile")].filter((tile) => tile.textContent?.includes(courseNumber));
/**
 * The lines of `element`'s text a student sees, each from left to right: a character that is clipped, or
 * that nothing on the page is hit at, is not one.
 */
function drawnLines(element: HTMLElement): string[] {
  element.closest(".tile")!.scrollIntoView({ block: "center" });
  const lines = new Map<number, { left: number; character: string }[]>();
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
    for (let at = 0; at < text.nodeValue!.length; at += 1) {
      const range = document.createRange();
      range.setStart(text, at);
      range.setEnd(text, at + 1);
      const { left, top, width, height } = range.getBoundingClientRect();
      const hit = width > 0 ? document.elementFromPoint(left + width / 2, top + height / 2) : null;
      // the text's own element, since text that is clipped away may have other text drawn where it is
      if (hit === null || hit !== text.parentElement) continue;
      const middle = top + height / 2;
      // the times may be drawn smaller than what is on their line
      const line = [...lines.keys()].find((other) => Math.abs(other - middle) < 4) ?? middle;
      lines.set(line, [...(lines.get(line) ?? []), { left, character: text.nodeValue![at]! }]);
    }
  }
  return [...lines].sort(([a], [b]) => a - b).map(([, line]) => line.sort((a, b) => a.left - b.left).map(({ character }) => character).join(""));
}
const variant = (over: Partial<FakeVariant>): FakeVariant => ({ name: "A", primary: true, picks: [], tray: [], ...over });

it("shows a Course on the week to look at, and saves nothing until it is added", async () => {
  const mounted = await openWeek();

  const panel = await openCourse(mounted, FIRST.courseNumber);

  await until(() => expect(tiles(mounted, FIRST.courseNumber)).toHaveLength(2));
  expect(panel.textContent).toContain(t("en", "courseLooking"));
  expect(panel.querySelector("[data-tray-remove]")).toBeNull();
  expect(saves()).toEqual([]);

  // gone again, from the week and from the list, with nothing asked of the server
  await showCourses(mounted);
  await until(() => expect(tiles(mounted, FIRST.courseNumber)).toHaveLength(0));
  expect(mounted.textContent).toContain(t("en", "trayEmpty"));
  expect(saves()).toEqual([]);

  // and added from its panel, which stays open over it
  await openCourse(mounted, FIRST.courseNumber);
  mounted.querySelector<HTMLButtonElement>('[data-course-panel] [data-tray-add]')!.click();
  await until(() => expect(fake.labels).toHaveLength(1));
  await until(() => expect(mounted.querySelector("[data-course-panel] [data-tray-remove]")).not.toBeNull());
  expect(mounted.textContent).not.toContain(t("en", "courseLooking"));
});

it("lists a Course's Groups by Lesson Type, each with its time, who teaches it and what it Clashes with", async () => {
  const clashing = course(9, "sunday");
  const mounted = await openWeek({
    offerings: [FIRST, clashing],
    variants: [variant({ tray: [FIRST.courseNumber], picks: [lectureOf(FIRST)] })],
  });

  const panel = await openCourse(mounted, clashing.courseNumber);

  await until(() => expect(panel.querySelector("[data-clashes-with]")).not.toBeNull());
  expect([...panel.querySelectorAll("h3")].map((heading) => heading.textContent)).toEqual(["Lecture", "Tirgul"]);
  const [lecture, tirgul] = [...panel.querySelectorAll<HTMLElement>("[data-group]")];
  expect(lecture!.textContent).toContain("Sunday 10:00–12:00");
  expect(lecture!.textContent).toContain("ד״ר בדויה");
  expect(lecture!.querySelector("[data-clashes-with]")!.textContent).toContain("A Course With a Rather Long Name 0");
  expect(tirgul!.querySelector("[data-clashes-with]")).toBeNull();

  // pressing it there is pressing it on the week, and the Clash is never a reason to refuse it
  lecture!.click();
  await until(() => expect(lecture!.getAttribute("aria-pressed")).toBe("true"));
  expect(tiles(mounted, clashing.courseNumber)[0]!.classList.contains("is-picked")).toBe(true);
});

it("offers no Remove for a Course only the Plan put there, and links to the Plan instead", async () => {
  const mounted = await openWeek({ variants: [variant({ tray: [SECOND.courseNumber] })], planned: [FIRST.courseNumber] });

  const panel = await openCourse(mounted, FIRST.courseNumber);

  expect(panel.querySelector("[data-from-plan]")!.textContent).toContain(t("en", "courseFromPlan"));
  expect(panel.querySelector<HTMLAnchorElement>("[data-from-plan] a")!.getAttribute("href")).toBe("/plan");
  expect(panel.querySelector("[data-tray-remove]")).toBeNull();
  expect(panel.querySelector("[data-tray-add]")).toBeNull();

  await showCourses(mounted);
  const added = await openCourse(mounted, SECOND.courseNumber);
  expect(added.querySelector("[data-tray-remove]")).not.toBeNull();
  expect(added.querySelector("[data-from-plan]")).toBeNull();
});

it("tags a Year-long Course, in the list, in the search and where it is open", async () => {
  const yearLong: Offering = { ...FIRST, semesters: ["fall", "spring"] };
  const mounted = await openWeek({ offerings: [yearLong, SECOND], variants: [variant({ tray: [yearLong.courseNumber] })] });

  expect(mounted.querySelectorAll(".tray-entry [data-year-long]")).toHaveLength(1);
  expect((await catalogRow(mounted, yearLong.courseNumber)).querySelector("[data-year-long]")).not.toBeNull();
  expect((await catalogRow(mounted, SECOND.courseNumber)).querySelector("[data-year-long]")).toBeNull();
  const panel = await openCourse(mounted, yearLong.courseNumber);
  expect(panel.querySelector("h2 [data-year-long]")!.textContent).toBe(t("en", "trayYearLong"));
});

/** One lecture on Sunday, from `start` to `end`. */
const long = (index: number, start: string, end: string): Offering => {
  const offering = course(index, "sunday");
  const [lecture] = offering.groups;
  return { ...offering, groups: [{ ...lecture!, meetings: [{ semester: "fall", day: "sunday", start, end }] }] };
};

/** The same with no English name, which an answer leaves out rather than sends empty. */
const hebrewOnly = ({ nameEnglish: _, ...offering }: Offering, nameHebrew: string): Offering => ({ ...offering, nameHebrew });

it.each(
  (["en", "he"] as const).flatMap((language) => ([[1440, 900], [390, 844]] as const).map(([width, height]) => ({ language, width, height }))),
)("never breaks a time range, nor cuts one short, in a tile in $language at $width", async ({ language, width, height }) => {
  await page.viewport(width, height);
  // the first alone on its hours, and the other two side by side
  const offerings = [long(0, "08:00", "11:00"), long(1, "12:00", "15:00"), long(2, "12:00", "15:00")];
  const mounted = await openWeek({ offerings, variants: [variant({ picks: offerings.map(lectureOf) })] }, language);
  await until(() => expect(mounted.querySelectorAll(".day-column .tile")).toHaveLength(3));

  const ranges = [...mounted.querySelectorAll<HTMLElement>(".day-column .tile bdi")];
  expect(ranges).toHaveLength(3);
  const drawn = ranges.filter((range) => drawnLines(range).length > 0);
  for (const range of drawn) {
    expect(range.getClientRects()).toHaveLength(1);
    const [text, tile] = [range.getBoundingClientRect(), range.closest(".tile")!.getBoundingClientRect()];
    expect(text.left).toBeGreaterThanOrEqual(tile.left);
    expect(text.right).toBeLessThanOrEqual(tile.right);
    expect(text.bottom).toBeLessThanOrEqual(tile.bottom);
  }
  // half a day's column on a phone has no room for one, whatever the font, so it is left out there
  if (width === 390) expect(drawn).not.toContain(ranges[1]);
  else expect(drawn).toEqual(ranges);
});

it.each(["en", "he"] as const)("draws the last hour's label whole, in %s", async (language) => {
  const mounted = await openWeek({ variants: [variant({ picks: [lectureOf(FIRST)] })] }, language);
  await until(() => expect(mounted.querySelectorAll(".day-column .tile")).toHaveLength(1));
  const last = [...mounted.querySelectorAll<HTMLElement>(".hour-label")].at(-1)!;
  last.scrollIntoView({ block: "center" });
  const { left, width, top, bottom } = last.getBoundingClientRect();
  for (const y of [top + 1, bottom - 1]) expect(document.elementFromPoint(left + width / 2, y)).toBe(last);
});

it("keeps the line under the week to one row for seven Courses with nothing picked, at 1440×900", async () => {
  await page.viewport(1440, 900);
  const mounted = await openWeek({ variants: [variant({ tray: SEVEN.map((each) => each.courseNumber) })] });

  const line = mounted.querySelector<HTMLElement>(".week-line")!;
  await until(() => expect(line.textContent).toBe(t("en", "weekNeedGroups", { count: 7 })));
  const entry = line.querySelector<HTMLElement>("button")!;
  const one = parseFloat(getComputedStyle(entry).lineHeight);
  expect(entry.getClientRects()).toHaveLength(1);
  expect(entry.getBoundingClientRect().height).toBeLessThan(2 * one);
  expect(line.getBoundingClientRect().height).toBeLessThan(3 * one);
  // and is on screen with the week, not under it
  expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(900);

  // each press goes on to the next of them
  for (const { courseNumber } of [FIRST, SECOND]) {
    entry.click();
    await until(() => expect(mounted.querySelector(`[data-course-panel="${courseNumber}"]`)).not.toBeNull());
  }
});

it("names the one Course that needs a Group and what it needs, and then that every one is set", async () => {
  const mounted = await openWeek({ variants: [variant({ tray: [FIRST.courseNumber], picks: [lectureOf(FIRST)] })] });
  const line = mounted.querySelector<HTMLElement>(".week-line")!;
  await until(() =>
    expect(line.textContent).toBe(
      t("en", "weekNeedsGroup", { course: "A Course With a Rather Long Name 0", lessonType: "tirgul" }),
    ),
  );

  line.querySelector("button")!.click();
  await until(() => expect(tiles(mounted, "Tirgul · 02")).toHaveLength(1));
  tiles(mounted, "Tirgul · 02")[0]!.click();

  await until(() => expect(line.textContent).toBe(t("en", "weekAllSet")));
});

it("names each Clash, and opens its Course from there", async () => {
  const mounted = await openWeek({
    variants: [variant({ picks: [lectureOf(FIRST), lectureOf(SECOND)] })],
    blockedTimes: [{ semester: "fall", day: "monday", start: "11:00", end: "13:00", label: "work" }],
  });
  const named = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLButtonElement>(".week-line [data-clash]");
    if (found === null) throw new Error("no Clash is named");
    return found;
  });
  expect(named.textContent).toBe(
    t("en", "clashWithBlocked", { group: "A Course With a Rather Long Name 1 Lecture 01", label: "work" }),
  );
  // the row of that Course says so too, and no other's does
  expect([...mounted.querySelectorAll(".tray-entry")].map((row) => row.querySelector(".is-clash") !== null)).toEqual([false, true]);

  named.click();

  await until(() => expect(mounted.querySelector(`[data-course-panel="${SECOND.courseNumber}"]`)).not.toBeNull());
  expect(saves()).toEqual([]);

  // pressed again with that Course open, it takes the student to it
  named.focus();
  named.click();
  await until(() => expect(document.activeElement).toBe(mounted.querySelector("[data-course-panel] h2")));
});

/** A lecture over ten Blocked Times, which is ten Clashes. */
const crowd = async (width: number, height: number, language: Language = "en") => {
  await page.viewport(width, height);
  const blockedTimes = Array.from({ length: 10 }, (_, index) => ({
    semester: "fall" as const,
    day: "sunday" as const,
    start: "10:00",
    end: `11:${10 + index}`,
    label: `a rather long word for work ${index}`,
  }));
  const mounted = await openWeek({ blockedTimes, variants: [variant({ picks: [lectureOf(FIRST)] })] }, language);
  await until(() => expect(mounted.querySelectorAll("[data-clash]")).toHaveLength(10));
  return {
    mounted,
    line: mounted.querySelector<HTMLElement>(".week-line")!,
    fold: mounted.querySelector<HTMLButtonElement>("[data-week-line-fold]")!,
    inSight: () => [...mounted.querySelectorAll<HTMLElement>("[data-clash]")].filter((entry) => entry.checkVisibility()),
  };
};

it.each(["en", "he"] as const)("keeps ten Warnings to two rows on a phone until they are opened, in %s", async (language) => {
  const { mounted, line, fold, inSight } = await crowd(390, 844, language);

  const row = parseFloat(getComputedStyle(line).lineHeight);
  expect(line.getBoundingClientRect().height).toBeLessThan(3.5 * row);
  expect(inSight()).toHaveLength(1);
  expect(inSight()[0]!.getBoundingClientRect().height).toBeLessThan(1.5 * row);
  expect(fold.checkVisibility()).toBe(true);
  // the Clashes, and the tirgul the Course still needs
  expect(fold.textContent).toBe(t(language, "weekLineUnfold", { count: 11 }));
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);

  // by touch, and shut again
  await userEvent.click(fold);
  expect(inSight()).toHaveLength(10);
  expect(line.getBoundingClientRect().height).toBeLessThanOrEqual(0.6 * 844 + 1);
  await userEvent.click(fold);
  expect(inSight()).toHaveLength(1);

  // and by keyboard, to the last of them, which opens what it is about
  fold.focus();
  await userEvent.keyboard("{Enter}");
  for (let entry = 0; entry < 10; entry += 1) await userEvent.tab();
  const last = inSight().at(-1)!;
  expect(document.activeElement).toBe(last);
  const [box, around] = [last.getBoundingClientRect(), line.getBoundingClientRect()];
  expect(box.top).toBeGreaterThanOrEqual(around.top);
  expect(box.bottom).toBeLessThanOrEqual(around.bottom);
  await userEvent.keyboard("{Enter}");
  await until(() => expect(mounted.querySelector("[data-course-panel]")).not.toBeNull());
});

/** A lecture in two Clashes already, and the tirgul that a third Blocked Time is over, not picked yet. */
const clashingTirgul = async (width: number, language: Language) => {
  await page.viewport(width, 844);
  const over = (label: string, start: string, end: string) => ({ semester: "fall" as const, day: "sunday" as const, start, end, label });
  const mounted = await openWeek(
    {
      blockedTimes: [over("work", "10:00", "11:00"), over("commute", "11:00", "12:00"), over("training", "14:00", "15:00")],
      variants: [variant({ picks: [lectureOf(FIRST)] })],
      exams: "unreadable",
    },
    language,
  );
  await until(() => expect(mounted.querySelectorAll("[data-clash]")).toHaveLength(2));
  // the exam period is read after the week, and its entry comes to the line then
  await until(() => expect(mounted.querySelector("[data-exams-unread]")).not.toBeNull());
  await openCourse(mounted, FIRST.courseNumber);
  const news = mounted.querySelector<HTMLElement>("[data-week-line-news]")!;
  /** Every text put in the live region, in order: what a screen reader is given to say. */
  const said: string[] = [];
  const watching = new MutationObserver((changes) =>
    said.push(...changes.flatMap((change) => [...change.addedNodes].map((node) => node.textContent ?? ""))),
  );
  watching.observe(news, { childList: true, subtree: true, characterData: true });
  return {
    mounted,
    news,
    said,
    line: mounted.querySelector<HTMLElement>(".week-line")!,
    fold: () => mounted.querySelector<HTMLButtonElement>("[data-week-line-fold]")!,
    pickTirgul: () => tiles(mounted, language === "en" ? "Tirgul · 02" : "תרגיל · 02")[0]!.click(),
  };
};
const trainingClash = (language: Language): string =>
  t(language, "clashWithBlocked", {
    group: language === "en" ? "A Course With a Rather Long Name 0 Tirgul 02" : "קורס ארוך למדי מספר 0 תרגיל 02",
    label: "training",
  });

it.each(["en", "he"] as const)("says a new Clash the folded line hides, once, in %s (#522)", async (language) => {
  const { mounted, news, said, line, fold, pickTirgul } = await clashingTirgul(390, language);
  expect(news.getAttribute("aria-live")).toBe("polite");
  // what was there when the week and its exam period were first read is not news
  expect(news.textContent).toBe("");

  pickTirgul();

  await until(() => expect(news.textContent).toBe(trainingClash(language)));
  expect(news.checkVisibility()).toBe(true);
  const hidden = [...mounted.querySelectorAll<HTMLElement>("[data-clash]")].at(-1)!;
  expect(hidden.textContent).toBe(trainingClash(language));
  expect(hidden.checkVisibility()).toBe(false);
  expect(line.getBoundingClientRect().height).toBeLessThan(3.5 * parseFloat(getComputedStyle(line).lineHeight));

  // opened and folded again, nothing is said a second time
  for (const expanded of ["true", "false"]) {
    await userEvent.click(fold());
    await until(() => expect(fold().getAttribute("aria-expanded")).toBe(expanded));
    expect(news.textContent).toBe("");
  }

  // nor when another writer takes the first Blocked Time away, and the others move up a place
  fake.blockedTimes.shift();
  const changed = (workspaceChanges: number) =>
    root!.render(
      <TimetableScreen language={language} onLanguage={() => {}} today={new Date(2026, 9, 15)} workspaceChanges={workspaceChanges} />,
    );
  changed(1);
  await until(() => expect(mounted.querySelectorAll("[data-clash]")).toHaveLength(2));

  // nor when the Variant is renamed, for which the exam period is read again
  let examsLeft = false;
  const leaving = new MutationObserver(() => (examsLeft ||= mounted.querySelector("[data-exams-unread]") === null));
  leaving.observe(line, { childList: true });
  fake.variants[0]!.name = "Renamed";
  changed(2);
  await until(() => expect(examsLeft).toBe(true));
  await until(() => expect(mounted.querySelector("[data-exams-unread]")).not.toBeNull());
  leaving.disconnect();
  expect(news.textContent).toBe("");
  expect(said).toEqual([trainingClash(language)]);
});

it("leaves a Clash it has said to the line itself once that shows it first", async () => {
  const { mounted, news, pickTirgul } = await clashingTirgul(390, "en");
  pickTirgul();
  await until(() => expect(news.textContent).toBe(trainingClash("en")));

  fake.blockedTimes.splice(0, 2);
  root!.render(<TimetableScreen language="en" onLanguage={() => {}} today={new Date(2026, 9, 15)} workspaceChanges={1} />);

  await until(() => expect(mounted.querySelectorAll("[data-clash]")).toHaveLength(1));
  expect(mounted.querySelector<HTMLElement>("[data-clash]")!.checkVisibility()).toBe(true);
  await until(() => expect(news.textContent).toBe(""));
});

it("leaves a new Clash to the line itself while it is opened, and on a wide screen", async () => {
  const opened = await clashingTirgul(390, "en");
  await userEvent.click(opened.fold());
  opened.pickTirgul();
  await until(() => expect(opened.mounted.querySelectorAll("[data-clash]")).toHaveLength(3));
  await userEvent.click(opened.fold());
  await until(() => expect(opened.fold().getAttribute("aria-expanded")).toBe("false"));
  expect(opened.said).toEqual([]);
  root!.unmount();
  host!.remove();
  fake.restore();

  const wide = await clashingTirgul(1440, "en");
  wide.pickTirgul();
  await until(() => expect(wide.mounted.querySelectorAll("[data-clash]")).toHaveLength(3));
  expect(wide.news.checkVisibility()).toBe(false);
});

it("folds no Warning on a wide screen", async () => {
  const { fold, inSight } = await crowd(1440, 900);
  expect(inSight()).toHaveLength(10);
  expect(fold.checkVisibility()).toBe(false);
});

it("never says a Course is not in a Catalog that was not read", async () => {
  const mounted = await openWeek({
    offerings: [],
    catalogs: { "2027/fall": null },
    variants: [variant({ tray: [FIRST.courseNumber] })],
  });
  // no Catalog for the year is a Catalog without it
  await until(() => expect(mounted.querySelector(".tray-entry .tag")?.textContent).toBe(t("en", "trayNotInCatalog")));

  // one that could not be read is not
  const served = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).includes("/api/catalog/") ? new Response("<html>") : served(input, init)) as typeof fetch;
  root!.render(<TimetableScreen language="en" onLanguage={() => {}} today={new Date(2026, 9, 15)} workspaceChanges={1} />);
  await until(() => expect(mounted.textContent).toContain(t("en", "catalogAnswerUnreadable")));
  expect(mounted.querySelector(".tray-entry .tag")).toBeNull();
  expect(mounted.querySelector(".week-line")!.textContent).toBe(t("en", "weekMissingNoCatalog"));
});

it("keeps a refusal in sight however far the week is scrolled", async () => {
  await page.viewport(1440, 500);
  const mounted = await openWeek({ variants: [variant({ tray: [FIRST.courseNumber] })] });
  await openCourse(mounted, FIRST.courseNumber);
  fake.changeUnderneath = true;
  window.scrollTo(0, document.documentElement.scrollHeight);
  expect(window.scrollY).toBeGreaterThan(100);
  tiles(mounted, "Tirgul · 02")[0]!.click();

  const strip = mounted.querySelector<HTMLElement>(".notice-strip")!;
  await until(() => expect(strip.textContent).toContain(t("en", "picksStaleStillPossible").slice(0, 12)));
  const { top, bottom } = strip.getBoundingClientRect();
  expect(top).toBeGreaterThanOrEqual(0);
  expect(bottom).toBeLessThanOrEqual(500);
});

it("takes the other Courses' colour while one is open, and never fades them", async () => {
  const mounted = await openWeek({
    variants: [variant({ tray: [FIRST.courseNumber, SECOND.courseNumber], picks: [lectureOf(FIRST), lectureOf(SECOND)] })],
  });
  const other = () => tiles(mounted, SECOND.courseNumber)[0]!;
  const edge = () => getComputedStyle(other()).borderInlineStartColor;
  const before = edge();
  const text = getComputedStyle(other()).color;

  await openCourse(mounted, FIRST.courseNumber);

  await until(() => expect(edge()).not.toBe(before));
  expect(getComputedStyle(other()).opacity).toBe("1");
  expect(getComputedStyle(other()).color).toBe(text);

  // a press on it opens it, rather than taking away a Pick that was only being looked at
  other().click();
  await until(() => expect(mounted.querySelector(`[data-course-panel="${SECOND.courseNumber}"]`)).not.toBeNull());
  await until(() => expect(edge()).toBe(before));
  expect(saves()).toEqual([]);
});

it("puts the focus on the Course opened, and back on its row when it is closed", async () => {
  const mounted = await openWeek({ variants: [variant({ tray: [FIRST.courseNumber, SECOND.courseNumber] })] });
  const row = () => mounted.querySelector<HTMLButtonElement>(`[data-course="${SECOND.courseNumber}"] button`)!;

  row().focus();
  await userEvent.keyboard("{Enter}");
  await until(() => expect(document.activeElement).toBe(mounted.querySelector("[data-course-panel] h2")));
  await showCourses(mounted);
  await until(() => expect(document.activeElement).toBe(row()));

  // removed, there is no row to go back to
  (await openCourse(mounted, SECOND.courseNumber)).querySelector<HTMLButtonElement>("[data-tray-remove]")!.click();
  await until(() => expect(mounted.querySelector("[data-add-course]")).not.toBeNull());
  await until(() => expect(document.activeElement).toBe(mounted.querySelector("[data-add-course]")));
});

it("closes the search on Escape with nothing opened or added, and gives the focus back", async () => {
  const mounted = await openWeek();
  const add = mounted.querySelector<HTMLButtonElement>("[data-add-course]")!;
  add.focus();
  await userEvent.keyboard("{Enter}");
  await until(() => expect(document.activeElement).toBe(mounted.querySelector('[data-add-dialog] input[type="search"]')));

  await userEvent.keyboard("{Escape}");

  await until(() => expect(mounted.querySelector("[data-add-dialog]")).toBeNull());
  expect(document.activeElement).toBe(add);
  expect(saves()).toEqual([]);
});

it("leaves the Course open behind with its Semester", async () => {
  const mounted = await openWeek();
  await openCourse(mounted, FIRST.courseNumber);

  await chooseSemester(mounted, "spring");

  await until(() => expect(shownSemester(mounted)).toBe("spring"));
  await until(() => expect(mounted.querySelector("[data-course-panel]")).toBeNull());
});

it.each(
  (["en", "he"] as const).flatMap((language) => [2, 3].map((abreast) => ({ language, abreast }))),
)("draws the Course name alone, to be read, in $abreast Groups side by side on a phone, in $language (#521)", async ({ language, abreast }) => {
  await page.viewport(390, 844);
  // and one with the day to itself, which has room for its number
  const alone = long(0, "08:00", "11:00");
  const offerings = [alone, ...[1, 2, 3].slice(0, abreast).map((index) => long(index, "12:00", "15:00"))];
  const mounted = await openWeek({ offerings, variants: [variant({ picks: offerings.map(lectureOf) })] }, language);
  await until(() => expect(mounted.querySelectorAll(".day-column .tile")).toHaveLength(abreast + 1));

  for (const offering of offerings) {
    const [tile] = tiles(mounted, offering.courseNumber) as [HTMLElement];
    const [name, detail] = [tile.querySelector<HTMLElement>(".tile-name")!, tile.querySelector<HTMLElement>(".tile-detail")!];
    const [text, box] = [name.getBoundingClientRect(), tile.getBoundingClientRect()];
    expect(text.left).toBeGreaterThanOrEqual(box.left);
    expect(text.right).toBeLessThanOrEqual(box.right);
    expect(drawnLines(name)).not.toEqual([]);
    expect(parseFloat(getComputedStyle(name).fontSize)).toBeGreaterThanOrEqual(11);

    if (offering === alone) expect(drawnLines(detail)[0]).toContain(offering.courseNumber);
    else expect(drawnLines(detail)).toEqual([]);
    for (const part of detail.querySelectorAll("*")) expect(parseFloat(getComputedStyle(part).fontSize)).toBeGreaterThanOrEqual(9);

    // what is not drawn is still said
    const [title, lecture, times] = [language === "en" ? offering.nameEnglish : offering.nameHebrew, language === "en" ? "Lecture" : "הרצאה", offering === alone ? "08:00–11:00" : "12:00–15:00"];
    await expect
      .element(page.getByRole("button", { name: `${title} ${offering.courseNumber} · ${lecture} · 01 · ${times}`, exact: true }))
      .toBeInTheDocument();
  }
});

/** How far the letters of a name drawn along its tile reach past what the tile shows of them, on either side of its line. */
function cutAcross(name: HTMLElement): number {
  const { fontWeight, fontSize, fontFamily, writingMode } = getComputedStyle(name);
  expect(writingMode).toBe("vertical-rl");
  const context = document.createElement("canvas").getContext("2d")!;
  const measured = (times: number): TextMetrics => {
    context.font = `${fontWeight} ${times * parseFloat(fontSize)}px ${fontFamily}`;
    return context.measureText(name.textContent!);
  };
  // measured large, because a canvas rounds what letters take to whole pixels
  const ink = measured(100);
  const range = document.createRange();
  range.selectNodeContents(name);
  // the letters lie on their side, with their feet to the left
  const baseline = range.getBoundingClientRect().left + measured(1).fontBoundingBoxDescent;
  const tile = name.closest<HTMLElement>(".tile")!;
  const [box, inside] = [name.getBoundingClientRect(), tile.getBoundingClientRect().left + tile.clientLeft];
  return Math.max(
    Math.max(box.left, inside) - (baseline - ink.actualBoundingBoxDescent / 100),
    baseline + ink.actualBoundingBoxAscent / 100 - Math.min(box.right, inside + tile.clientWidth),
  );
}

it.each(
  (["en", "he"] as const).flatMap((language) =>
    [
      { width: 390, abreast: 4, days: 5, least: 11 },
      { width: 390, abreast: 5, days: 5, least: 9 },
      { width: 390, abreast: 4, days: 6, least: 9 },
      // Picks, so all of them are drawn whatever room there is (#534)
      { width: 360, abreast: 4, days: 5, least: 9 },
      { width: 360, abreast: 5, days: 5, least: 9 },
      { width: 430, abreast: 5, days: 5, least: 9 },
      // lanes of 12 px and little more, where a Pick's thick edge would take the name's room (#534)
      { width: 375, abreast: 5, days: 5, least: 9 },
      { width: 378, abreast: 5, days: 5, least: 9 },
    ].map((week) => ({ language, ...week })),
  ),
)("cuts no letter of a Course name across its line, in $abreast Groups side by side in a week of $days days at $width px, in $language (#529)", async ({ language, width, abreast, days, least }) => {
  await page.viewport(width, 844);
  const offerings = SEVEN.slice(0, abreast).map((_, index) => long(index, "12:00", "15:00"));
  // Friday is shown once something is on it
  const blockedTimes = days === 6 ? [{ semester: "fall" as const, day: "friday" as const, start: "08:00", end: "09:00", label: "work" }] : [];
  const mounted = await openWeek({ offerings, variants: [variant({ picks: offerings.map(lectureOf) })], blockedTimes }, language);
  await until(() => expect(mounted.querySelectorAll(".day-column .tile")).toHaveLength(abreast));
  expect(mounted.querySelectorAll(".day-column")).toHaveLength(days);

  for (const name of mounted.querySelectorAll<HTMLElement>(".day-column .tile-name")) {
    // half a pixel is the edge of a letter, not a part of it
    expect(cutAcross(name)).toBeLessThan(0.5);
    expect(parseFloat(getComputedStyle(name).fontSize)).toBeGreaterThanOrEqual(least);
    // where the lanes have the room, the name is drawn
    if (name.closest(".tile")!.getBoundingClientRect().width >= 12) expect(getComputedStyle(name).clipPath).toBe("none");
  }
});

/** One Course with this many lectures at one hour, the last starting an hour after the others, and the one of `picked` a Pick. */
async function manyGroups(language: Language, count: number, picked?: string) {
  await page.viewport(390, 844);
  const [lecture] = long(0, "12:00", "15:00").groups;
  const offering = { ...FIRST, groups: Array.from({ length: count }, (_, index) => ({ ...lecture!, number: `0${index + 1}` })) };
  offering.groups[count - 1]!.meetings = [{ semester: "fall", day: "sunday", start: "13:00", end: "16:00" }];
  const picks = offering.groups
    .filter(({ number }) => number === picked)
    .map(({ meetings }) => ({ ...lectureOf(offering), groupNumber: picked!, meetings: [...meetings] }));
  const mounted = await openWeek({ offerings: [offering], variants: [variant({ picks, tray: [FIRST.courseNumber] })] }, language);
  await openCourse(mounted, FIRST.courseNumber);
  const more = await vi.waitFor(() => {
    const block = mounted.querySelector<HTMLElement>("[data-more-groups]");
    if (block === null) throw new Error("nothing is counted yet");
    return block;
  });
  const [name, lectureSaid] = language === "en" ? [offering.nameEnglish, "Lecture"] : [offering.nameHebrew, "הרצאה"];
  /** The week's tile of a Group, drawn or not. */
  const tileOf = (number: string) => tiles(mounted, FIRST.courseNumber).find((tile) => tile.textContent!.includes(`${lectureSaid} · ${number}`));
  return { mounted, more, name: name!, tileOf };
}

it.each(["en", "he"] as const)("draws the Groups that fit and counts the rest, of eight side by side on a phone, in %s (#534)", async (language) => {
  const { mounted, more, name } = await manyGroups(language, 8);

  expect(tiles(mounted, FIRST.courseNumber)).toHaveLength(4);
  const said = language === "en" ? "+4 more" : "עוד 4";
  expect(more.textContent).toBe(said);
  for (const drawn of mounted.querySelectorAll<HTMLElement>(".day-column .tile-name")) {
    expect(cutAcross(drawn)).toBeLessThan(0.5);
    expect(parseFloat(getComputedStyle(drawn).fontSize)).toBeGreaterThanOrEqual(9);
  }
  // the count is drawn whole, along the block
  const [text, box] = [more.querySelector(".tile-name")!, more.getBoundingClientRect()];
  expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight);
  expect(text.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom);
  // beside the others and over none of them
  const others = tiles(mounted, FIRST.courseNumber).map((tile) => tile.getBoundingClientRect());
  for (const other of others) expect(language === "en" ? other.right - box.left : box.right - other.left).toBeLessThan(1);

  // what it opens is in its name, after what it shows, and is where every Group is
  const button = page.getByRole("button", { name: t(language, "weekMoreGroupsLabel", { count: 4, course: name }), exact: true });
  await expect.element(button).toBeInTheDocument();
  expect(more.getAttribute("aria-label")!.startsWith(said)).toBe(true);
  await userEvent.click(more);
  const panel = mounted.querySelector<HTMLElement>("[data-course-panel]")!;
  await until(() => expect(document.activeElement).toBe(panel.querySelector("h2")));
  expect(panel.querySelector("h2")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  expect(panel.querySelectorAll("[data-group]")).toHaveLength(8);
  expect(saves()).toEqual([]);
});

it("draws the Pick among eight Groups side by side, and gives the count its focus once it is taken back (#534)", async () => {
  const { mounted, more, tileOf } = await manyGroups("en", 8, "08");
  const pick = tileOf("08")!;
  expect(pick.classList).toContain("is-picked");
  expect(tileOf("04")).toBeUndefined();
  expect(more.textContent).toBe("+4 more");

  pick.focus();
  await userEvent.keyboard("{Enter}");

  await until(() => expect(tileOf("08")).toBeUndefined());
  expect(tileOf("04")).toBeDefined();
  expect(document.activeElement).toBe(mounted.querySelector("[data-more-groups]"));
});

it("gives the focus to the count at the Pick's own time, and not to one of an earlier day (#534)", async () => {
  await page.viewport(390, 844);
  const [lecture] = long(0, "12:00", "15:00").groups;
  const groupsOn = (day: "sunday" | "tuesday", from: number) =>
    Array.from({ length: 8 }, (_, index) => ({
      ...lecture!,
      number: String(from + index),
      meetings: [{ semester: "fall" as const, day, start: index === 7 ? "13:00" : "12:00", end: "16:00" }],
    }));
  const offering = { ...FIRST, groups: [...groupsOn("sunday", 10), ...groupsOn("tuesday", 20)] };
  const picks = [{ ...lectureOf(offering), groupNumber: "27", meetings: offering.groups.at(-1)!.meetings }];
  const mounted = await openWeek({ offerings: [offering], variants: [variant({ picks, tray: [FIRST.courseNumber] })] });
  await openCourse(mounted, FIRST.courseNumber);
  await until(() => expect(mounted.querySelectorAll("[data-more-groups]")).toHaveLength(2));

  mounted.querySelector<HTMLElement>(".day-column .tile.is-picked")!.focus();
  await userEvent.keyboard("{Enter}");

  await until(() => expect(mounted.querySelector(".day-column .tile.is-picked")).toBeNull());
  expect(document.activeElement).toBe(mounted.querySelectorAll("[data-more-groups]")[1]);
});

it("draws every Group of eight again where the week has the room (#534)", async () => {
  const { mounted } = await manyGroups("en", 8);
  await page.viewport(1440, 900);
  await until(() => expect(tiles(mounted, FIRST.courseNumber)).toHaveLength(8));
  expect(mounted.querySelector("[data-more-groups]")).toBeNull();
});

it("draws a Pick too narrow for its name without it, rather than cut, and it still opens its Course (#534)", async () => {
  await page.viewport(390, 844);
  const offerings = SEVEN.map((_, index) => long(index, "12:00", "15:00"));
  const mounted = await openWeek({ offerings, variants: [variant({ picks: offerings.map(lectureOf) })] });
  await until(() => expect(mounted.querySelectorAll(".day-column .tile")).toHaveLength(7));
  expect(mounted.querySelector("[data-more-groups]")).toBeNull();

  for (const name of mounted.querySelectorAll<HTMLElement>(".day-column .tile-name")) expect(drawnLines(name)).toEqual([]);
  tiles(mounted, "89-116")[0]!.click();
  await until(() => expect(mounted.querySelector('[data-course-panel="89-116"]')).not.toBeNull());
});

it("draws a Course name along a narrow tile at 11 px on a wide screen too (#529)", async () => {
  await page.viewport(1440, 900);
  const offerings = SEVEN.map((_, index) => long(index, "12:00", "15:00"));
  const mounted = await openWeek({ offerings, variants: [variant({ picks: offerings.map(lectureOf) })] });
  await until(() => expect(mounted.querySelectorAll(".day-column .tile")).toHaveLength(7));

  for (const name of mounted.querySelectorAll<HTMLElement>(".day-column .tile-name")) {
    expect(cutAcross(name)).toBeLessThan(0.5);
    expect(getComputedStyle(name).fontSize).toBe("11px");
  }
});

it.each(["en", "he"] as const)("says the times of a tile too short to draw them, in %s (#529)", async (language) => {
  await page.viewport(1440, 900);
  const short = long(0, "12:00", "13:00");
  const mounted = await openWeek({ offerings: [short], variants: [variant({ picks: [lectureOf(short)] })] }, language);
  await until(() => expect(mounted.querySelectorAll(".day-column .tile")).toHaveLength(1));

  const [title, lecture] = language === "en" ? [short.nameEnglish, "Lecture"] : [short.nameHebrew, "הרצאה"];
  await expect
    .element(page.getByRole("button", { name: `${title} ${short.courseNumber} · ${lecture} · 01 · 12:00–13:00`, exact: true }))
    .toBeInTheDocument();
  const drawn = drawnLines(mounted.querySelector<HTMLElement>(".day-column .tile-detail")!).join("");
  expect(drawn).toContain(short.courseNumber);
  expect(drawn).not.toContain("12:00");
  expect(drawn).not.toContain("13:00");
});

it("cuts a name in the other language at its end and not at its beginning (#521)", async () => {
  await page.viewport(390, 844);
  const nameHebrew = "אלגוריתמים ומבני נתונים למתקדמים ולמתחילים גם יחד בסמסטר הזה";
  const offerings = [1, 2].map((index) => hebrewOnly(long(index, "12:00", "15:00"), nameHebrew));
  const mounted = await openWeek({ offerings, variants: [variant({ picks: offerings.map(lectureOf) })] });
  await until(() => expect(mounted.querySelectorAll(".day-column .tile")).toHaveLength(2));

  const drawn = drawnLines(mounted.querySelector<HTMLElement>(".day-column .tile-name")!).join("");
  expect(drawn).not.toBe(nameHebrew);
  expect([...drawn].sort().join("")).toBe([...nameHebrew.slice(0, drawn.length)].sort().join(""));

  // and on a wide screen it stands where the line under it does
  await page.viewport(1440, 900);
  const alone = hebrewOnly(long(3, "12:00", "15:00"), "אלגברה");
  root!.unmount();
  host!.remove();
  fake.restore();
  const wide = await openWeek({ offerings: [alone], variants: [variant({ picks: [lectureOf(alone)] })] });
  await until(() => expect(wide.querySelectorAll(".day-column .tile")).toHaveLength(1));
  const left = (selector: string) => {
    const range = document.createRange();
    range.selectNodeContents(wide.querySelector(selector)!);
    return range.getBoundingClientRect().left;
  };
  expect(Math.abs(left(".tile-name") - left(".tile-detail > span"))).toBeLessThan(2);
});

const LANGUAGES_AND_SCREENS = (["en", "he"] as const).flatMap((language) =>
  ([[1440, 900], [390, 844]] as const).map(([width, height]) => ({ language, width, height })),
);

/** Three Groups side by side, two, and one alone, each with a word no narrow tile holds, and one in the strip. */
async function crowdedDay(language: Language): Promise<HTMLElement> {
  const names = { nameHebrew: "אינפיניטסימליים מתקדמים", nameEnglish: "Incomprehensibilities Explained" };
  const hours = [["08:00", "11:00"], ["11:00", "14:00"], ["11:00", "14:00"], ["14:00", "17:00"], ["14:00", "17:00"], ["14:00", "17:00"]] as const;
  const timed = hours.map(([start, end], index) => ({ ...long(index, start, end), ...names }));
  const untimed = { ...course(7), ...names, groups: [{ ...course(7).groups[0]!, meetings: [] }] };
  const offerings = [...timed, untimed];
  const mounted = await openWeek({ offerings, variants: [variant({ picks: offerings.map(lectureOf) })] }, language);
  await until(() => expect(mounted.querySelectorAll(".tile")).toHaveLength(offerings.length));
  return mounted;
}

it.each(LANGUAGES_AND_SCREENS)("never starts or ends a line of a tile with a separator, in $language at $width (#526)", async ({ language, width, height }) => {
  await page.viewport(width, height);
  const mounted = await crowdedDay(language);

  const lines = [...mounted.querySelectorAll<HTMLElement>(".tile-detail")].flatMap(drawnLines).map((line) => line.trim());
  expect(lines.filter((line) => /^·|·$/.test(line))).toEqual([]);
  // the strip has the room for one, so there are separators to be drawn
  expect(lines.some((line) => line.includes("·"))).toBe(true);
  // and what is said has all of them
  for (const detail of mounted.querySelectorAll(".day-column .tile-detail")) expect(detail.textContent).toMatch(/^89-11\d · \S+ · 01 · \S+–\S+$/);
});

it.each(LANGUAGES_AND_SCREENS)("marks a word of a Course name that a tile cuts, in $language at $width (#526)", async ({ language, width, height }) => {
  await page.viewport(width, height);
  const mounted = await crowdedDay(language);

  let cut = 0;
  for (const name of mounted.querySelectorAll<HTMLElement>(".day-column .tile-name")) {
    const upright = getComputedStyle(name).writingMode === "horizontal-tb";
    const word = document.createRange();
    word.setStart(name.firstChild!, 0);
    word.setEnd(name.firstChild!, name.textContent!.indexOf(" "));
    const marked = await page.screenshot({ element: name, base64: true, save: false });
    // without its mark a word is one rectangle, unless it is broken in two, which would need a mark of its own
    name.style.textOverflow = "clip";
    const parts = word.getClientRects();
    expect(parts).toHaveLength(1);
    if (upright ? parts[0]!.width > name.clientWidth + 1 : parts[0]!.height > name.clientHeight + 1) {
      cut += 1;
      // the mark is in no text and no rectangle: it is there if taking it away changes what is drawn
      expect(await page.screenshot({ element: name, base64: true, save: false })).not.toBe(marked);
    }
    name.style.textOverflow = "";
  }
  expect(cut).toBeGreaterThanOrEqual(width === 1440 ? 3 : 1);
});

it.each(["en", "he"] as const)("never breaks a course number or an Academic Year across lines, in %s (#474)", async (language) => {
  // neither is in the Catalog, so each is named by its number wherever it is said
  const gone = [course(8, "sunday"), course(9, "sunday")];
  const mounted = await openWeek(
    {
      offerings: SEVEN,
      variants: [variant({ tray: [FIRST.courseNumber], picks: [lectureOf(FIRST), ...gone.map(lectureOf)] })],
      blockedTimes: [{ semester: "fall", day: "sunday", start: "11:00", end: "13:00", label: "work" }],
    },
    language,
  );
  await until(() => expect(mounted.querySelectorAll("[data-clash]")).toHaveLength(3));

  expect(brokenAcross(mounted, mounted, { from: 320, to: 480 })).toEqual([]);
  await openCourse(mounted, FIRST.courseNumber);
  expect(brokenAcross(mounted, mounted, { from: 320, to: 480 })).toEqual([]);
});
