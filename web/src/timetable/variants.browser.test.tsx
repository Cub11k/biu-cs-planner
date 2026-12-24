/// <reference types="@vitest/browser-playwright" />
/**
 * The Variant tabs (#281): tabs drawn with the primary marked, switching redraws the week, and
 * create, duplicate, rename, delete and make-primary reach the API with the screen following its
 * answer.
 *
 * A browser, because what is under test is a click, an effect and a re-render. The API is the
 * fake in `./fakeTimetableApi.ts`, which keeps the revision guard the real server keeps.
 *
 * Fixture data is invented: 89-110 is a real BIU course number, the name and the times are not,
 * and no crawled data is committed to this repo (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { userEvent } from "vitest/browser";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../index.css";
import { t, type Language } from "../i18n/strings.ts";
import type { Offering } from "./catalog.ts";
import { installFakeApi, type FakeApi, type FakeVariant } from "./fakeTimetableApi.ts";
import type { GroupPick } from "./picks.ts";
import { TimetableScreen } from "./TimetableScreen.tsx";
import { claimLaunchToken, TOKEN_STORAGE_KEY } from "../token.ts";

/** October 2026: the Fall Semester of Academic Year 2027, which is what the fixture is. */
const TODAY = new Date(2026, 9, 15);

const OFFERING: Offering = {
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
      number: "02",
      lessonType: "הרצאה",
      lecturers: [],
      meetings: [{ semester: "fall", day: "sunday", start: "10:00", end: "12:00" }],
    },
    {
      number: "03",
      lessonType: "הרצאה",
      lecturers: [],
      meetings: [{ semester: "fall", day: "monday", start: "10:00", end: "12:00" }],
    },
  ],
  exams: { known: false, sittings: [] },
};

const pickOf = (groupNumber: string): GroupPick => {
  const group = OFFERING.groups.find((candidate) => candidate.number === groupNumber)!;
  return {
    courseNumber: OFFERING.courseNumber,
    lessonType: group.lessonType,
    groupNumber: group.number,
    meetings: [...group.meetings],
  };
};

/** A holds lecture 01 and B holds lecture 02; B is the primary, so the screen opens on B. */
const twoVariants = (): FakeVariant[] => [
  { name: "A", primary: false, picks: [pickOf("01")], tray: [] },
  { name: "B", primary: true, picks: [pickOf("02")], tray: [] },
];

let fake: FakeApi;
let host: HTMLElement | undefined;
let root: Root | undefined;

/**
 * The page's URL as the file started, put back after each test: the open tab is kept in the URL
 * (#325), and a tab one test opened would otherwise be what the next test's screen opens on.
 */
let startedAt: string;

