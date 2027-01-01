/// <reference types="@vitest/browser-playwright" />
/**
 * The Generator pane on the Timetable (#445): the candidates listed best first with why, a Variant
 * made of one and its tab shown, and a sentence for every answer that has no candidate to list.
 *
 * A browser, because what is under test is a press, a request and a re-render. The API is the fake in
 * `./fakeTimetableApi.ts`, with the Generator's two routes answered here: the ranking is `core`'s.
 * Every wait is on something the screen shows, never on time. Fixture data is invented (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../index.css";
import { t, type Language } from "../i18n/strings.ts";
import type { Offering } from "./catalog.ts";
import { chooseSemester } from "./driving.ts";
import { installFakeApi, type FakeApi } from "./fakeTimetableApi.ts";
import type { Candidates, OrderKey } from "./generator.ts";
import type { GroupPick, PickChange } from "./picks.ts";
import { TimetableScreen } from "./TimetableScreen.tsx";

const LECTURE = "הרצאה";
const OFFERING: Offering = {
  courseNumber: "89-110",
  nameHebrew: "מבוא",
  nameEnglish: "Intro",
  credits: { known: true, total: 5 },
  semesters: ["fall"],
  groups: ["01", "02"].map((number) => ({ number, lessonType: LECTURE, lecturers: [], meetings: [] })),
  exams: { known: false, sittings: [] },
};
const choices = (groupNumber: string) => [{ courseNumber: "89-110", lessonType: LECTURE, groupNumber }];

const FOUND: Candidates = {
  variantName: "A",
  variantPosition: 0,
  trayCourses: 1,
  canFill: false,
  filling: false,
  candidates: [
    { choices: choices("02"), blockedMinutes: 0, freeDays: 4, gapMinutes: 30, earliestStart: "10:00" },
    { choices: choices("01"), blockedMinutes: 60, freeDays: 1, gapMinutes: 0, earliestStart: null },
  ],
  leftOut: [],
  passedOver: false,
  stopped: null,
  version: "v0",
  warnings: [],
  catalogWarnings: [],
  catalogRefused: null,
};

const SPRING_OFFERING: Offering = {
  ...OFFERING,
  courseNumber: "89-220",
  nameHebrew: "המשך",
  nameEnglish: "Sequel",
  semesters: ["spring"],
  groups: [
    {
      number: "05",
      lessonType: LECTURE,
      lecturers: [],
      meetings: [{ semester: "spring", day: "monday", start: "10:00", end: "12:00" }],
    },
  ],
};
const inSpring = [{ courseNumber: "89-220", lessonType: LECTURE, groupNumber: "05" }];
/** A year of one Course in each Semester. */
const YEAR: Candidates = {
  ...FOUND,
  candidates: [
    { choices: choices("02"), other: inSpring, blockedMinutes: 0, freeDays: 9, gapMinutes: 30, earliestStart: "10:00" },
  ],
  other: { semester: "spring", variantName: "Plan B", trayCourses: 1, leftOut: [], offerings: [SPRING_OFFERING] },
};

let fake: FakeApi;
let host: HTMLElement;
let root: Root;
let startedAt = "";
/** What the candidates route answers: a body, or `undefined` for one that cannot be read. */
let found: Candidates | undefined;
/** While set, the edit answers this refusal instead of making a Variant. */
let refuse: string | undefined;
/** While set, the candidates route waits for it before it answers. */
let gate: Promise<void> | undefined;
/** While set, the edit waits for it before it answers. */
let editGate: Promise<void> | undefined;
/** How many times the candidates route has answered. */
let answered = 0;
/** How many times it was asked. */
let asked = 0;
/** The order each of those asked with. */
let orders: string[];
/** What the candidates route answers for one first key, held back until its `gate`, over `found`. */
let foundBy: Partial<Record<OrderKey, { found: Candidates | undefined; gate?: Promise<void> }>>;
/** The Variant the candidates route says its answer is about; the one asked for unless set. */
let answersAbout: string | undefined;
/** Set to answer a candidate made with no view (#451). */
let noView: boolean;
/** What each of those asked to have suggested. */
let suggests: Array<string | null>;
/** What is answered for Fall and Spring together (#584). */
let year: Candidates;
/** Variant A's Picks, and those of them the Catalog no longer agrees with. */
let picksOfA: GroupPick[];
let changesOfA: PickChange[];

beforeEach(async () => {
  await page.viewport(1440, 900);
  startedAt = `${location.pathname}${location.search}${location.hash}`;
  found = FOUND;
  refuse = undefined;
  gate = undefined;
  editGate = undefined;
  answered = 0;
  asked = 0;
  orders = [];
  foundBy = {};
  answersAbout = undefined;
  noView = false;
  suggests = [];
  picksOfA = [];
  changesOfA = [];
  year = YEAR;
});
afterEach(() => {
  history.replaceState(null, "", startedAt);
  root.unmount();
  host.remove();
  fake.restore();
});

