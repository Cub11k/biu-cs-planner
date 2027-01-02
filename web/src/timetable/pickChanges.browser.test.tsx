/// <reference types="@vitest/browser-playwright" />
/**
 * A Pick whose Group has moved or is no longer offered (#586), as the student meets it: said on the
 * week, the Course's row, its Groups, the line under the week and the tab of every Variant that holds
 * it, and what can be done about it. Which Picks changed is `core`'s to find, and served by the fake.
 *
 * Fixture data is invented (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import "../index.css";
import { t, type Language } from "../i18n/strings.ts";
import type { Offering } from "./catalog.ts";
import { timesSaid } from "./courses.ts";
import { openCourse } from "./driving.ts";
import { installFakeApi, type FakeApi } from "./fakeTimetableApi.ts";
import { lessonTypeName } from "./lessonType.ts";
import type { BlockedTime, GroupPick, PickChange } from "./picks.ts";
import { TimetableScreen } from "./TimetableScreen.tsx";

const LECTURE = "הרצאה";
const TIRGUL = "תרגיל";
const at = (day: "sunday" | "monday" | "tuesday" | "wednesday" | "thursday", start: string, end: string) => [{ semester: "fall" as const, day, start, end }];
const group = (lessonType: string, number: string, meetings: GroupPick["meetings"]) => ({ number, lessonType, lecturers: [], meetings });
const offering = (courseNumber: string, nameEnglish: string, nameHebrew: string, groups: Offering["groups"]): Offering => ({
  courseNumber,
  nameEnglish,
  nameHebrew,
  credits: { known: true, total: 5 },
  semesters: ["fall"],
  groups,
  exams: { known: false, sittings: [] },
});

const OFFERINGS = [
  // its lecture was on Sunday when it was picked, and its tirgul 01 is not there any more
  offering("89-110", "Invented Programming", "תכנות מומצא", [
    group(LECTURE, "01", at("monday", "10:00", "12:00")),
    group(TIRGUL, "02", at("tuesday", "14:00", "16:00")),
  ]),
  offering("89-120", "Invented Algebra", "אלגברה מומצאת", [group(LECTURE, "01", at("wednesday", "12:00", "14:00"))]),
];
const pick = (courseNumber: string, lessonType: string, groupNumber: string, meetings: GroupPick["meetings"]): GroupPick => ({
  courseNumber,
  lessonType,
  groupNumber,
  meetings,
});
const OLD = at("sunday", "10:00", "12:00");
const PICKS = [
  pick("89-110", LECTURE, "01", OLD),
  pick("89-110", TIRGUL, "01", at("tuesday", "10:00", "12:00")),
  pick("89-120", LECTURE, "01", at("wednesday", "10:00", "12:00")),
];
const MOVED: PickChange = {
  courseNumber: "89-110",
  lessonType: LECTURE,
  groupNumber: "01",
  kind: "moved",
  before: OLD,
  after: at("monday", "10:00", "12:00"),
  clashes: [
    {
      kind: "meeting-blocked-time",
      overlap: { semester: "fall", day: "monday", start: "11:00", end: "12:00" },
      group: { courseNumber: "89-110", lessonType: LECTURE, number: "01" },
      meeting: at("monday", "10:00", "12:00")[0]!,
      blockedTime: { semester: "fall", day: "monday", start: "11:00", end: "13:00", label: "Shift" },
      blockedTimeIndex: 0,
    },
  ],
};
const GONE: PickChange = { courseNumber: "89-110", lessonType: TIRGUL, groupNumber: "01", kind: "gone" };
const MOVED_TOO: PickChange = {
  courseNumber: "89-120",
  lessonType: LECTURE,
  groupNumber: "01",
  kind: "moved",
  before: PICKS[2]!.meetings,
  after: at("wednesday", "12:00", "14:00"),
  clashes: [],
};

let fake: FakeApi;
let host: HTMLElement | undefined;
let root: Root | undefined;

afterEach(async () => {
  root?.unmount();
  host?.remove();
  root = host = undefined;
  document.documentElement.removeAttribute("dir");
  fake.restore();
  await page.viewport(1440, 900);
});

/** The week once its marks are on it. A has every changed Pick, B the moved lecture alone, C none. */
async function open(language: Language, width = 1440): Promise<HTMLElement> {
  await page.viewport(width, 900);
  fake = installFakeApi({
    offerings: OFFERINGS,
    variants: [
      { name: "A", primary: true, picks: PICKS, tray: [] },
      { name: "B", primary: false, picks: [PICKS[0]!], tray: [] },
      { name: "C", primary: false, picks: [], tray: [] },
    ],
    pickChanges: { A: [MOVED, GONE, MOVED_TOO], B: [MOVED] },
  });
  const mounted = document.createElement("div");
  host = mounted;
  document.body.append(mounted);
  document.documentElement.dir = language === "he" ? "rtl" : "ltr";
  root = createRoot(mounted);
  root.render(<TimetableScreen language={language} onLanguage={() => {}} today={new Date(2026, 9, 15)} workspaceChanges={0} />);
  await vi.waitFor(() => expect(mounted.querySelectorAll(".tile [data-pick-change]")).toHaveLength(3));
  // the names come with the Catalog
  await vi.waitFor(() => expect(mounted.querySelector(".tray-entry")!.textContent).toContain(language === "he" ? "תכנות מומצא" : "Invented Programming"));
  return mounted;
}