beforeEach(() => {
  startedAt = `${location.pathname}${location.search}${location.hash}`;
  fake = installFakeApi({ offerings: [OFFERING], variants: twoVariants() });
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  fake.restore();
  history.replaceState(null, "", startedAt);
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
  await vi.waitFor(() => {
    if (tabs(mounted).length === 0) throw new Error("no Variant tab was drawn");
  });
  return mounted;
}

const tabs = (mounted: HTMLElement): HTMLButtonElement[] => [
  ...mounted.querySelectorAll<HTMLButtonElement>('[role="tab"][data-variant]'),
];

const tabNames = (mounted: HTMLElement): string[] =>
  tabs(mounted).map((tab) => tab.dataset.variant ?? "");

const selectedTab = (mounted: HTMLElement): string | undefined =>
  tabs(mounted).find((tab) => tab.getAttribute("aria-selected") === "true")?.dataset.variant;

const primaryTab = (mounted: HTMLElement): string | undefined =>
  tabs(mounted).find((tab) => tab.dataset.primary === "true")?.dataset.variant;

const tab = (mounted: HTMLElement, name: string): HTMLButtonElement => {
  const found = tabs(mounted).find((candidate) => candidate.dataset.variant === name);
  if (found === undefined) throw new Error(`no tab named ${name}`);
  return found;
};

const action = (mounted: HTMLElement, which: string): HTMLButtonElement => {
  const found = mounted.querySelector<HTMLButtonElement>(`button[data-variant-action="${which}"]`);
  if (found === null) throw new Error(`no ${which} control`);
  return found;
};

/** The groups drawn in ink on the week, by number. */
const inked = (mounted: HTMLElement): string[] =>
  [...mounted.querySelectorAll<HTMLElement>(".day-column .tile.is-picked")].map(
    (tile) => /· (\d\d)/.exec(tile.textContent ?? "")?.[1] ?? "",
  );

const until = (check: () => void) => vi.waitFor(check);

/** The naming field, once the form a click opened has rendered. */
const nameField = (mounted: HTMLElement): Promise<HTMLInputElement> =>
  vi.waitFor(() => {
    const found = mounted.querySelector<HTMLInputElement>("form input");
    if (found === null) throw new Error("the naming form did not open");
    return found;
  });

const saves = () => fake.sent.filter((request) => request.method !== "GET");

it("draws a tab per Variant, marks the primary, and opens on it", async () => {
  const mounted = await openWeek();

  expect(tabNames(mounted)).toEqual(["A", "B"]);
  expect(primaryTab(mounted)).toBe("B");
  expect(tab(mounted, "B").textContent).toContain(t("en", "variantPrimaryMark"));
  expect(tab(mounted, "A").textContent).not.toContain(t("en", "variantPrimaryMark"));
  await until(() => expect(selectedTab(mounted)).toBe("B"));
  expect(inked(mounted)).toEqual(["02"]);
});

it("redraws the week for the tab clicked, and asks for that Variant by name", async () => {
  const mounted = await openWeek();
  await until(() => expect(inked(mounted)).toEqual(["02"]));

  tab(mounted, "A").click();

  await until(() => expect(inked(mounted)).toEqual(["01"]));
  expect(selectedTab(mounted)).toBe("A");
  expect(fake.sent.some((request) => request.search === "?variant=A&position=0")).toBe(true);
  // showing a tab is view state, never a State File edit
  expect(saves()).toEqual([]);
});

it("picks into the Variant shown, naming it", async () => {
  const mounted = await openWeek();
  tab(mounted, "A").click();
  await until(() => expect(selectedTab(mounted)).toBe("A"));

  // a click on ink removes the Pick
  mounted.querySelector<HTMLElement>(".day-column .tile.is-picked")!.click();

  await until(() => expect(inked(mounted)).toEqual([]));
  expect(saves()[0]).toMatchObject({ method: "DELETE", body: { variant: "A" } });
  expect(fake.variants.find((v) => v.name === "B")?.picks).toHaveLength(1);
});

it("creates a Variant with the name typed, and shows it", async () => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));

  action(mounted, "create").click();
  await userEvent.fill(await nameField(mounted), "Sunday off");
  action(mounted, "save").click();

  await until(() => expect(selectedTab(mounted)).toBe("Sunday off"));
  expect(tabNames(mounted)).toEqual(["A", "B", "Sunday off"]);
  expect(inked(mounted)).toEqual([]);
  expect(saves()[0]).toMatchObject({
    method: "POST",
    pathname: "/api/timetable/2027/fall/variants",
    body: { name: "Sunday off", basedOn: "v0" },
  });
});

it("creates a Variant named by the server when the name is left empty", async () => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));

  action(mounted, "create").click();
  await nameField(mounted);
  action(mounted, "save").click();

  await until(() => expect(selectedTab(mounted)).toBe("C"));
  expect(saves()[0]?.body).toEqual({ basedOn: "v0" });
});

it("duplicates the Variant shown, Picks and all, and shows the copy", async () => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));

  action(mounted, "duplicate").click();

  await until(() => expect(selectedTab(mounted)).toBe("C"));
  expect(tabNames(mounted)).toEqual(["A", "B", "C"]);
  expect(inked(mounted)).toEqual(["02"]);
  expect(saves()[0]).toMatchObject({ body: { variant: "B" } });
});