async function openPane(language: Language = "en"): Promise<HTMLElement> {
  fake = installFakeApi({
    offerings: [OFFERING],
    variants: [
      { name: "A", primary: true, picks: picksOfA, tray: ["89-110"] },
      { name: "B", primary: false, picks: [], tray: ["89-110"] },
    ],
    pickChanges: { A: changesOfA },
  });
  const rest = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(String(input), location.href);
    if (pathname.endsWith("/candidates")) {
      const variantName = answersAbout ?? searchParams.get("variant") ?? "A";
      const about = { variantName, variantPosition: variantName === "A" ? 0 : 1, version: `v${fake.version}` };
      const by = foundBy[searchParams.get("order") as OrderKey];
      let body = by === undefined ? found : by.found;
      suggests.push(searchParams.get("suggest"));
      // a whole new week, where there was a choice and that is what was asked for
      if (searchParams.get("suggest") === "year") body = year;
      else if (body?.canFill && searchParams.get("suggest") === "new") body = { ...FOUND, canFill: true };
      asked += 1;
      orders.push(searchParams.getAll("order").join());
      await gate;
      await by?.gate;
      answered += 1;
      return body === undefined ? new Response("<html>500</html>", { status: 500 }) : Response.json({ ...body, ...about });
    }
    const fills = pathname.endsWith("/variants/filled");
    if (!fills && !pathname.endsWith("/variants/generated")) return rest(input, init);
    const body = JSON.parse(String(init?.body)) as { basedOn: string; choices: ReturnType<typeof choices> };
    fake.sent.push({ method: "POST", pathname, search: "", body });
    await editGate;
    if (refuse !== undefined || body.basedOn !== `v${fake.version}`) {
      return Response.json({ reason: refuse ?? "state-file-changed", warnings: [] }, { status: 409 });
    }
    fake.version += 1;
    if (fills) {
      fake.variants[0]!.picks.push(...body.choices.map((choice) => ({ ...choice, meetings: [] })));
      return rest(pathname.replace("/variants/filled", "?variant=A&position=0"));
    }
    fake.variants.push({
      name: "A (generated 1)",
      primary: false,
      picks: body.choices.map((choice) => ({ ...choice, meetings: [] })),
      tray: ["89-110"],
    });
    if (noView) {
      return Response.json({ noView: true, variantName: "A (generated 1)", variantPosition: 2, version: `v${fake.version}`, warnings: [] });
    }
    return rest(pathname.replace("/variants/generated", "?variant=A%20(generated%201)&position=2"));
  }) as typeof fetch;

  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  render(language, 0);
  await vi.waitFor(() => expect(toggle().disabled).toBe(false));
  // as a press does: a scripted click alone moves no focus, and the focus is what the dialog gives back
  toggle().focus();
  toggle().click();
  await vi.waitFor(() => {
    expect(pane()).not.toBeNull();
    expect(pane()!.textContent).not.toContain(t(language, "generatorLoading"));
  });
  return pane()!;
}

const render = (language: Language, workspaceChanges: number) =>
  root.render(
    <TimetableScreen
      language={language}
      onLanguage={() => {}}
      today={new Date(2026, 9, 15)}
      workspaceChanges={workspaceChanges}
    />,
  );

const toggle = () => host.querySelector<HTMLButtonElement>('[data-generator="toggle"]')!;
const pane = () => host.querySelector<HTMLElement>('[data-generator="pane"]');
const listed = () => [...host.querySelectorAll<HTMLElement>('[data-generator="candidate"]')];
const why = (candidate: HTMLElement) =>
  [...candidate.querySelectorAll('[data-generator="why"] li')].map((line) => line.textContent);
const make = (index: number) => listed()[index]!.querySelector<HTMLButtonElement>('[data-generator="make"]')!;
/** The dialog is modal, so a student leaves it before anything else on the screen can be pressed. */
const close = () => pane()!.querySelector<HTMLElement>("[data-dialog-close]")!.click();
const tab = (name: string) => host.querySelector<HTMLElement>(`[role="tab"][data-variant="${name}"]`)!;
const generated = () => fake.sent.filter(({ pathname }) => pathname.endsWith("/generated")).map(({ body }) => body);
/** The Timetable reads sent. */
const weeks = () => fake.sent.filter(({ method, pathname }) => method === "GET" && pathname === "/api/timetable/2027/fall");
const said = () => host.querySelector('[data-generator="said"]')?.textContent;

it("lists the candidates best first, each with its four numbers in words", async () => {
  await openPane();

  expect(pane()!.matches("dialog:modal")).toBe(true);
  expect(listed().map(why)).toEqual([
    [
      "0 minutes inside time to keep free",
      "4 free days, Sunday to Friday",
      "30 minutes of gaps between meetings",
      "Earliest start 10:00",
    ],
    [
      "60 minutes inside time to keep free",
      "1 free day, Sunday to Friday",
      "0 minutes of gaps between meetings",
      "No meetings at a fixed time",
    ],
  ]);
  expect(listed()[0]!.textContent).toContain("Intro: Lecture 02");
  expect(said()).toBeUndefined();
});

it.each([
  ["a week", false],
  ["no view", true],
] as const)("makes a Variant of the candidate pressed, and shows its tab when answered with %s", async (_what, without) => {
  await openPane();
  noView = without;

  make(1).click();

  await vi.waitFor(() =>
    expect(host.querySelector<HTMLElement>('[role="tab"][data-variant][aria-selected="true"]')?.dataset.variant).toBe(
      "A (generated 1)",
    ),
  );
  expect(generated()).toEqual([
    { variant: "A", position: 0, choices: choices("01"), word: "generated", basedOn: "v0" },
  ]);
  // the pane gives way to the week it made, and the focus goes back to what opened it
  await vi.waitFor(() => expect(pane()).toBeNull());
  expect(document.activeElement).toBe(toggle());

  // and it is the Variant asked for from now on, so the next re-read does not go back to the primary
  const before = weeks().length;
  render("en", 1);
  await vi.waitFor(() => expect(weeks().length).toBeGreaterThan(before));
  expect(new URLSearchParams(weeks().at(-1)!.search).get("variant")).toBe("A (generated 1)");
});