const all = (mounted: HTMLElement, selector: string): HTMLElement[] => [...mounted.querySelectorAll<HTMLElement>(selector)];
const one = (mounted: HTMLElement, selector: string): HTMLElement => {
  const [found, ...more] = all(mounted, selector);
  if (found === undefined || more.length > 0) throw new Error(`${more.length + (found ? 1 : 0)} of ${selector}`);
  return found;
};
const posts = () => fake.sent.filter(({ pathname }) => pathname.endsWith("/picks/new-times"));
const openProgramming = async (mounted: HTMLElement): Promise<void> => {
  one(mounted, '.tray-entry[data-course="89-110"] button').click();
  await vi.waitFor(() => one(mounted, '[data-course-panel="89-110"]'));
};

describe.each(["en", "he"] as const)("in %s", (language) => {
  const say = (key: Parameters<typeof t>[1], values?: Record<string, string | number>): string => t(language, key, values);
  const course = language === "he" ? "תכנות מומצא" : "Invented Programming";
  const lecture = `${lessonTypeName(LECTURE, language)} 01`;
  const tirgul = `${lessonTypeName(TIRGUL, language)} 01`;

  it("says on the week, the Course's row, the tab and the line which Pick has moved and which is gone", async () => {
    const mounted = await open(language);

    const marked = all(mounted, ".tile [data-pick-change]");
    expect(marked.map((mark) => mark.textContent)).toEqual([say("pickMovedShort"), say("pickGoneShort"), say("pickMovedShort")]);
    // the words are seen, and the name under them too
    for (const mark of marked) {
      expect(mark.scrollWidth).toBeLessThanOrEqual(mark.clientWidth);
      expect(mark.closest(".tile")!.querySelector(".tile-name")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(mark.getBoundingClientRect().bottom);
    }
    const struck = marked.map((mark) => getComputedStyle(mark.closest(".tile")!.querySelector(".tile-name")!).textDecorationLine);
    expect(struck).toEqual(["none", "line-through", "none"]);
    // neither is a Clash, nor time that is taken
    expect(all(mounted, ".tile.is-clashing, .tile.is-hatched")).toEqual([]);

    expect(all(mounted, '.tray-entry[data-course="89-110"] [data-pick-change]').map((said) => said.textContent)).toEqual([
      say("trayPickMoved", { group: lecture }),
      say("trayPickGone", { group: tirgul }),
    ]);

    const tabs = all(mounted, '[role="tab"]').map((tab) => [...tab.querySelectorAll("[data-variant-change]")].map((mark) => mark.textContent));
    expect(tabs).toEqual([[say("variantMoved"), say("variantGone")], [say("variantMoved")], []]);

    const line = one(mounted, ".week-line");
    const after = timesSaid(language, MOVED as Extract<PickChange, { kind: "moved" }>, "fall").after;
    const entries = [...line.querySelectorAll<HTMLElement>("[data-pick-change]")];
    expect(entries.map((entry) => entry.textContent)).toEqual([
      `${say("weekPickMoved", { group: `${course} ${lecture}`, after })} ${say("pickMovedClashes", { what: "Shift" })}`,
      say("weekPickGone", { group: `${course} ${tirgul}` }),
      expect.stringContaining(language === "he" ? "אלגברה מומצאת" : "Invented Algebra"),
    ]);
    // the Course needs that Lesson Type again
    expect(line.textContent).toContain(lessonTypeName(TIRGUL, language).toLowerCase());

    entries[1]!.click();
    await vi.waitFor(() => one(mounted, '[data-course-panel="89-110"]'));
  });

  it("shows the old times and the new ones in the Course's Groups, and takes the new ones of that one alone", async () => {
    const mounted = await open(language);
    await openProgramming(mounted);

    expect(all(mounted, ".group-row [data-pick-change]").map((said) => said.textContent)).toEqual([say("pickMoved"), say("pickGone")]);
    const [moved, gone] = all(mounted, "[data-change-note]");
    const text = moved!.textContent!.replace(/[\u2066-\u2069]/g, "");
    expect(text).toContain(`${say("sunday")} 10:00–12:00`);
    expect(text).toContain(`${say("monday")} 10:00–12:00`);
    expect(text).toContain(say("pickMovedClashes", { what: "Shift" }));
    expect(gone!.textContent).toBe(say("pickGoneWhatNow"));

    const use = moved!.querySelector("button")!;
    expect(use.textContent).toBe(say("pickUseNewTimes"));
    use.focus();
    use.click();
    await vi.waitFor(() => expect(all(mounted, ".tile [data-pick-change]")).toHaveLength(2));
    expect(posts().map(({ body }) => body)).toEqual([
      { slot: { courseNumber: "89-110", lessonType: LECTURE }, variant: "A", position: 0, basedOn: "v0" },
    ]);
    expect(fake.labels).toEqual(["use-new-times"]);
    expect(all(mounted, "[data-change-note]").map((note) => note.textContent)).toEqual([say("pickGoneWhatNow")]);
    // the button left with the mark, and the focus is on the Group it was of
    await vi.waitFor(() => expect(document.activeElement?.getAttribute("aria-pressed")).toBe("true"));
    expect(document.activeElement!.textContent).toContain("10:00–12:00");
  });

  it("takes the new times of every moved Pick of the Variant in one edit", async () => {
    const mounted = await open(language);
    const offer = one(mounted, "[data-moved-picks]");
    expect(offer.textContent).toBe(say("picksMovedCount", { count: 2 }) + say("picksUseNewTimes"));

    offer.querySelector("button")!.click();
    await vi.waitFor(() => expect(mounted.querySelector("[data-moved-picks]")).toBeNull());
    expect(posts().map(({ body }) => body)).toEqual([{ variant: "A", position: 0, basedOn: "v0" }]);
    expect(fake.labels).toEqual(["use-new-times"]);
    expect(all(mounted, ".tile [data-pick-change]").map((mark) => mark.dataset.pickChange)).toEqual(["gone"]);
    // B's own Pick is as it was
    expect(all(mounted, "[data-variant-change]").map((mark) => mark.dataset.variantChange)).toEqual(["gone", "moved"]);
    expect(document.activeElement?.tagName).toBe("H2");
  });

  it("fits a phone, where the band on a narrow block keeps its words for a screen reader", async () => {
    const mounted = await open(language, 390);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    await openProgramming(mounted);
    // hours are never broken at their dash
    const hours = all(mounted, "[data-change-note] span");
    expect(hours.map((range) => [range.textContent, range.getClientRects().length])).toEqual([["10:00–12:00", 1], ["10:00–12:00", 1]]);
    for (const mark of all(mounted, ".tile [data-pick-change]")) {
      expect(mark.textContent).not.toBe("");
      expect(mark.getBoundingClientRect().height).toBeGreaterThan(4);
      const tile = mark.closest(".tile")!.getBoundingClientRect();
      expect(mark.getBoundingClientRect().width).toBeGreaterThan(tile.width / 2);
    }
  });
});

it.each(["en", "he"] as const)("never cuts the word on a block, however wide the week is, in %s", async (language) => {
  const mounted = await open(language);
  for (let width = 320; width <= 1000; width += 20) {
    mounted.style.width = `${width}px`;
    for (const mark of all(mounted, ".tile [data-pick-change]")) {
      if (mark.getBoundingClientRect().height > 8) expect(mark.scrollWidth, `${width}`).toBeLessThanOrEqual(mark.clientWidth);
    }
  }
});

it("is rid of a Pick that is gone by choosing another Group, or by pressing it", async () => {
  const mounted = await open("en");
  await openProgramming(mounted);
  const rows = (): HTMLElement[] => all(mounted, ".group-row");
  rows().find((row) => row.textContent!.includes("group 02"))!.click();
  await vi.waitFor(() => expect(all(mounted, '[data-pick-change="gone"]')).toEqual([]));
  expect(fake.variants[0]!.picks.filter(({ lessonType }) => lessonType === TIRGUL).map(({ groupNumber }) => groupNumber)).toEqual(["02"]);

  root!.unmount();
  host!.remove();
  fake.restore();
  const again = await open("en");
  await openProgramming(again);
  all(again, ".group-row")
    .find((row) => row.querySelector('[data-pick-change="gone"]') !== null)!
    .click();
  await vi.waitFor(() => expect(all(again, '[data-pick-change="gone"]')).toEqual([]));
  expect(fake.labels).toEqual(["remove-pick"]);
});

describe("two Offerings of a Course that number a Group alike (#600)", () => {
  const YEAR: Offering["semesters"] = ["fall", "spring"];
  const YEAR_LONG: Offering = {
    ...offering("89-130", "Invented Seminar", "סמינר מומצא", [group(LECTURE, "01", at("tuesday", "12:00", "14:00"))]),
    semesters: YEAR,
  };
  const FALL = offering("89-130", "Invented Seminar", "סמינר מומצא", [group(LECTURE, "01", at("monday", "12:00", "14:00"))]);
  const PICKED: GroupPick = { ...pick("89-130", LECTURE, "01", at("monday", "12:00", "14:00")), semesters: ["fall"] };
  const IS_GONE: PickChange = { courseNumber: "89-130", lessonType: LECTURE, groupNumber: "01", kind: "gone" };

  /** The Course open, its Fall Group picked; `changes` is the fake's to read on every answer. */
  async function openSeminar(offerings: Offering[], changes: PickChange[] = [], blockedTimes: BlockedTime[] = [], picked = PICKED): Promise<HTMLElement> {
    await page.viewport(1440, 900);
    fake = installFakeApi({
      offerings,
      variants: [{ name: "A", primary: true, picks: [picked], tray: ["89-130"] }],
      pickChanges: { A: changes },
      blockedTimes,
    });
    const mounted = document.createElement("div");
    host = mounted;
    document.body.append(mounted);
    root = createRoot(mounted);
    root.render(<TimetableScreen language="en" onLanguage={() => {}} today={new Date(2026, 9, 15)} workspaceChanges={0} />);
    await vi.waitFor(() => one(mounted, ".tile.is-picked"));
    await vi.waitFor(() => expect(one(mounted, ".tray-entry").textContent).toContain("Invented Seminar"));
    one(mounted, ".tray-entry button").click();
    await vi.waitFor(() => one(mounted, '[data-course-panel="89-130"]'));
    return mounted;
  }

  /** Holds every read of the Timetable, answered as the file stands once released. */
  function holdTheReads(): () => void {
    const answer = globalThis.fetch;
    let release = (): void => {};
    const gate = new Promise<void>((open) => (release = open));
    globalThis.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (/\/api\/timetable\/2027\/fall(\?|$)/.test(url)) await gate;
      return answer(input, init);
    };
    return release;
  }

  const pressed = (mounted: HTMLElement, selector: string): (string | null)[] =>
    all(mounted, selector).map((each) => each.getAttribute("aria-pressed"));

  it("shows the other's Group on the week when the picked one is gone, and picks it", async () => {
    const changes = [IS_GONE];
    const mounted = await openSeminar([YEAR_LONG], changes);

    await vi.waitFor(() => expect(pressed(mounted, ".tile")).toEqual(["true", "false"]));
    expect(pressed(mounted, ".group-row")).toEqual(["true", "false"]);
    // there is another Group to choose, though it has the same number
    expect(one(mounted, "[data-change-note]").textContent).toBe(t("en", "pickGoneWhatNow"));

    changes.length = 0; // what the server would answer once the other is picked
    const option = one(mounted, '.tile[aria-pressed="false"]');
    option.focus();
    option.click();
    await vi.waitFor(() => expect(pressed(mounted, ".tile")).toEqual(["true"]));
    expect(fake.variants[0]!.picks).toEqual([{ ...PICKED, semesters: YEAR, meetings: at("tuesday", "12:00", "14:00") }]);
    expect(document.activeElement).toBe(one(mounted, ".tile"));
  });

  it("tells the two apart while both are offered, and keeps the focus on the one pressed", async () => {
    const mounted = await openSeminar([YEAR_LONG, FALL]);
    await vi.waitFor(() => expect(pressed(mounted, ".tile")).toEqual(["true", "false"]));
    const tagged = (): boolean[] => all(mounted, ".group-row").map((row) => row.querySelector("[data-year-long]") !== null);
    expect(pressed(mounted, ".group-row")).toEqual(["true", "false"]);
    expect(tagged()).toEqual([false, true]);

    // pointing at one marks that one alone, on the week and in the list
    const option = one(mounted, '.tile[aria-pressed="false"]');
    option.focus();
    await vi.waitFor(() => expect(all(mounted, ".is-highlighted").map((each) => each.getAttribute("aria-pressed"))).toEqual(["false", "false"]));

    option.click();
    await vi.waitFor(() => expect(fake.variants[0]!.picks[0]!.semesters).toEqual(YEAR));
    await vi.waitFor(() => expect(tagged()).toEqual([true, false]));
    expect(pressed(mounted, ".group-row")).toEqual(["true", "false"]);
    expect(document.activeElement).toBe(option);
    expect(option.getAttribute("aria-pressed")).toBe("true");
  });

  it.each([
    ["whose Offering moved to other Semesters", [{ ...FALL, semesters: YEAR }], PICKED],
    ["that does not say its Offering", [FALL, YEAR_LONG], pick("89-130", LECTURE, "01", PICKED.meetings)],
  ] as const)("keeps the focus on a Pick %s as it is taken back", async (_, offerings, picked) => {
    const mounted = await openSeminar([...offerings], [], [], picked);
    await vi.waitFor(() => expect(pressed(mounted, ".tile")).toEqual(["true"]));
    const tile = one(mounted, ".tile");
    tile.focus();
    tile.click();
    await vi.waitFor(() => expect(pressed(mounted, ".tile")).toEqual(offerings.map(() => "false")));
    expect(document.activeElement).toBe(tile);
  });

  it.each([
    ["saves nothing for the Group the Pick is read as", [YEAR_LONG], []],
    ["picks the other's Group", [FALL, YEAR_LONG], ["pick"]],
  ] as const)("with a click made before the Picks are read, %s", async (_, offerings, labels) => {
    fake = installFakeApi({ offerings: [...offerings], variants: [{ name: "A", primary: true, picks: [PICKED], tray: [] }] });
    const release = holdTheReads();
    const mounted = document.createElement("div");
    host = mounted;
    document.body.append(mounted);
    root = createRoot(mounted);
    root.render(<TimetableScreen language="en" onLanguage={() => {}} today={new Date(2026, 9, 15)} workspaceChanges={0} />);
    await openCourse(mounted, "89-130");
    await vi.waitFor(() => expect(pressed(mounted, ".tile")).toEqual(offerings.map(() => "mixed")));
    all(mounted, ".tile").at(-1)!.click(); // the Year-long one, on Tuesday

    release();
    await vi.waitFor(() => expect(pressed(mounted, ".tile")).not.toContain("mixed"));
    await vi.waitFor(() => expect(fake.labels).toHaveLength(labels.length));
    // a save the screen decides on is sent as the answer is drawn
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.labels).toHaveLength(labels.length);
    expect(fake.variants[0]!.picks[0]!.semesters).toEqual(labels.length === 0 ? ["fall"] : YEAR);
  });

  const TIRGUL_PICK: GroupPick = { ...pick("89-130", TIRGUL, "05", at("thursday", "16:00", "18:00")), semesters: ["fall"] };
  it.each([
    ["a click that picks the Fall Group of that number", TIRGUL_PICK, "05", "01"],
    ["a click that picks another over the Pick it saw", PICKED, "05", "02"],
    ["a click that picks another over the Pick just made", TIRGUL_PICK, "01", "02"],
    ["a click that removes the Pick it saw", PICKED, "05", "01"],
  ] as const)("drops %s once another writer has picked the other's Group", async (_, picked, first, held) => {
    const groups = [...FALL.groups, group(LECTURE, "02", at("wednesday", "12:00", "14:00")), group(TIRGUL, "05", TIRGUL_PICK.meetings)];
    const mounted = await openSeminar([{ ...FALL, groups }, YEAR_LONG], [], [], picked);
    // of the two numbered 01, the Fall one's row is the first
    const press = (number: string): void =>
      all(mounted, ".group-row").find((row) => row.textContent!.includes(t("en", "groupNumber", { number })))!.click();
    const release = holdTheReads();
    // the first click is saved and answered with no week, so the next one waits for the page to read it again
    fake.noViewNext = true;
    press(first);
    await vi.waitFor(() => expect(mounted.textContent).toContain(t("en", "editSavedRereading")));
    press(held);
    await vi.waitFor(() => expect(mounted.textContent).toContain(t("en", "picksHeldForReread")));

    const theirs: GroupPick = { ...PICKED, semesters: YEAR, meetings: YEAR_LONG.groups[0]!.meetings };
    fake.variants[0]!.picks = [theirs];
    fake.version += 1;
    release();
    await vi.waitFor(() => expect(mounted.textContent).toContain(t("en", "picksHeldLost")));
    expect(fake.labels).toHaveLength(1);
    expect(fake.variants[0]!.picks).toEqual([theirs]);
    expect(one(mounted, '.group-row[aria-pressed="true"]').querySelector("[data-year-long]")).not.toBeNull();
  });

  it("draws no red on the other's Group when the picked one is in a Clash", async () => {
    const mounted = await openSeminar([YEAR_LONG, FALL], [], [{ semester: "fall", day: "monday", start: "13:00", end: "15:00", label: "Shift" }]);
    await vi.waitFor(() => expect(pressed(mounted, ".tile")).toEqual(["true", "false"]));
    expect(pressed(mounted, ".tile.is-clashing")).toEqual(["true"]);
  });
});