it("renames the Variant shown, starting from its name", async () => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));

  action(mounted, "rename").click();
  const input = await nameField(mounted);
  expect(input.value).toBe("B");
  await userEvent.fill(input, "Mornings");
  action(mounted, "save").click();

  await until(() => expect(selectedTab(mounted)).toBe("Mornings"));
  expect(tabNames(mounted)).toEqual(["A", "Mornings"]);
  expect(saves()[0]).toMatchObject({ body: { variant: "B", name: "Mornings" } });
});

it("says, as a Warning, that a name is already used, and keeps the edit", async () => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));

  action(mounted, "rename").click();
  await userEvent.fill(await nameField(mounted), "A");
  action(mounted, "save").click();

  await until(() =>
    expect(mounted.textContent).toContain(t("en", "variantNameNotUnique", { name: "A" })),
  );
  expect(tabNames(mounted)).toEqual(["A", "A"]);
});

it("marks the Variant shown as primary, and the mark moves", async () => {
  const mounted = await openWeek();
  tab(mounted, "A").click();
  await until(() => expect(selectedTab(mounted)).toBe("A"));

  action(mounted, "primary").click();

  await until(() => expect(primaryTab(mounted)).toBe("A"));
  expect(tabs(mounted).filter((candidate) => candidate.dataset.primary === "true")).toHaveLength(1);
  // the primary cannot be made primary again, so the control says so
  expect(action(mounted, "primary").disabled).toBe(true);
});

it("deletes the Variant shown, and lands on the primary that is left", async () => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));

  action(mounted, "delete").click();

  await until(() => expect(tabNames(mounted)).toEqual(["A"]));
  expect(selectedTab(mounted)).toBe("A");
  expect(primaryTab(mounted)).toBe("A");
  expect(inked(mounted)).toEqual(["01"]);
  expect(saves()[0]).toMatchObject({ method: "DELETE", body: { variant: "B" } });
});

it("keeps the tab chosen when the Workspace changes and the week is read again", async () => {
  const mounted = await openWeek();
  tab(mounted, "A").click();
  await until(() => expect(selectedTab(mounted)).toBe("A"));

  render("en", 1);

  await until(() =>
    expect(fake.sent.filter((request) => request.search === "?variant=A&position=0").length).toBe(2),
  );
  expect(selectedTab(mounted)).toBe("A");
});

it("falls back to the primary when another window deleted the tab chosen", async () => {
  const mounted = await openWeek();
  tab(mounted, "A").click();
  await until(() => expect(selectedTab(mounted)).toBe("A"));

  fake.variants = fake.variants.filter((variant) => variant.name !== "A");
  render("en", 1);

  await until(() => expect(tabNames(mounted)).toEqual(["B"]));
  expect(selectedTab(mounted)).toBe("B");
  // and stops asking for the Variant that is gone
  render("en", 2);
  // the week's own read; the exam rail's beside it names the Variant the week came back about
  await until(() => expect(fake.sent.filter((request) => request.pathname.endsWith("/fall")).at(-1)?.search).toBe(""));
});

it("refuses a Variant edit made on a stale page, and says so", async () => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));
  fake.changeUnderneath = true;

  action(mounted, "duplicate").click();

  await until(() => expect(mounted.textContent).toContain(t("en", "picksStale")));
  expect(fake.variants.map((v) => v.name)).toEqual(["A", "B"]);
});

it("moves between tabs with the arrow keys and shows one with Enter", async () => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));

  // one Tab stop for the row: the tab shown
  expect(tab(mounted, "B").tabIndex).toBe(0);
  expect(tab(mounted, "A").tabIndex).toBe(-1);

  tab(mounted, "B").focus();
  await userEvent.keyboard("{ArrowLeft}");
  expect(document.activeElement).toBe(tab(mounted, "A"));
  await userEvent.keyboard("{Enter}");

  await until(() => expect(selectedTab(mounted)).toBe("A"));
});