it("says a candidate is gone, and stays open over the list worked out again", async () => {
  await openPane();
  refuse = "group-not-in-catalog";
  found = { ...FOUND, candidates: FOUND.candidates.slice(0, 1) };

  make(1).click();

  await vi.waitFor(() => {
    expect(pane()!.textContent).toContain(t("en", "generatorGone"));
    expect(listed()).toHaveLength(1);
  });
  await vi.waitFor(() => expect(make(0).disabled).toBe(false));
  // the button pressed went with its candidate, and the focus is on what says so
  expect(document.activeElement).toBe(pane()!.querySelector('[role="status"]'));

  // and it is said of that Variant's candidate only
  close();
  tab("B").click();
  await vi.waitFor(() => expect(tab("B").getAttribute("aria-selected")).toBe("true"));
  toggle().click();
  await vi.waitFor(() => {
    expect(pane()!.textContent).toContain(t("en", "generatorHeading", { name: "B" }));
    expect(listed()).toHaveLength(1);
  });
  expect(pane()!.textContent).not.toContain(t("en", "generatorGone"));
});

it("leaves the student on the tab they moved to while a candidate was being refused", async () => {
  await openPane();
  refuse = "group-not-in-catalog";
  let answer = () => {};
  editGate = new Promise((resolve) => (answer = resolve));
  make(0).click();
  await vi.waitFor(() => expect(generated()).toHaveLength(1));

  close();
  tab("B").click();
  await vi.waitFor(() => expect(tab("B").getAttribute("aria-selected")).toBe("true"));
  const reads = fake.sent.length;
  answer();

  // the re-read the refusal asks for is about B
  await vi.waitFor(() => expect(fake.sent.length).toBeGreaterThan(reads));
  await vi.waitFor(() => expect(new URLSearchParams(weeks().at(-1)!.search).get("variant")).toBe("B"));
  await vi.waitFor(() => expect(toggle().disabled).toBe(false));
  expect(tab("B").getAttribute("aria-selected")).toBe("true");
});

/** Re-reads the week, and waits until it is on screen and its candidates, held at `gate`, are asked for. */
async function rereadWeek(): Promise<() => void> {
  let answer = () => {};
  gate = new Promise((resolve) => (answer = resolve));
  const before = asked;
  render("en", 1);
  await vi.waitFor(() => expect(asked).toBe(before + 1));
  return answer;
}

/** A save tells every page to read again, its own too, so a re-read lands around most presses. */
it("makes the Variant of a press that a re-read of the same week landed before (#495)", async () => {
  await openPane();
  await rereadWeek();

  make(0).click();

  await vi.waitFor(() => expect(pane()).toBeNull());
  expect(fake.variants.map(({ name }) => name)).toEqual(["A", "B", "A (generated 1)"]);
});

it("makes nothing of a list the Tray has moved on from, and says so, until it is worked out again (#495)", async () => {
  await openPane();
  fake.version += 1;
  const answer = await rereadWeek();

  expect(pane()!.textContent).toContain(t("en", "generatorLoading"));
  const before = asked;
  make(0).click();
  await vi.waitFor(() => expect(pane()!.textContent).toContain(t("en", "picksStale")));
  expect(generated()).toMatchObject([{ basedOn: "v0" }]);
  expect(fake.variants).toHaveLength(2);

  await vi.waitFor(() => expect(asked).toBeGreaterThan(before));
  answer();
  await vi.waitFor(() => expect(pane()!.textContent).not.toContain(t("en", "generatorLoading")));
  make(0).click();
  await vi.waitFor(() => expect(pane()).toBeNull());
  expect(fake.variants.map(({ name }) => name)).toEqual(["A", "B", "A (generated 1)"]);
});

it("sends the revision a candidate was worked out from, not the one on screen", async () => {
  await openPane();
  // the list is read again, and the file moves on without this page hearing of it
  fake.version += 1;
  close();
  await vi.waitFor(() => expect(pane()).toBeNull());
  toggle().click();
  await vi.waitFor(() => expect(listed()).toHaveLength(2));

  make(0).click();

  await vi.waitFor(() => expect(generated()).toHaveLength(1));
  expect(generated()[0]).toMatchObject({ basedOn: "v1" });
});

it("does not show another Variant's candidates under the name of the one shown", async () => {
  await openPane();
  answersAbout = "A";
  close();
  tab("B").click();
  await vi.waitFor(() => expect(tab("B").getAttribute("aria-selected")).toBe("true"));
  toggle().click();

  await vi.waitFor(() => expect(pane()!.textContent).toContain(t("en", "generatorHeading", { name: "B" })));
  // the answer about A has arrived, and been drawn if it was going to be
  await vi.waitFor(() => expect(answered).toBe(2));
  for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  expect(pane()!.textContent).toContain(t("en", "generatorLoading"));
  expect(listed()).toEqual([]);
});

it("is refused as stale like any other edit, and can be pressed again on the week read since", async () => {
  await openPane();
  fake.version += 1; // another tab saved
  const before = asked;

  make(0).click();
  // in the dialog, which covers the strip of notices, and with the focus on it
  await vi.waitFor(() => expect(pane()!.textContent).toContain(t("en", "picksStale")));
  expect(document.activeElement).toBe(pane()!.querySelector(".notice-strip"));
  // the list is said to be worked out again until it has been, and one press on it is enough
  await vi.waitFor(() => expect(asked).toBeGreaterThan(before));
  await vi.waitFor(() => expect(pane()!.textContent).not.toContain(t("en", "generatorLoading")));
  make(0).click();
  await vi.waitFor(() => expect(pane()).toBeNull());
  expect(fake.variants.map(({ name }) => name)).toEqual(["A", "B", "A (generated 1)"]);
});

/** #440 holds a press made before a re-read lands; it still goes out on the revision its list was worked out from. */
it.each([
  ["lands when the file had not moved", false],
  ["is refused as stale when it had", true],
] as const)("holds a press made while the week is read again, which then %s", async (_what, moved) => {
  await openPane();
  let release = (): void => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const served = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "GET" && new URL(String(input), location.href).pathname === "/api/timetable/2027/fall") {
      await held;
    }
    return served(input, init);
  }) as typeof fetch;
  refuse = "save-revision-unreadable";
  make(0).click();
  await vi.waitFor(() => expect(pane()!.textContent).toContain(t("en", "saveUnconfirmed")));
  await vi.waitFor(() => expect(make(0).disabled).toBe(false));

  refuse = undefined;
  make(0).click();
  await vi.waitFor(() => expect(pane()!.textContent).toContain(t("en", "picksHeldForReread")));
  expect(generated()).toHaveLength(1);
  if (moved) fake.version += 1;
  release();

  if (moved) await vi.waitFor(() => expect(pane()!.textContent).toContain(t("en", "picksStale")));
  else await vi.waitFor(() => expect(pane()).toBeNull());
  expect(generated().map((body) => (body as { basedOn: string }).basedOn)).toEqual(["v0", "v0"]);
  expect(fake.variants).toHaveLength(moved ? 2 : 3);
});

it.each([
  ["en", "Intro (Semester A, Semester B): Lecture 01", "Intro (Semester A): Lecture 01"],
  ["he", "מבוא (סמסטר א, סמסטר ב): הרצאה 01", "מבוא (סמסטר א): הרצאה 01"],
] as const)("tells two candidates apart that differ only in their Offering, in %s", async (language, first, second) => {
  const of = (semesters: Offering["semesters"]) => ({
    ...FOUND.candidates[0]!,
    choices: choices("01").map((choice) => ({ ...choice, semesters })),
  });
  found = { ...FOUND, candidates: [of(["fall", "spring"]), of(["fall"])] };
  await openPane(language);

  expect(listed().map((candidate) => candidate.querySelector('[data-generator="groups"]')!.textContent)).toEqual([first, second]);
});

const DEFAULT = "blocked-time,free-days,gaps,start";
const order = () => pane()!.querySelector<HTMLDetailsElement>('[data-generator="order"]')!;
/** The keys as the list has them, top first. */
const keys = () => [...order().querySelectorAll<HTMLElement>("[data-generator-key]")].map((row) => row.dataset.generatorKey);
const mover = (key: OrderKey, by: 1 | -1) => order().querySelector<HTMLButtonElement>(`[data-move="${key} ${by}"]`)!;
const backToDefault = () => order().querySelector<HTMLButtonElement>('[data-generator="order-default"]');
/** Moves a key to the top, one place at a press. */
const prefer = async (key: OrderKey): Promise<void> => {
  order().open = true;
  while (keys()[0] !== key) {
    const at = keys().indexOf(key);
    mover(key, -1).click();
    await vi.waitFor(() => expect(keys().indexOf(key)).toBe(at - 1));
  }
};
/** What the dialog's live region says (#562). */
const announced = () => pane()!.querySelector('[role="status"]')!.textContent;
const only = (index: number): Candidates => ({ ...FOUND, candidates: [FOUND.candidates[index]!] });
const groupsListed = () => listed().map((candidate) => /\d\d$/.exec(candidate.querySelector('[data-generator="groups"]')!.textContent!)![0]);
/** Long enough for an answer that has arrived to have been drawn, if it was going to be. */
const frames = async (): Promise<void> => {
  for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
};

/** #582: the order is one of the read's own parameters, so another order is another answer. */
it.each([
  ["en", ["Time to keep free", "Free days", "Fewer gaps", "A later start"], "Move up: Fewer gaps", "Fewer gaps: now 2 of 4", "2 suggestions", "1 suggestion"],
  ["he", ["זמן להשאיר פנוי", "ימים פנויים", "פחות חלונות", "התחלה מאוחרת יותר"], "העברה למעלה: פחות חלונות", "פחות חלונות: עכשיו במקום 2 מתוך 4", "2 הצעות", "הצעה אחת"],
] as const)("moves a key by keyboard, asks again with the new order, and goes back to the default, in %s", async (language, names, up, moved, two, one) => {
  await openPane(language);
  expect(announced()).toBe(two);
  expect(orders).toEqual([DEFAULT]);
  // closed, it says the order and takes one line or two
  expect(order().open).toBe(false);
  const saidOrder = () => order().querySelector('[data-generator="order-said"]')!.textContent;
  expect(saidOrder()).toBe(names.join(", "));

  order().querySelector("summary")!.focus();
  await userEvent.keyboard("{Enter}");
  expect(order().open).toBe(true);
  expect(backToDefault()).toBeNull();
  let answer = () => {};
  foundBy = { gaps: { found: only(1), gate: new Promise((resolve) => (answer = resolve)) } };
  const button = () => mover("gaps", -1);
  expect(button().getAttribute("aria-label")).toBe(up);
  button().focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(keys()).toEqual(["blocked-time", "gaps", "free-days", "start"]));
  expect(document.activeElement).toBe(button());
  expect(order().querySelector("[aria-live]")!.textContent).toBe(moved);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(keys()).toEqual(["gaps", "blocked-time", "free-days", "start"]));
  // at the top it has nowhere to go, and keeps the focus
  expect(document.activeElement).toBe(button());
  expect(button().getAttribute("aria-disabled")).toBe("true");
  await userEvent.keyboard("{Enter}");

  // the list there is stays until the next one, and is said to be on its way; two presses are one question
  await vi.waitFor(() => expect(announced()).toBe(t(language, "generatorLoading")));
  await vi.waitFor(() => expect(orders).toEqual([DEFAULT, "gaps,blocked-time,free-days,start"]));
  expect(groupsListed()).toEqual(["02", "01"]);
  answer();
  await vi.waitFor(() => expect(groupsListed()).toEqual(["01"]));
  expect(announced()).toBe(one);

  backToDefault()!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(saidOrder()).toBe(names.join(", ")));
  expect(backToDefault()).toBeNull();
  expect(document.activeElement).toBe(order().querySelector("summary"));
  await vi.waitFor(() => expect(orders.at(-1)).toBe(DEFAULT));
  await vi.waitFor(() => expect(groupsListed()).toEqual(["02", "01"]));
});