it("reverses the arrows in Hebrew, where the next tab is to the left", async () => {
  const mounted = await openWeek("he");
  await until(() => expect(selectedTab(mounted)).toBe("B"));

  tab(mounted, "A").focus();
  await userEvent.keyboard("{ArrowLeft}");

  expect(document.activeElement).toBe(tab(mounted, "B"));
});

it("draws the tabs right to left in Hebrew, with every word around the names translated", async () => {
  const mounted = await openWeek("he");
  await until(() => expect(selectedTab(mounted)).toBe("B"));

  const [first, second] = tabs(mounted).map((candidate) => candidate.getBoundingClientRect());
  // the first Variant in file order is the start of the row, which is the right in Hebrew
  expect(first!.left).toBeGreaterThan(second!.left);
  expect(tab(mounted, "B").textContent).toContain(t("he", "variantPrimaryMark"));
  expect(action(mounted, "create").textContent).toBe(t("he", "variantNew"));
});

/**
 * #324: the tab pattern is complete — every tab names the week in `aria-controls`, and the week is
 * the `tabpanel`, labelled by the tab shown, which follows a switch.
 */
it("makes the week the tabpanel the tabs control, labelled by the tab shown", async () => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));

  // the innermost: the Semester tabs' panel holds this one (#418)
  const panel = [...mounted.querySelectorAll<HTMLElement>('[role="tabpanel"]')].at(-1) ?? null;
  expect(panel).not.toBeNull();
  expect(panel!.contains(mounted.querySelector(".day-column"))).toBe(true);
  for (const each of tabs(mounted)) expect(each.getAttribute("aria-controls")).toBe(panel!.id);
  expect(panel!.getAttribute("aria-labelledby")).toBe(tab(mounted, "B").id);

  tab(mounted, "A").click();

  await until(() => expect(panel!.getAttribute("aria-labelledby")).toBe(tab(mounted, "A").id));
  expect(tab(mounted, "A").id).not.toBe(tab(mounted, "B").id);
});

/**
 * #322: two Variants of one name are both reachable from the tabs. Renaming B into A goes through
 * with its Warning; then each tab can be shown on its own — exactly one selected — and each can be
 * edited, the second by the position its tab sends beside the name.
 */
it("opens and edits each of two Variants that share a name", async () => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));
  const rename = async (to: string): Promise<void> => {
    action(mounted, "rename").click();
    await userEvent.fill(await nameField(mounted), to);
    action(mounted, "save").click();
  };
  const selected = (): number[] =>
    tabs(mounted).flatMap((each, index) => (each.getAttribute("aria-selected") === "true" ? [index] : []));

  await rename("A");
  await until(() => expect(tabNames(mounted)).toEqual(["A", "A"]));
  expect(mounted.textContent).toContain(t("en", "variantNameNotUnique", { name: "A" }));
  // the renamed one is the one shown, and only it
  expect(selected()).toEqual([1]);
  expect(inked(mounted)).toEqual(["02"]);

  tabs(mounted)[0]!.click();
  await until(() => expect(inked(mounted)).toEqual(["01"]));
  expect(selected()).toEqual([0]);

  tabs(mounted)[1]!.click();
  await until(() => expect(inked(mounted)).toEqual(["02"]));
  expect(selected()).toEqual([1]);
  expect(fake.sent.some((request) => request.search === "?variant=A&position=1")).toBe(true);

  // the second, edited: renamed out of the collision, its Picks with it
  await rename("C");
  await until(() => expect(tabNames(mounted)).toEqual(["A", "C"]));
  expect(fake.variants.map((v) => [v.name, v.picks.map((p) => p.groupNumber)])).toEqual([
    ["A", ["01"]],
    ["C", ["02"]],
  ]);

  // and back into it, then the first, edited
  await rename("A");
  await until(() => expect(tabNames(mounted)).toEqual(["A", "A"]));
  tabs(mounted)[0]!.click();
  await until(() => expect(selected()).toEqual([0]));
  await rename("Z");
  await until(() => expect(tabNames(mounted)).toEqual(["Z", "A"]));
  expect(fake.variants.map((v) => [v.name, v.picks.map((p) => p.groupNumber)])).toEqual([
    ["Z", ["01"]],
    ["A", ["02"]],
  ]);
});