it("never shows an answer that comes late for an earlier order", async () => {
  await openPane();
  let late = () => {};
  foundBy = {
    gaps: { found: only(1), gate: new Promise((resolve) => (late = resolve)) },
    start: { found: only(0) },
  };
  await prefer("gaps");
  await vi.waitFor(() => expect(orders).toHaveLength(2));
  await prefer("start");
  await vi.waitFor(() => expect(groupsListed()).toEqual(["02"]));
  expect(orders).toEqual([DEFAULT, "gaps,blocked-time,free-days,start", "start,gaps,blocked-time,free-days"]);

  late();
  await vi.waitFor(() => expect(answered).toBe(3));
  await frames();

  expect(groupsListed()).toEqual(["02"]);
  expect(pane()!.textContent).not.toContain(t("en", "generatorLoading"));
});

it("says the next answer is on its way after one that could not be read", async () => {
  found = undefined;
  await openPane();
  let answer = () => {};
  foundBy = { gaps: { found: only(1), gate: new Promise((resolve) => (answer = resolve)) } };

  await prefer("gaps");

  await vi.waitFor(() => expect(pane()!.textContent).toContain(t("en", "generatorLoading")));
  expect(pane()!.textContent).not.toContain(t("en", "generatorUnread"));
  answer();
  await vi.waitFor(() => expect(groupsListed()).toEqual(["01"]));
});

it("keeps the order over closing the dialog, another Variant and another Semester", async () => {
  await openPane();
  await prefer("start");
  const chosen = "start,blocked-time,free-days,gaps";
  await vi.waitFor(() => expect(orders).toEqual([DEFAULT, chosen]));
  const reopened = async (times: number): Promise<void> => {
    toggle().click();
    await vi.waitFor(() => expect(orders).toHaveLength(times));
    expect(orders.at(-1)).toBe(chosen);
    expect(keys().join()).toBe(chosen);
  };

  close();
  await vi.waitFor(() => expect(pane()).toBeNull());
  await reopened(3);

  close();
  tab("B").click();
  await vi.waitFor(() => expect(tab("B").getAttribute("aria-selected")).toBe("true"));
  await reopened(4);

  close();
  await chooseSemester(host, "spring");
  await vi.waitFor(() => expect(toggle().disabled).toBe(false));
  await reopened(5);
});

it.each(["en", "he"] as const)("fits the order open at 390 px wide, in %s", async (language) => {
  await page.viewport(390, 800);
  const opened = await openPane(language);
  order().open = true;
  const inside = opened.getBoundingClientRect();
  for (const element of order().querySelectorAll("*:not(.sr-only)")) {
    const box = element.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(inside.left);
    expect(box.right).toBeLessThanOrEqual(inside.right);
  }
  expect(opened.scrollWidth).toBeLessThanOrEqual(opened.clientWidth);
});

/** Variant A with a Pick of another Course, on Sunday, and a suggestion for what it still misses. */
function halfMade(): void {
  picksOfA = [
    {
      courseNumber: "89-120",
      lessonType: LECTURE,
      groupNumber: "01",
      meetings: [{ semester: "fall", day: "sunday", start: "10:00", end: "12:00" }],
    },
  ];
  found = { ...FOUND, trayCourses: 2, canFill: true, filling: true, candidates: [FOUND.candidates[0]!] };
}
const suggesting = () => pane()!.querySelector<HTMLSelectElement>('select[data-generator="suggest"]');
const choose = (value: string): void => {
  suggesting()!.focus();
  suggesting()!.value = value;
  suggesting()!.dispatchEvent(new Event("change", { bubbles: true }));
};
const blocks = (candidate: HTMLElement) =>
  [...candidate.querySelectorAll<HTMLElement>(".small-week i")].map((block) => block.dataset.kept !== undefined);

/** #583: the two ways, when a Variant has a Pick and still misses one. */
describe.each([
  ["en", "Suggest", ["Keep what I picked and fill in the rest", "A whole new week"]],
  ["he", "מה להציע", ["להשאיר את מה שבחרתי ולהשלים", "שבוע חדש לגמרי"]],
] as const)("with a half-made Variant, in %s", (language, label, ways) => {
  it("opens on filling it in, marks what is new, and adds it to the Variant shown", async () => {
    halfMade();
    OFFERING.groups[1]!.meetings = [{ semester: "fall", day: "monday", start: "10:00", end: "12:00" }];
    await openPane(language);
    OFFERING.groups[1]!.meetings = [];

    expect(suggesting()!.labels![0]!.textContent).toContain(label);
    expect([...suggesting()!.options].map((option) => option.textContent).slice(0, 2)).toEqual(ways);
    expect(suggesting()!.value).toBe("fill");
    // the Pick's block pale, and the new one not
    expect(blocks(listed()[0]!)).toEqual([true, false]);
    expect(pane()!.textContent).toContain(t(language, "generatorFillLegend"));
    expect(pane()!.textContent).toContain(t(language, "generatorFills"));

    make(0).click();
    await vi.waitFor(() => expect(pane()).toBeNull());
    expect(fake.sent.filter(({ pathname }) => pathname.endsWith("/filled")).map(({ body }) => body)).toEqual([
      { variant: "A", position: 0, choices: choices("02"), basedOn: "v0" },
    ]);
    expect(generated()).toEqual([]);
    expect(fake.variants.map(({ name }) => name)).toEqual(["A", "B"]);
    await vi.waitFor(() => expect(weeks().length).toBeGreaterThan(0));
    expect(tab("A").getAttribute("aria-selected")).toBe("true");
  });

  it("suggests a whole new week when that is chosen, and opens on filling in the next time", async () => {
    halfMade();
    await openPane(language);

    choose("new");
    await vi.waitFor(() => expect(listed()).toHaveLength(2));
    expect(suggests).toEqual([null, "new"]);
    expect(suggesting()!.value).toBe("new");
    expect(blocks(listed()[0]!)).toEqual([]);
    expect(pane()!.textContent).toContain(t(language, "generatorKeeps"));

    close();
    toggle().click();
    await vi.waitFor(() => expect(suggesting()?.value).toBe("fill"));
    choose("new");
    await vi.waitFor(() => expect(listed()).toHaveLength(2));
    make(1).click();
    await vi.waitFor(() => expect(fake.variants.map(({ name }) => name)).toEqual(["A", "B", "A (generated 1)"]));
  });

  it("does not use a week of the way that is no longer chosen", async () => {
    halfMade();
    await openPane(language);

    choose("new");
    await vi.waitFor(() => expect(make(0).disabled).toBe(true));
    await vi.waitFor(() => expect(listed()).toHaveLength(2));
    expect(make(0).disabled).toBe(false);
  });

  it("says a whole new week once there is nothing left to fill in", async () => {
    halfMade();
    await openPane(language);
    choose("new");
    await vi.waitFor(() => expect(listed()).toHaveLength(2));
    // completed meanwhile
    found = FOUND;
    choose("fill");

    await vi.waitFor(() => expect(suggests).toEqual([null, "new", "fill"]));
    await vi.waitFor(() => expect([...suggesting()!.options].map(({ value }) => value)).toEqual(["new", "year"]));
    expect(suggesting()!.value).toBe("new");
    expect(pane()!.textContent).toContain(t(language, "generatorKeeps"));
  });

  it("does not offer to fill in where there is nothing to fill or to keep", async () => {
    await openPane(language);

    expect(listed()).toHaveLength(2);
    expect(suggesting()!.value).toBe("new");
    expect([...suggesting()!.options].map(({ value }) => value)).toEqual(["new", "year"]);
  });

  it.each([
    [{}, "generatorNoneBeside"],
    [{ passedOver: true }, "generatorNonePassedOverBeside"],
    [{ stopped: "time" }, "generatorStoppedNoneBeside"],
  ] as const)("says that nothing fits beside the Picks, and offers a whole new week (%o)", async (over, said) => {
    halfMade();
    found = { ...found!, candidates: [], ...over };
    await openPane(language);

    expect(announced()).toBe(t(language, said));
    pane()!.querySelector<HTMLElement>('[data-generator="try-new"]')!.click();

    await vi.waitFor(() => expect(listed()).toHaveLength(2));
    expect(suggesting()!.value).toBe("new");
    expect(document.activeElement).toBe(suggesting());
    expect(pane()!.querySelector('[data-generator="try-new"]')).toBeNull();
  });
});

it("says which Pick no longer offered is replaced, and does not draw it", async () => {
  halfMade();
  const gone = { courseNumber: "89-110", lessonType: LECTURE, groupNumber: "09" };
  picksOfA.push({ ...gone, meetings: [{ semester: "fall", day: "monday", start: "10:00", end: "12:00" }] });
  changesOfA = [{ ...gone, kind: "gone" }, { courseNumber: "89-120", lessonType: LECTURE, groupNumber: "01", kind: "gone" }];
  await openPane();

  // the other one nothing takes the place of, so it stays
  expect([...pane()!.querySelectorAll('[data-generator="replaces"]')].map((line) => line.textContent)).toEqual([
    "Intro: Lecture 09 is no longer offered, so it is replaced.",
  ]);
  expect(blocks(listed()[0]!)).toEqual([true]);
});

it("says the Groups were not added when one of them is gone", async () => {
  halfMade();
  await openPane();
  refuse = "group-not-in-catalog";

  make(0).click();

  await vi.waitFor(() => expect(pane()!.textContent).toContain(t("en", "generatorNotFilled")));
});

const otherNote = () => pane()!.querySelector('[data-generator="other"]')?.textContent;
const smallWeeks = () =>
  [...listed()[0]!.querySelectorAll<HTMLElement>("[data-small-week]")].map((week) => [
    week.dataset.smallWeek,
    week.querySelectorAll(".small-week i").length,
  ]);