/**
 * #325: a full reload opens the Variant that was open — kept in the URL, so a bookmark or a second
 * tab opens it too — and the primary when it no longer exists. The page is thrown away and mounted
 * again against the same fake server, with nothing surviving but the URL.
 */
function reload(language: Language = "en"): void {
  root?.unmount();
  root = createRoot(host!);
  render(language, 0);
}

it("opens the tab that was open after a reload, from the URL", async () => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));
  tab(mounted, "A").click();
  await until(() => expect(selectedTab(mounted)).toBe("A"));
  await until(() => expect(new URLSearchParams(location.search).get("variant")).toBe("A"));

  reload();

  await until(() => expect(selectedTab(mounted)).toBe("A"));
  expect(inked(mounted)).toEqual(["01"]);
  // the first read after the reload asked for it, rather than for the primary and then switching
  const reads = fake.sent.filter((request) => request.method === "GET" && request.pathname.endsWith("/fall"));
  expect(reads.at(-1)?.search).toBe("?variant=A&position=0");
});

it("opens the primary after a reload when the tab that was open is gone", async () => {
  const mounted = await openWeek();
  tab(mounted, "A").click();
  await until(() => expect(new URLSearchParams(location.search).get("variant")).toBe("A"));
  // another window deleted A while this page was away
  fake.variants = fake.variants.filter((variant) => variant.name !== "A");

  reload();

  await until(() => expect(tabNames(mounted)).toEqual(["B"]));
  await until(() => expect(selectedTab(mounted)).toBe("B"));
  await until(() => expect(new URLSearchParams(location.search).get("variant")).toBe("B"));
});

it("still takes the Launch Token out of the fragment, and opens the tab the URL names", async () => {
  const token = "a-launch-token-long-enough-to-pass-the-pattern-0123456789";
  history.replaceState(null, "", `${location.pathname}?year=2027&semester=fall&variant=A&position=0#t=${token}`);
  try {
    // what `main.tsx` does before anything renders
    expect(claimLaunchToken(window)).toBe(token);
    expect(location.hash).toBe("");
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe(token);

    const mounted = await openWeek();

    await until(() => expect(selectedTab(mounted)).toBe("A"));
    expect(location.hash).not.toContain(token);
  } finally {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
});

/** The tile of one Group of the Course chosen. */
const tileOf = (mounted: HTMLElement, group: string): HTMLElement => {
  const found = [...mounted.querySelectorAll<HTMLElement>(".day-column .tile")].find((tile) => tile.textContent?.includes(`· ${group}`));
  if (found === undefined) throw new Error(`no tile for ${group}`);
  return found;
};

/** The screen with the Course chosen and one of its Groups clicked, while the first read is held by the test. */
async function chooseBeforeTheRead(group: string): Promise<HTMLElement> {
  const mounted = document.createElement("div");
  host = mounted;
  document.body.append(mounted);
  root = createRoot(mounted);
  render("en", 0);
  const course = await vi.waitFor(() => {
    const found = [...mounted.querySelectorAll("aside button")].find((b) => b.textContent?.includes("89-110"));
    if (found === undefined) throw new Error("no Course to choose");
    return found as HTMLButtonElement;
  });
  course.click();
  (await vi.waitFor(() => tileOf(mounted, group))).click();
  return mounted;
}

/**
 * #454: a click made before the first read, for a Variant the URL names and the read then does not
 * list, is dropped and said so. Sent, it would make the Variant somebody deleted again.
 */
it.each([
  ["another writer deleted", twoVariants(), "D", 0],
  ["is still there", twoVariants(), "A", 1],
  ["a Semester with no Variants has yet to make", [], "D", 1],
] as const)("sends a click held for a Variant %s only if it may", async (_what, variants, variant, sent) => {
  fake.variants = [...variants];
  history.replaceState(null, "", `${location.pathname}?year=2027&semester=fall&variant=${variant}&position=0`);
  const served = globalThis.fetch;
  let release = (): void => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if ((init?.method ?? "GET") === "GET" && url.includes("/api/timetable")) await held;
    return served(input, init);
  }) as typeof fetch;
  const mounted = await chooseBeforeTheRead("02");
  await until(() => expect(mounted.textContent).toContain(t("en", "picksHeld")));

  release();

  if (sent === 0) await until(() => expect(mounted.textContent).toContain(t("en", "picksHeldLost")));
  else {
    await until(() => expect(inked(mounted)).toEqual(["02"]));
    expect(mounted.textContent).not.toContain(t("en", "picksHeldLost"));
  }
  expect(saves()).toHaveLength(sent);
  if (variants.length > 0) expect(fake.variants.map((held) => held.name)).toEqual(["A", "B"]);
});