/** #584: one week for each Semester of the year. */
describe.each([
  ["en", "Semester A and Semester B together", "For Semester B, these are about the courses of its primary variant, Plan B.", "Sequel: Lecture 05"],
  ["he", "סמסטר א וסמסטר ב יחד", "עבור סמסטר ב, ההצעות הן לפי הקורסים של החלופה הראשית שלו, Plan B.", "המשך: הרצאה 05"],
] as const)("for Fall and Spring together, in %s", (language, label, about, inOther) => {
  const text = (key: Parameters<typeof t>[1], params?: Parameters<typeof t>[2]) => t(language, key, params);
  const [fall, spring] = [text("semesterFall"), text("semesterSpring")];

  it("asks for both, draws both weeks, and makes a Variant in each", async () => {
    await openPane(language);
    expect(suggesting()!.options[1]!.textContent).toBe(label);
    choose("year");

    await vi.waitFor(() => expect(smallWeeks()).toEqual([["fall", 0], ["spring", 1]]));
    expect(suggests).toEqual([null, "year"]);
    expect(otherNote()).toBe(about);
    expect(listed()[0]!.textContent).toContain(inOther);
    expect(listed()[0]!.textContent).toContain(text("generatorYearTotals"));
    expect(pane()!.textContent).toContain(text("generatorKeepsYear"));
    expect(make(0).textContent).toBe(text("generatorMakeYear"));

    make(0).click();
    await vi.waitFor(() => expect(pane()).toBeNull());
    expect(generated()).toMatchObject([{ variant: "A", choices: choices("02"), other: inSpring }]);
    // the one of the other Semester is not on screen
    await vi.waitFor(() => expect(host.textContent).toContain(text("generatorMadeToo", { semester: spring })));
  });

  it.each([
    [0, [], "generatorYearTrayEmpty"],
    [1, [{ courseNumber: "89-999", why: "no-offering" }], "generatorYearNothingToCombine"],
  ] as const)("says that the other Semester has nothing to choose, and suggests for this one alone (%i)", async (trayCourses, leftOut, key) => {
    year = { ...FOUND, other: { ...YEAR.other!, trayCourses, leftOut: [...leftOut] } };
    await openPane(language);
    choose("year");

    await vi.waitFor(() => expect(otherNote()).toBe(text(key, { semester: spring, other: fall })));
    expect(listed()).toHaveLength(2);
    expect(smallWeeks()).toEqual([["fall", 0]]);
    expect(make(0).textContent).toBe(text("generatorMake"));
    expect(pane()!.textContent).toContain(text("generatorKeepsIn", { semester: fall }));
    expect(pane()!.querySelectorAll("[data-generator-left-out]")).toHaveLength(trayCourses);
  });

  it("suggests for the other Semester alone, and says where the Variant was made", async () => {
    year = { ...YEAR, trayCourses: 0, candidates: [{ ...YEAR.candidates[0]!, choices: [] }] };
    await openPane(language);
    choose("year");

    await vi.waitFor(() => expect(otherNote()).toBe(text("generatorYearTrayEmpty", { semester: fall, other: spring })));
    // whose Tray it is about, all the same
    expect(pane()!.textContent).toContain(about);
    expect(smallWeeks()).toEqual([["spring", 1]]);
    make(0).click();
    await vi.waitFor(() => expect(host.textContent).toContain(text("generatorMadeElsewhere", { semester: spring })));
    expect(generated()).toMatchObject([{ choices: [], other: inSpring }]);
  });

  it("says when neither Semester has anything to choose", async () => {
    year = { ...FOUND, trayCourses: 0, candidates: [], other: { ...YEAR.other!, trayCourses: 0 } };
    await openPane(language);
    choose("year");

    await vi.waitFor(() => expect(said()).toBe(text("generatorYearNothing")));
    expect(otherNote()).toBeUndefined();
  });

  it("has no such choice in Summer, and has it again in Spring", async () => {
    await openPane(language);
    choose("year");
    await vi.waitFor(() => expect(suggests).toEqual([null, "year"]));
    halfMade();
    for (const [semester, asked] of [["summer", null], ["spring", "year"]] as const) {
      const variants = [{ name: "A", primary: true, picks: [], tray: ["89-110"] }];
      fake.semesters.set(`2027/${semester}`, { variants, blockedTimes: [], planDiffs: {} });
      close();
      await chooseSemester(host, semester);
      await vi.waitFor(() => expect(toggle().disabled).toBe(false));
      toggle().click();
      await vi.waitFor(() => expect(suggests.at(-1)).toBe(asked));
      await vi.waitFor(() => expect(pane()!.textContent).not.toContain(text("generatorLoading")));
      if (semester === "summer") {
        expect([...suggesting()!.options].map(({ value }) => value)).toEqual(["fill", "new"]);
        // which is not a choice against the other two together
        choose("new");
        await vi.waitFor(() => expect(suggests.at(-1)).toBe("new"));
      } else expect(suggesting()!.value).toBe("year");
    }
  });

  it("fits two weeks at 390 px wide", async () => {
    await page.viewport(390, 844);
    const opened = await openPane(language);
    choose("year");
    await vi.waitFor(() => expect(smallWeeks()).toHaveLength(2));

    const inside = opened.getBoundingClientRect();
    const boxes = [...opened.querySelectorAll(".small-week")].map((week) => week.getBoundingClientRect());
    for (const { left, right, width } of boxes) {
      expect(left).toBeGreaterThanOrEqual(inside.left);
      expect(right).toBeLessThanOrEqual(inside.right);
      expect(width).toBeGreaterThan(120);
    }
    expect(boxes[0]!.top).toBe(boxes[1]!.top);
    expect(opened.scrollWidth).toBeLessThanOrEqual(opened.clientWidth);
  });
});

it("says when a limit stopped the search, with candidates found and without", async () => {
  found = { ...FOUND, stopped: "time" };
  await openPane();
  expect(said()).toBe(t("en", "generatorStopped"));
  expect(announced()).toBe(`2 suggestions${t("en", "generatorStopped")}`);
  expect(listed()).toHaveLength(2);

  close();
  await vi.waitFor(() => expect(pane()).toBeNull());
  found = { ...FOUND, stopped: "iterations", candidates: [] };
  toggle().click();
  await vi.waitFor(() => expect(said()).toBe(t("en", "generatorStoppedNone")));
});

it("names the Courses left out, and why each was", async () => {
  found = {
    ...FOUND,
    trayCourses: 3,
    leftOut: [
      { courseNumber: "89-999", why: "no-offering" },
      { courseNumber: "89-110", why: "no-groups" },
    ],
  };
  await openPane();

  expect([...host.querySelectorAll("[data-generator-left-out]")].map((line) => line.textContent)).toEqual([
    "89-999 is left out: this semester's catalog does not have it.",
    "Intro is left out: the catalog lists no groups for it.",
  ]);
  expect(listed()).toHaveLength(2);
});

it.each([
  ["every combination has a Clash", { trayCourses: 2 }, "generatorNone"],
  ["the only ones without a Clash were passed over", { trayCourses: 2, passedOver: true }, "generatorNonePassedOver"],
  ["the Tray is empty", { trayCourses: 0 }, "generatorTrayEmpty"],
  [
    "every Course is left out",
    { trayCourses: 1, leftOut: [{ courseNumber: "89-999", why: "no-offering" }] },
    "generatorNothingToCombine",
  ],
] as const)("says why there is no candidate when %s", async (_when, over, key) => {
  found = { ...FOUND, candidates: [], ...over, leftOut: "leftOut" in over ? [...over.leftOut] : [] };
  await openPane();

  expect(announced()).toBe(t("en", key));
  expect(listed()).toEqual([]);
});

it("says the answer could not be read, and never that there is nothing", async () => {
  found = undefined;
  const opened = await openPane();

  expect(opened.textContent).toContain(t("en", "generatorUnread"));
  expect(said()).toBeUndefined();
});

it("says there is no Catalog, rather than that its Courses are left out", async () => {
  found = {
    ...FOUND,
    candidates: [],
    leftOut: [{ courseNumber: "89-110", why: "no-offering" }],
    catalogWarnings: [{ kind: "no-catalog-for-year", academicYear: 2027 }],
  };
  const opened = await openPane();

  expect(opened.textContent).toContain("No catalog for");
  expect(opened.querySelector("[data-generator-left-out]")).toBeNull();
  expect(said()).toBeUndefined();
});

it("is in Hebrew and runs right to left", async () => {
  const opened = await openPane("he");

  expect(getComputedStyle(opened).direction).toBe("rtl");
  expect(why(listed()[0]!)).toEqual([
    "0 דקות בתוך זמן שביקשתם להשאיר פנוי",
    "4 ימים פנויים, ראשון עד שישי",
    "30 דקות חלון בין מפגשים",
    "ההתחלה המוקדמת ביותר 10:00",
  ]);
  // the small drawing of the week is on the right, and why it ranks there to its left
  const drawn = listed()[0]!.querySelector(".small-week")!.getBoundingClientRect();
  const words = listed()[0]!.querySelector('[data-generator="why"]')!.getBoundingClientRect();
  expect(words.right).toBeLessThanOrEqual(drawn.left);
});

/** #455: a candidate found gone is said where the student now is, when its pane is not there to say it. */
it.each([
  ["left for another Semester", () => chooseSemester(host, "spring")],
  ["closed the pane", () => {}],
  ["went to another tab", () => tab("B").click()],
] as const)("says a candidate was not made to a student who %s", async (_what, leave) => {
  await openPane();
  refuse = "group-not-in-catalog";
  let answer = () => {};
  editGate = new Promise((resolve) => (answer = resolve));
  make(0).click();
  await vi.waitFor(() => expect(generated()).toHaveLength(1));

  close();
  await leave();
  // the pane over A, which would say it, is not on screen any more
  await vi.waitFor(() => expect(tab("A")?.getAttribute("aria-selected") === "true" && pane() !== null).toBe(false));
  expect(host.textContent).not.toContain(t("en", "picksHeldLost"));
  answer();

  await vi.waitFor(() => expect(host.textContent).toContain(t("en", "picksHeldLost")));
});

/** #455: the read that follows a gone candidate is about the tab shown when it went out, which may be left by then. */
it("keeps the tab chosen before the read after a gone candidate is answered", async () => {
  await openPane();
  refuse = "group-not-in-catalog";
  const served = globalThis.fetch;
  let release = (): void => {};
  let held: Promise<void> | undefined = new Promise((resolve) => (release = resolve));
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), location.href);
    const wait = held;
    const answer = await served(input, init);
    if (wait !== undefined && (init?.method ?? "GET") === "GET" && pathname === "/api/timetable/2027/fall") await wait;
    return answer;
  }) as typeof fetch;
  const before = weeks().length;
  make(0).click();
  await vi.waitFor(() => expect(weeks().length).toBe(before + 1));
  held = undefined;
  tab("B").click();
  await vi.waitFor(() => expect(tab("B").getAttribute("aria-selected")).toBe("true"));

  const asked = weeks().length;
  release();

  await vi.waitFor(() => expect(weeks().length).toBeGreaterThan(asked));
  for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  expect(tab("B").getAttribute("aria-selected")).toBe("true");
  expect(new URLSearchParams(weeks().at(-1)!.search).get("variant")).toBe("B");
});

it("sends the word of its own language for the new Variant's name (#517)", async () => {
  await openPane("he");
  make(1).click();
  await vi.waitFor(() => expect(generated()).toMatchObject([{ word: t("he", "generatorVariantWord") }]));
  expect(t("he", "generatorVariantWord")).not.toMatch(/[a-z]/i);
});