/** Presses New variant or Duplicate, leaving the name to the server, which calls it C. */
async function makeAnother(mounted: HTMLElement, which: "create" | "duplicate"): Promise<void> {
  action(mounted, which).click();
  if (which === "duplicate") return;
  await nameField(mounted);
  action(mounted, "save").click();
}

/** #451: a save that landed with no week to show still says which Variant it made. */
it.each(["create", "duplicate"] as const)("shows the Variant made when its %s is answered with no view", async (which) => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));
  fake.noViewNext = true;

  await makeAnother(mounted, which);

  await until(() => expect(selectedTab(mounted)).toBe("C"));
  expect(fake.noViewNext).toBe(false);
});

it.each([
  ["create", false],
  ["create", true],
  ["duplicate", false],
  ["duplicate", true],
] as const)("leaves the student on the tab chosen while a %s was saved (no view: %s)", async (which, noView) => {
  const mounted = await openWeek();
  await until(() => expect(selectedTab(mounted)).toBe("B"));
  let release = (): void => {};
  fake.saveGate = new Promise((resolve) => (release = resolve));
  fake.noViewNext = noView;
  await makeAnother(mounted, which);
  await until(() => expect(saves()).toHaveLength(1));
  tab(mounted, "A").click();
  await until(() => expect(selectedTab(mounted)).toBe("A"));
  const shown: Array<string | undefined> = [];
  const watcher = new MutationObserver(() => shown.push(selectedTab(mounted)));
  watcher.observe(mounted, { subtree: true, attributes: true, childList: true });

  release();

  await until(() => expect(tabNames(mounted)).toContain("C"));
  watcher.disconnect();
  expect(selectedTab(mounted)).toBe("A");
  // nor was the new one shown for a moment
  expect(new Set(shown)).toEqual(new Set(["A"]));
});

it.each([
  ["another Group", "01"],
  ["the Group clicked", "02"],
] as const)("sends the next click held since before the first read, over a tab chosen meanwhile holding %s", async (_what, group) => {
  fake.variants[0]!.picks = [pickOf(group)];
  const served = globalThis.fetch;
  let read = (): void => {};
  const held = new Promise<void>((resolve) => (read = resolve));
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if ((init?.method ?? "GET") === "GET" && url.includes("/api/timetable")) await held;
    return served(input, init);
  }) as typeof fetch;
  const mounted = await chooseBeforeTheRead("01");
  tileOf(mounted, "02").click();
  let save = (): void => {};
  fake.saveGate = new Promise((resolve) => (save = resolve));
  read();
  await until(() => expect(saves()).toHaveLength(1));
  tab(mounted, "A").click();
  await until(() => expect(selectedTab(mounted)).toBe("A"));

  save();

  await until(() => expect(saves()).toHaveLength(2));
  expect(saves().map((request) => (request.body as { basedOn: string }).basedOn)).toEqual(["v0", "v1"]);
  await until(() => expect(fake.variants[1]!.picks.map((pick) => pick.groupNumber)).toEqual(["02"]));
  expect(selectedTab(mounted)).toBe("A");
});

/** Holds every request `matches` picks out until its release, by what `holdWhen` is asked with. */
function holdWhen(matches: (method: string, pathname: string) => boolean): () => void {
  const served = globalThis.fetch;
  let release = (): void => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href);
    const answer = served(input, init);
    if (matches(init?.method ?? "GET", pathname)) await held;
    return answer;
  }) as typeof fetch;
  return release;
}

const isWeekRead = (method: string, pathname: string): boolean => method === "GET" && pathname.endsWith("/fall");
const stepButton = (mounted: HTMLElement, which: "undo" | "redo"): HTMLButtonElement =>
  mounted.querySelector<HTMLButtonElement>(`button[data-history="${which}"]`)!;

/** The screen on Variant B after two saves of its own, so one undo leaves another to offer. */
async function openWithTwoEdits(): Promise<HTMLElement> {
  const mounted = await openWeek();
  await until(() => expect(inked(mounted)).toEqual(["02"]));
  mounted.querySelector<HTMLElement>(".day-column .tile.is-picked")!.click();
  await until(() => expect(inked(mounted)).toEqual([]));
  [...mounted.querySelectorAll<HTMLElement>("aside button, div button")].find((b) => b.textContent?.includes("89-110 ·"))!.click();
  (await vi.waitFor(() => tileOf(mounted, "01"))).click();
  await until(() => expect(inked(mounted)).toEqual(["01"]));
  await until(() => expect(stepButton(mounted, "undo").disabled).toBe(false));
  return mounted;
}

/** #455, item 1: a refusal means the revision shown is spent, and a re-read nobody could read leaves it shown. */
it("keeps undo off after a refused click until a week is read, and says why", async () => {
  const mounted = await openWithTwoEdits();
  const served = globalThis.fetch;
  let unreadable = true;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href);
    return unreadable && isWeekRead(init?.method ?? "GET", pathname) ? new Response("<html>") : served(input, init);
  }) as typeof fetch;
  fake.changeUnderneath = true;

  tileOf(mounted, "02").click();

  await until(() => expect(mounted.textContent).toContain(t("en", "picksReadStale")));
  expect(stepButton(mounted, "undo").disabled).toBe(true);
  expect(mounted.textContent).toContain(t("en", "undoWaitsForReadElsewhere"));

  unreadable = false;
  render("en", 1);
  await until(() => expect(stepButton(mounted, "undo").disabled).toBe(false));
});

/** …and so does an older read drawn while the step was out: the step spent the revision it carries too. */
it("keeps undo off until its re-read lands though an older read was drawn while it was out", async () => {
  const mounted = await openWithTwoEdits();
  const answerStep = holdWhen((method, pathname) => method === "POST" && pathname.endsWith("/undo"));
  const reads = () => fake.sent.filter((request) => isWeekRead(request.method, request.pathname)).length;
  // the read is served what the file held before the step
  const before = await (await fetch("/api/timetable/2027/fall")).text();
  const served = globalThis.fetch;
  let older = true;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href);
    const answer = await served(input, init);
    return older && isWeekRead(init?.method ?? "GET", pathname) ? new Response(before) : answer;
  }) as typeof fetch;
  stepButton(mounted, "undo").click();
  const asked = reads();
  render("en", 1);
  await until(() => expect(reads()).toBeGreaterThan(asked));
  for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  older = false;
  const answerRead = holdWhen(isWeekRead);

  answerStep();

  await until(() => expect(mounted.textContent).toContain("Undid"));
  for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  expect(stepButton(mounted, "undo").disabled).toBe(true);
  answerRead();
  await until(() => expect(stepButton(mounted, "undo").disabled).toBe(false));
});

/** #455, item 2: a click between a press of undo and its re-read goes out once, on what the undo left. */
it.each(["while the undo is out", "before its re-read lands"] as const)("holds a click made %s", async (when) => {
  const mounted = await openWithTwoEdits();
  const answerStep = holdWhen((method, pathname) => method === "POST" && pathname.endsWith("/undo"));
  const answerRead = holdWhen(isWeekRead);
  stepButton(mounted, "undo").click();
  if (when === "before its re-read lands") {
    answerStep();
    await until(() => expect(mounted.textContent).toContain("Undid"));
  }
  await until(() => expect(stepButton(mounted, "undo").disabled).toBe(true));
  tileOf(mounted, "02").click();
  await until(() => expect(mounted.textContent).toContain(t("en", "picksHeldForReread")));
  if (when === "while the undo is out") {
    answerStep();
    await until(() => expect(mounted.textContent).toContain("Undid"));
  }
  for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  // two saves, the undo, and nothing yet for the click
  expect(saves()).toHaveLength(3);

  answerRead();

  await until(() => expect(inked(mounted)).toEqual(["02"]));
  expect(saves().slice(3).map((request) => (request.body as { basedOn: string }).basedOn)).toEqual(["v3"]);
});

it("sends a click held behind an undo that did nothing, on the revision still shown", async () => {
  const mounted = await openWithTwoEdits();
  const answerStep = holdWhen((method, pathname) => method === "POST" && pathname.endsWith("/undo"));
  fake.undo = [];
  stepButton(mounted, "undo").click();
  await until(() => expect(stepButton(mounted, "undo").disabled).toBe(true));
  tileOf(mounted, "02").click();
  await until(() => expect(mounted.textContent).toContain(t("en", "picksHeldForReread")));

  answerStep();

  await until(() => expect(inked(mounted)).toEqual(["02"]));
  expect(saves().at(-1)!.body).toMatchObject({ basedOn: "v2" });
});

it("replaces the Group an undo put back with the one clicked before it was read", async () => {
  const mounted = await openWeek();
  await until(() => expect(inked(mounted)).toEqual(["02"]));
  [...mounted.querySelectorAll<HTMLElement>("aside button")].find((b) => b.textContent?.includes("89-110 · 3"))!.click();
  (await vi.waitFor(() => tileOf(mounted, "01"))).click();
  await until(() => expect(inked(mounted)).toEqual(["01"]));
  await until(() => expect(stepButton(mounted, "undo").disabled).toBe(false));
  const answerStep = holdWhen((method, pathname) => method === "POST" && pathname.endsWith("/undo"));
  stepButton(mounted, "undo").click();
  await until(() => expect(stepButton(mounted, "undo").disabled).toBe(true));
  tileOf(mounted, "03").click();
  await until(() => expect(mounted.textContent).toContain(t("en", "picksHeldForReread")));

  answerStep();

  await until(() => expect(inked(mounted)).toEqual(["03"]));
  expect(mounted.textContent).not.toContain(t("en", "picksHeldLost"));
});

/** The tab pressed while its Variant is being renamed is still that Variant's, and never the primary's. */
it.each([false, true])("stays on a Variant renamed while its own tab was pressed (no view: %s)", async (noView) => {
  const mounted = await openWeek();
  tab(mounted, "A").click();
  await until(() => expect(selectedTab(mounted)).toBe("A"));
  let release = (): void => {};
  fake.saveGate = new Promise((resolve) => (release = resolve));
  fake.noViewNext = noView;
  action(mounted, "rename").click();
  await userEvent.fill(await nameField(mounted), "X");
  action(mounted, "save").click();
  await until(() => expect(saves()).toHaveLength(1));
  tab(mounted, "A").click();

  release();

  await until(() => expect(tabNames(mounted)).toEqual(["X", "B"]));
  for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  expect(selectedTab(mounted)).toBe("X");
});
