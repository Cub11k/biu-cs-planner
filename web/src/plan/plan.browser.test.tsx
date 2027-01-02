/// <reference types="@vitest/browser-playwright" />
/**
 * The Plan screen as a student meets it (#292): columns from the Cohort grouped by Academic Year,
 * Summer collapsed and opened, cards with their Course, status, grade and Warning mark, the one
 * editor opened at a card (#482), a drag and the keyboard's move, add, status, grade, retake and
 * remove, Warnings on the card and the column they point at, credit totals, right-to-left order — and New Plan from Suggested Layout
 * (#293), with its summary and what it needs. A browser, because what is under test is a drag, a
 * click, a request and a re-render.
 *
 * The API is a fake `fetch` that keeps the Attempts it was sent and answers every edit with the Plan
 * afterwards, the way `server/src/api.ts` does. Its Warnings are whatever a test arranges: the real
 * checks are `core`'s and tested there, so these tests are about what the screen does with an
 * answer. Course numbers, names and the Cohort are invented (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../index.css";
import { AppShell } from "../AppShell.tsx";
import { brokenAcross } from "../i18n/broken.ts";
import { t, type Language } from "../i18n/strings.ts";
import { PLAN_SCREEN } from "./PlanScreen.tsx";

const ROOT = document.documentElement;
const realFetch = globalThis.fetch;
let host: HTMLElement | undefined;
let root: Root | undefined;

type FakeAttempt = {
  id: string;
  courseNumber: string;
  academicYear: number;
  semester: string;
  status: string;
  grade?: unknown;
};

let sent: Array<{ method: string; pathname: string; body: Record<string, unknown> | undefined }>;
let attempts: FakeAttempt[];
let cohort: { academicYear: number; semester: string } | null;
let attemptWarnings: unknown[];
let planWarnings: unknown[];
/** What the Plan answer says each Semester adds up to: the server's, never summed by the fake. */
let semesterCredits: unknown[];
/** The Plan answer's marker for a `requirements/` that could not be listed (#357). */
let programWarnings: unknown[];
/** What the Plan answer calls each Program and its Requirements (#462). */
let programNames: unknown[];
/** The student's Programs, as the Programs route answers them. */
let programs: Array<{ requirementsFile: string; track?: string }>;
/** What the requirements route lists: each file in `requirements/`, as the Program chooser reads it. */
let requirementsFiles: unknown[];
let version: number;
let nextId: number;
let refuseNextEdit: string | undefined;
/** While set, a read of the Plan waits on it, so a test can look at the screen mid-re-read (#377). */
let heldRead: Promise<void> | undefined;
/** While set, the read of the Cohort and the Programs waits on it (#558). */
let heldPrograms: Promise<void> | undefined;
/** While set, the listing of the Requirements Files waits on it (#562). */
let heldRequirements: Promise<void> | undefined;
/** While set, the read of the Cohort is answered with a page of HTML. */
let programsBroken: boolean;
/** While set, an edit to an Attempt is made and its answer waits on it, so a test can look at the screen mid-save (#479). */
let heldEdit: Promise<void> | undefined;
/** The reason the next read of the Plan is refused with, rather than served. */
let refuseNextRead: string | undefined;
/** What New Plan from Suggested Layout answers: Attempts it creates, or a reason it cannot. */
let layout: { create: FakeAttempt[]; skipped: unknown[] } | { unavailable: string };
let canUndo: boolean;
/** While set, the server is not there: every request to the API fails as a fetch does (#406). */
let down: boolean;
/** While set, the next edit to an Attempt lands and is answered with no view (#414). */
let noViewNext: boolean;

const COURSES = [
  { courseNumber: "89-110", name: { he: "מבוא למדעי המחשב", en: "Introduction to CS" }, credits: 6 },
  { courseNumber: "89-111", name: { he: "מבני נתונים", en: "Data Structures" }, credits: 5 },
  { courseNumber: "89-220", name: { he: "אלגוריתמים" } },
];

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const planBody = (extra: object = {}) => ({
  attempts,
  attemptWarnings,
  planWarnings,
  semesterCredits,
  programWarnings,
  programNames,
  version: `v${version}`,
  warnings: [],
  ...extra,
});

beforeEach(() => {
  sent = [];
  attempts = [
    { id: "a1", courseNumber: "89-110", academicYear: 2027, semester: "fall", status: "passed", grade: { kind: "numeric", value: 91 } },
    { id: "a2", courseNumber: "89-111", academicYear: 2027, semester: "spring", status: "planned" },
  ];
  cohort = { academicYear: 2027, semester: "fall" };
  attemptWarnings = [];
  planWarnings = [];
  semesterCredits = [];
  programWarnings = [];
  programNames = [];
  programs = [];
  requirementsFiles = [];
  version = 1;
  nextId = 1;
  refuseNextEdit = undefined;
  heldRead = undefined;
  heldEdit = undefined;
  heldPrograms = undefined;
  heldRequirements = undefined;
  programsBroken = false;
  refuseNextRead = undefined;
  layout = { create: [], skipped: [] };
  canUndo = false;
  down = false;
  noViewNext = false;
  ROOT.lang = "en";
  ROOT.dir = "ltr";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const { pathname } = new URL(url, location.href);
    if (!pathname.startsWith("/api/")) return realFetch(input as RequestInfo, init);
    if (down) throw new TypeError("Failed to fetch");
    const method = (input instanceof Request ? input.method : init?.method) ?? "GET";
    const text = input instanceof Request ? await input.clone().text() : init?.body;
    const body = typeof text === "string" && text !== "" ? (JSON.parse(text) as Record<string, unknown>) : undefined;
    sent.push({ method, pathname, body });

    if (pathname === "/api/history") return json({ canUndo, canRedo: false });
    if (pathname === "/api/history/undo") {
      canUndo = false;
      attempts = attempts.slice(0, -1);
      version += 1;
      return json({ label: "add-attempt", at: 1, version: `v${version}`, canUndo: false, canRedo: true, warnings: [] });
    }
    if (pathname === "/api/programs") {
      if (heldPrograms !== undefined) await heldPrograms;
      if (programsBroken) return new Response("<html>500</html>", { status: 500 });
      return json({ cohort, programs, programWarnings: [], version: `v${version}`, warnings: [] });
    }
    if (pathname === "/api/requirements") {
      if (heldRequirements !== undefined) await heldRequirements;
      return json({ files: requirementsFiles });
    }
    if (pathname === "/api/courses") return json({ courses: COURSES });
    if (pathname === "/api/plan" && method === "GET") {
      if (heldRead !== undefined) await heldRead;
      if (refuseNextRead !== undefined) {
        const reason = refuseNextRead;
        refuseNextRead = undefined;
        return json({ reason, warnings: [] }, 409);
      }
      return json(planBody());
    }
    if (method !== "GET" && refuseNextEdit !== undefined) {
      const reason = refuseNextEdit;
      refuseNextEdit = undefined;
      version += 1; // somebody else wrote the file
      // an answer nobody can read, which is not the claim that nothing was written
      if (reason === "unreadable-answer") return new Response("<html>", { status: 502 });
      return json({ reason, warnings: [] }, 409);
    }
    if (pathname === "/api/plan/attempts" && method === "POST") {
      const { basedOn: _, ...fields } = body!;
      const id = `n${nextId++}`;
      attempts = [...attempts, { id, ...(fields as Omit<FakeAttempt, "id">) }];
      version += 1;
      return json(planBody({ added: id }));
    }
    if (pathname === "/api/plan/suggested-layout") {
      if ("unavailable" in layout) return json({ reason: layout.unavailable, version: `v${version}` }, 409);
      attempts = [...attempts, ...layout.create];
      version += 1;
      return json(
        planBody({
          summary: {
            created: layout.create.map(({ id, courseNumber, academicYear, semester }) => ({ id, courseNumber, academicYear, semester })),
            skipped: layout.skipped,
          },
        }),
      );
    }
    const named = /^\/api\/plan\/attempts\/([^/]+)(\/semester)?$/.exec(pathname);
    if (named !== null) {
      const id = decodeURIComponent(named[1]!);
      const { basedOn: _, ...change } = body!;
      if (method === "DELETE") attempts = attempts.filter((attempt) => attempt.id !== id);
      else {
        attempts = attempts.map((attempt) => {
          if (attempt.id !== id) return attempt;
          const next = { ...attempt, ...change } as FakeAttempt & { grade?: unknown };
          if (change.grade === null) delete next.grade;
          return next;
        });
      }
      version += 1;
      if (heldEdit !== undefined) await heldEdit;
      if (noViewNext) {
        noViewNext = false;
        return json({ noView: true, version: `v${version}`, warnings: [] });
      }
      return json(planBody());
    }
    throw new Error(`the fake was not arranged for ${method} ${pathname}`);
  }) as typeof fetch;
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  ROOT.lang = "en";
  ROOT.dir = "ltr";
  globalThis.fetch = realFetch;
});

/** Opened on a day in the Spring of Academic Year 2027. */
const TODAY = new Date(2027, 2, 5);

async function mount(language: Language = "en", workspaceChanges = 0): Promise<HTMLElement> {
  if (host === undefined) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  root!.render(
    <AppShell
      screens={[PLAN_SCREEN]}
      language={language}
      onLanguage={() => {}}
      workspaceChanges={workspaceChanges}
      today={TODAY}
    />,
  );
  return host;
}

const card = (mounted: HTMLElement, id: string): HTMLElement | null =>
  mounted.querySelector<HTMLElement>(`article[data-attempt="${id}"]`);

const column = (mounted: HTMLElement, key: string): HTMLElement | null =>
  mounted.querySelector<HTMLElement>(`section[data-semester="${key}"]`);

/** Waits for the Plan to be drawn with its Course names, which arrive on their own read. */
async function served(mounted: HTMLElement): Promise<void> {
  await vi.waitFor(() => {
    if (card(mounted, "a1")?.querySelector("[data-course-name]") == null) throw new Error("the Plan was not drawn");
  });
}

/** A name as a sentence holds it: isolated from the direction around it. */
const isolated = (name: string): string => `\u2068${name}\u2069`;

const toggle = (mounted: HTMLElement, id: string): HTMLButtonElement =>
  mounted.querySelector<HTMLButtonElement>(`button[data-plan-opens="${id}"]`)!;

/** Opens a card's editor by the card (#482), or a column's add form by its button, `add:2027-fall`. */
async function openCard(mounted: HTMLElement, id: string): Promise<void> {
  toggle(mounted, id).click();
  await vi.waitFor(() => {
    if (toggle(mounted, id).getAttribute("aria-expanded") !== "true") throw new Error(`${id} is shut`);
  });
}

/** The editor's button for one status. */
const statusButton = (mounted: HTMLElement, to: string): HTMLButtonElement =>
  mounted.querySelector<HTMLButtonElement>(`button[data-attempt-status="${to}"]`)!;

const status = (mounted: HTMLElement): string => mounted.querySelector('[role="status"]')?.textContent ?? "";

/** What is said where the columns would be. */
const unread = (mounted: HTMLElement): string => mounted.querySelector("[data-plan-unread]")?.textContent ?? "";

const lastSent = (method: string, pathname: string) =>
  [...sent].reverse().find((request) => request.method === method && request.pathname === pathname);

/** Chooses an option of a `<select>` the way a student does, firing React's change. */
function choose(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Types into an input the way React hears it, through the native value setter. */
function type(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("starts the columns at the Cohort, a column per Semester grouped by Academic Year", async () => {
  cohort = { academicYear: 2027, semester: "fall" };
  // later than the Cohort, so the columns starting at the Cohort are told from starting at the Attempt
  attempts = [{ id: "a1", courseNumber: "89-110", academicYear: 2028, semester: "fall", status: "planned" }];
  const mounted = await mount();
  await served(mounted);
  await vi.waitFor(() => expect(column(mounted, "2027-fall")).not.toBeNull());

  const years = [...mounted.querySelectorAll<HTMLElement>("section[data-year]")].map((year) => year.dataset.year);
  expect(years).toEqual(["2027", "2028", "2029"]);
  const first = mounted.querySelector<HTMLElement>('section[data-year="2027"]')!;
  expect(first.getAttribute("aria-label")).toBe(t("en", "academicYear", { first: "2026", second: "27" }));
  // the year is over the column, so the column does not say it again
  expect(column(mounted, "2028-fall")!.querySelector("h3")!.textContent).toBe(t("en", "semesterFall"));
  expect(column(mounted, "2028-fall")!.getAttribute("aria-label")).toBe(
    t("en", "planSemesterSaid", {
      semester: t("en", "semesterFall"),
      year: t("en", "academicYear", { first: "2027", second: "28" }),
    }),
  );
});

/** Every group of columns as it is read: its heading, and its columns' headings in the order they stand. */
const groupsRead = (mounted: HTMLElement): string[][] =>
  [...mounted.querySelectorAll<HTMLElement>("section[data-year], section[data-study-year]")].map((group) =>
    [...group.querySelectorAll("h2, h3")].map((heading) => heading.textContent!),
  );

/** The three study years of a student who started in Spring 2027, as each language says them (#553). */
const SPRING_YEARS = {
  en: [
    ["Year 1", "Semester B 2026-27", "Semester A 2027-28"],
    ["Year 2", "Semester B 2027-28", "Semester A 2028-29"],
    ["Year 3", "Semester B 2028-29", "Semester A 2029-30"],
  ],
  he: [
    ["שנה 1", "סמסטר ב 2026-27", "סמסטר א 2027-28"],
    ["שנה 2", "סמסטר ב 2027-28", "סמסטר א 2028-29"],
    ["שנה 3", "סמסטר ב 2028-29", "סמסטר א 2029-30"],
  ],
};

it.each(["en", "he"] as const)("pairs each Spring with the Fall after it, by study year, for a Spring Cohort, in %s (#553)", async (language) => {
  cohort = { academicYear: 2027, semester: "spring" };
  attempts = [{ id: "a1", courseNumber: "89-110", academicYear: 2027, semester: "spring", status: "planned" }];
  const mounted = await mount(language);
  await served(mounted);
  await vi.waitFor(() => expect(groupsRead(mounted)).toEqual(SPRING_YEARS[language]));

  // side by side, the Spring on the side the line begins
  const [spring, fall] = ["2027-spring", "2028-fall"].map((key) => column(mounted, key)!.getBoundingClientRect());
  expect(spring!.top).toBe(fall!.top);
  if (language === "he") expect(spring!.left).toBeGreaterThan(fall!.left);
  else expect(spring!.left).toBeLessThan(fall!.left);

  // the group's own Summer opens between the two, and another year is a whole study year
  mounted.querySelector<HTMLButtonElement>('button[data-summer-toggle="2027"]')!.click();
  const between = `${t(language, "semesterSummer")} 2026-27`;
  const [year, ...pair] = SPRING_YEARS[language][0]!;
  await vi.waitFor(() => expect(groupsRead(mounted)[0]).toEqual([year, pair[0], between, pair[1]]));
  mounted.querySelector<HTMLButtonElement>("button[data-plan-add-year]")!.click();
  await vi.waitFor(() => expect(groupsRead(mounted)).toHaveLength(4));
  expect(groupsRead(mounted)[3]).toEqual([
    t(language, "planStudyYear", { year: 4 }),
    `${t(language, "semesterSpring")} 2029-30`,
    `${t(language, "semesterFall")} 2030-31`,
  ]);
});

it("shows an exemption from before a Spring Cohort by its Academic Year, before Year 1 (#553)", async () => {
  cohort = { academicYear: 2027, semester: "spring" };
  attempts = [{ id: "a1", courseNumber: "89-110", academicYear: 2027, semester: "fall", status: "exempt" }];
  const mounted = await mount();
  await served(mounted);
  await vi.waitFor(() => expect(groupsRead(mounted)).toEqual([["2026-27", "Semester A"], ...SPRING_YEARS.en]));

  expect(card(column(mounted, "2027-fall")!, "a1")).not.toBeNull();
  // that Academic Year's Summer is Year 1's, and is offered there alone
  expect(mounted.querySelectorAll('[data-summer-toggle="2027"]')).toHaveLength(1);
  expect(mounted.querySelector('[data-study-year="1"] [data-summer-toggle="2027"]')).not.toBeNull();
});

it("draws no column until the Cohort has been read, and then groups them once (#558)", async () => {
  cohort = { academicYear: 2027, semester: "spring" };
  attempts = [{ id: "a1", courseNumber: "89-110", academicYear: 2027, semester: "spring", status: "planned" }];
  let answer = (): void => {};
  heldPrograms = new Promise((resolve) => (answer = resolve));
  const mounted = await mount();
  // the Plan and the Courses have answered, and been drawn if they were going to be
  await vi.waitFor(() => {
    for (const path of ["/api/plan", "/api/courses", "/api/programs"]) expect(lastSent("GET", path), path).toBeDefined();
  });
  for (let frame = 0; frame < 5; frame++) await new Promise(requestAnimationFrame);

  expect(groupsRead(mounted)).toEqual([]);
  expect(unread(mounted)).toBe(t("en", "planLoading"));

  answer();
  await vi.waitFor(() => expect(groupsRead(mounted)).toEqual(SPRING_YEARS.en));
  expect(unread(mounted)).toBe("");

  // a later read takes nothing away, neither while it is on its way nor when it cannot be had
  programsBroken = true;
  heldPrograms = new Promise((resolve) => (answer = resolve));
  const reads = sent.filter(({ pathname }) => pathname === "/api/programs").length;
  await mount("en", 1);
  await vi.waitFor(() => expect(sent.filter(({ pathname }) => pathname === "/api/programs").length).toBe(reads + 1));
  expect(groupsRead(mounted)).toEqual(SPRING_YEARS.en);
  answer();
  for (let frame = 0; frame < 5; frame++) await new Promise(requestAnimationFrame);
  expect(groupsRead(mounted)).toEqual(SPRING_YEARS.en);
  expect(mounted.textContent).not.toContain(t("en", "planCohortUnread"));
});

it.each(["en", "he"] as const)("says the Cohort could not be read over the columns drawn without it, until it can be, in %s (#558)", async (language) => {
  cohort = { academicYear: 2027, semester: "spring" };
  attempts = [{ id: "a1", courseNumber: "89-110", academicYear: 2027, semester: "spring", status: "planned" }];
  programsBroken = true;
  const mounted = await mount(language);
  await served(mounted);

  await vi.waitFor(() => expect(mounted.textContent).toContain(t(language, "planCohortUnread")));
  expect(mounted.querySelector("section[data-year]")!.getAttribute("data-year")).toBe("2027");
  // not known is not the same as not chosen
  expect(mounted.textContent).not.toContain(t(language, "planNoCohort"));

  programsBroken = false;
  await mount(language, 1);
  await vi.waitFor(() => expect(groupsRead(mounted)).toEqual(SPRING_YEARS[language]));
  expect(mounted.textContent).not.toContain(t(language, "planCohortUnread"));
});

it("collapses an empty Summer, opens one that holds an Attempt, and opens and closes on request", async () => {
  attempts = [
    ...attempts,
    { id: "s1", courseNumber: "89-220", academicYear: 2028, semester: "summer", status: "planned" },
  ];
  const mounted = await mount();
  await served(mounted);

  // an empty Summer is a toggle and no column; one holding an Attempt is open and stays so
  expect(column(mounted, "2027-summer")).toBeNull();
  expect(card(column(mounted, "2028-summer")!, "s1")).not.toBeNull();
  expect(mounted.querySelector('[data-summer-toggle="2028"]')).toBeNull();

  mounted.querySelector<HTMLButtonElement>('button[data-summer-toggle="2027"]')!.click();
  await vi.waitFor(() => {
    if (column(mounted, "2027-summer") === null) throw new Error("the Summer did not open");
  });
  expect(sent.some((request) => request.method !== "GET")).toBe(false);

  mounted.querySelector<HTMLButtonElement>('button[data-summer-toggle="2027"]')!.click();
  await vi.waitFor(() => {
    if (column(mounted, "2027-summer") !== null) throw new Error("the Summer did not close");
  });
});

it("draws each card with its Course, its status and its grade, and the number and credits in its editor", async () => {
  attempts = [
    ...attempts,
    { id: "a3", courseNumber: "89-220", academicYear: 2028, semester: "fall", status: "exempt" },
    { id: "a4", courseNumber: "10-001", academicYear: 2028, semester: "fall", status: "failed", grade: { kind: "pass-fail", passed: false } },
    { id: "a5", courseNumber: "89-220", academicYear: 2028, semester: "spring", status: "registered" },
    { id: "a6", courseNumber: "89-220", academicYear: 2028, semester: "spring", status: "credited" },
  ];
  const mounted = await mount();
  await served(mounted);

  const passed = card(column(mounted, "2027-fall")!, "a1")!;
  expect(passed.dataset.status).toBe("passed");
  expect(passed.getAttribute("aria-label")).toBe(isolated("89-110 Introduction to CS"));
  expect(passed.querySelector("[data-course-name]")!.textContent).toBe("Introduction to CS");
  expect(passed.querySelector("[data-status-badge]")!.textContent).toBe(t("en", "planStatusPassed"));
  expect(passed.querySelector("[data-card-grade]")!.textContent).toBe("91");
  expect(passed.querySelector("[data-card-credits]")).toBeNull();

  // a Course with no English name is named in Hebrew; one no file knows is its number alone
  expect(card(mounted, "a3")!.textContent).toContain("אלגוריתמים");
  expect(card(mounted, "a4")!.querySelector("[data-course-name]")).toBeNull();
  expect(card(mounted, "a4")!.textContent).toContain("10-001");
  expect(card(mounted, "a4")!.querySelector("[data-card-grade]")!.textContent).toBe(t("en", "planGradeFail"));

  // the status is always said, and shown as a word unless the card is planned or passed with a grade
  const wordShown = (id: string) => card(mounted, id)!.querySelector("[data-status-badge]")!.getBoundingClientRect().width > 1;
  expect(["a1", "a2", "a3", "a4", "a5", "a6"].filter(wordShown)).toEqual(["a3", "a4", "a5", "a6"]);

  await openCard(mounted, "a1");
  expect(passed.querySelector("[data-plan-popover]")!.textContent).toContain("89-110");
  expect(passed.querySelector("[data-card-credits]")!.textContent).toBe(t("en", "planCardCredits", { credits: 6 }));
  await openCard(mounted, "a3");
  expect(card(mounted, "a3")!.querySelector("[data-card-credits]")!.textContent).toBe(t("en", "planCardNoCredits"));

  // each status reads apart, in a hue of its own drawn from the tokens
  const hue = (id: string) => getComputedStyle(card(mounted, id)!.querySelector("[data-status-mark]")!).borderTopColor;
  expect(new Set(["a1", "a2", "a3", "a4", "a5", "a6"].map(hue)).size).toBe(6);
});

it("moves a card dragged to another column, and draws the Plan the server answers with", async () => {
  const mounted = await mount();
  await served(mounted);
  const dragged = toggle(mounted, "a2");
  expect(dragged.draggable).toBe(true);
  const target = column(mounted, "2028-fall")!;
  const transfer = new DataTransfer();

  dragged.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: transfer }));
  target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));

  await vi.waitFor(() => {
    if (card(column(mounted, "2028-fall")!, "a2") === null) throw new Error("the card did not move");
  });
  expect(lastSent("PUT", "/api/plan/attempts/a2/semester")?.body).toEqual({
    academicYear: 2028,
    semester: "fall",
    basedOn: "v1",
  });
  expect(card(column(mounted, "2027-spring")!, "a2")).toBeNull();
});

it("moves a card from the keyboard, by its own Move to, through the same route", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a2");
  const select = card(mounted, "a2")!.querySelector<HTMLSelectElement>("select[data-attempt-move]")!;
  expect(select.value).toBe("2027-spring");

  select.focus();
  choose(select, "2029-spring");

  await vi.waitFor(() => {
    if (card(column(mounted, "2029-spring")!, "a2") === null) throw new Error("the card did not move");
  });
  expect(lastSent("PUT", "/api/plan/attempts/a2/semester")?.body).toEqual({
    academicYear: 2029,
    semester: "spring",
    basedOn: "v1",
  });
});

/** Opens a column's add form, types a Course into it and submits it. */
async function add(mounted: HTMLElement, column: string, course: string): Promise<void> {
  await openCard(mounted, `add:${column}`);
  type(mounted.querySelector<HTMLInputElement>("input[data-plan-add-course]")!, course);
  const submit = mounted.querySelector<HTMLButtonElement>("button[data-plan-add-submit]")!;
  await vi.waitFor(() => {
    if (submit.disabled) throw new Error("not offered");
  });
  submit.focus();
  submit.click();
}

it("adds a Course to a Semester by its name, as a planned Attempt, and goes back to the column's button", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "add:2028-spring");
  expect(document.activeElement).toBe(mounted.querySelector("input[data-plan-add-course]"));
  toggle(mounted, "add:2028-spring").click();
  await vi.waitFor(() => expect(mounted.querySelector("[data-plan-add]")).toBeNull());

  await add(mounted, "2028-spring", "data structures");

  await vi.waitFor(() => {
    if (card(column(mounted, "2028-spring")!, "n1") === null) throw new Error("the card was not added");
  });
  expect(lastSent("POST", "/api/plan/attempts")?.body).toEqual({
    courseNumber: "89-111",
    academicYear: 2028,
    semester: "spring",
    status: "planned",
    basedOn: "v1",
  });
  expect(card(mounted, "n1")!.textContent).toContain("Data Structures");
  expect(mounted.querySelector("[data-plan-add]")).toBeNull();
  expect(document.activeElement).toBe(toggle(mounted, "add:2028-spring"));
});

it("adds a Course no file knows by the number typed", async () => {
  const mounted = await mount();
  await served(mounted);

  await add(mounted, "2027-spring", " 10-001 ");

  await vi.waitFor(() => {
    if (card(column(mounted, "2027-spring")!, "n1") === null) throw new Error("the card was not added");
  });
  expect(lastSent("POST", "/api/plan/attempts")?.body).toMatchObject({ courseNumber: "10-001", semester: "spring" });
});

it("keeps the add form open, with what was typed, when the Course was not added", async () => {
  const mounted = await mount();
  await served(mounted);
  refuseNextEdit = "backup-refused";

  await add(mounted, "2027-spring", "10-001");

  await vi.waitFor(() => {
    if (!status(mounted).includes(t("en", "planBackupRefused"))) throw new Error("the refusal was not said");
  });
  expect(mounted.querySelector<HTMLInputElement>("input[data-plan-add-course]")!.value).toBe("10-001");
});

it("changes a card's status and its grade, and clears the grade", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a2");

  expect(statusButton(mounted, "planned").getAttribute("aria-pressed")).toBe("true");
  // the status it already has is not an edit
  statusButton(mounted, "planned").click();
  expect(sent.some((request) => request.method === "PATCH")).toBe(false);
  // nor is a grade asked for before there is a result
  expect(card(mounted, "a2")!.querySelector("[data-attempt-grade]")).toBeNull();

  statusButton(mounted, "passed").click();
  await vi.waitFor(() => {
    if (card(mounted, "a2")!.dataset.status !== "passed") throw new Error("the status did not change");
  });
  expect(lastSent("PATCH", "/api/plan/attempts/a2")?.body).toEqual({ status: "passed", basedOn: "v1" });

  type(card(mounted, "a2")!.querySelector<HTMLInputElement>("input[data-attempt-grade]")!, "77");
  card(mounted, "a2")!.querySelector<HTMLButtonElement>("button[data-attempt-grade-set]")!.click();
  await vi.waitFor(() => {
    if (card(mounted, "a2")!.querySelector("[data-card-grade]")?.textContent !== "77") throw new Error("no grade");
  });
  expect(lastSent("PATCH", "/api/plan/attempts/a2")?.body).toEqual({ grade: { kind: "numeric", value: 77 }, basedOn: "v2" });

  type(card(mounted, "a2")!.querySelector<HTMLInputElement>("input[data-attempt-grade]")!, "");
  card(mounted, "a2")!.querySelector<HTMLButtonElement>("button[data-attempt-grade-set]")!.click();
  await vi.waitFor(() => {
    if (card(mounted, "a2")!.querySelector("[data-card-grade]") !== null) throw new Error("the grade stayed");
  });
  expect(lastSent("PATCH", "/api/plan/attempts/a2")?.body).toEqual({ grade: null, basedOn: "v3" });
});

it("takes a pass typed as a word, and says what is not a grade without sending it", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a1");
  const grade = () => card(mounted, "a1")!.querySelector<HTMLInputElement>("input[data-attempt-grade]")!;
  const set = () => card(mounted, "a1")!.querySelector<HTMLButtonElement>("button[data-attempt-grade-set]")!;

  type(grade(), "very good");
  set().click();
  await vi.waitFor(() => {
    const said = card(mounted, "a1")!.querySelector('[data-attempt-not-a-grade][role="alert"]')?.textContent;
    if (said !== t("en", "planGradeNotAGrade", { text: "very good", pass: "Pass", fail: "Fail" })) throw new Error("not said");
  });
  expect(sent.some((request) => request.method === "PATCH")).toBe(false);

  // said for as long as the field holds what is not one
  type(grade(), "pass");
  await vi.waitFor(() => expect(card(mounted, "a1")!.querySelector("[data-attempt-not-a-grade]")).toBeNull());
  set().click();
  await vi.waitFor(() => {
    if (card(mounted, "a1")!.querySelector("[data-card-grade]")?.textContent !== t("en", "planGradePass")) {
      throw new Error("no pass");
    }
  });
  expect(lastSent("PATCH", "/api/plan/attempts/a1")?.body).toEqual({
    grade: { kind: "pass-fail", passed: true },
    basedOn: "v1",
  });
  expect(card(mounted, "a1")!.querySelector("[data-attempt-not-a-grade]")).toBeNull();
});

/** #472's ruling: without the field, the Warning about a grade with no result could not be cleared. */
it("offers the grade on a planned Attempt that holds one, and takes it away once cleared", async () => {
  attempts = attempts.map((attempt) => (attempt.id === "a2" ? { ...attempt, grade: { kind: "numeric", value: 85 } } : attempt));
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a2");
  const grade = card(mounted, "a2")!.querySelector<HTMLInputElement>("input[data-attempt-grade]")!;
  expect(grade.value).toBe("85");
  expect(card(mounted, "a2")!.querySelector("[data-attempt-retake]")).toBeNull();

  grade.focus();
  type(grade, "");
  await userEvent.keyboard("{Enter}");

  await vi.waitFor(() => expect(card(mounted, "a2")!.querySelector("[data-attempt-grade]")).toBeNull());
  expect(lastSent("PATCH", "/api/plan/attempts/a2")?.body).toEqual({ grade: null, basedOn: "v1" });
  // the field the focus was in is gone, so it is on the card, whose editor is still open
  expect(document.activeElement).toBe(toggle(mounted, "a2"));
  expect(toggle(mounted, "a2").getAttribute("aria-expanded")).toBe("true");
});

it.each(["failed", "passed"])("offers a retake of a %s Course, in the next Fall or Spring, keeping both tries", async (result) => {
  attempts = [{ id: "f1", courseNumber: "89-110", academicYear: 2027, semester: "spring", status: result }];
  const mounted = await mount();
  await vi.waitFor(() => {
    if (card(mounted, "f1") === null) throw new Error("not drawn");
  });
  await openCard(mounted, "f1");
  // a planned Attempt is not one to retake
  attempts.push({ id: "p1", courseNumber: "89-111", academicYear: 2027, semester: "spring", status: "planned" });

  card(mounted, "f1")!.querySelector<HTMLButtonElement>("button[data-attempt-retake]")!.click();

  await vi.waitFor(() => {
    if (card(column(mounted, "2028-fall")!, "n1") === null) throw new Error("no retake");
  });
  expect(lastSent("POST", "/api/plan/attempts")?.body).toEqual({
    courseNumber: "89-110",
    academicYear: 2028,
    semester: "fall",
    status: "planned",
    basedOn: "v1",
  });
  expect(card(mounted, "f1")).not.toBeNull();
  await openCard(mounted, "p1");
  expect(card(mounted, "p1")!.querySelector("[data-attempt-retake]")).toBeNull();
});

it("removes a card", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a2");

  card(mounted, "a2")!.querySelector<HTMLButtonElement>("button[data-attempt-remove]")!.click();

  await vi.waitFor(() => {
    if (card(mounted, "a2") !== null) throw new Error("the card stayed");
  });
  expect(lastSent("DELETE", "/api/plan/attempts/a2")?.body).toEqual({ basedOn: "v1" });
});

const mark = (mounted: HTMLElement, id: string) => card(mounted, id)!.querySelector("[data-card-warned][role=img]");

it("draws each Warning on the card or the column it points at, and a Program's above, blocking nothing", async () => {
  planWarnings = [
    {
      kind: "prerequisite-unmet",
      target: { kind: "attempt", id: "a2" },
      requirementsFile: "cs-2027",
      courseNumber: "89-111",
      missing: ["89-109"],
      reliesOn: ["a1"],
    },
    { kind: "credit-load", target: { kind: "semester", academicYear: 2027, semester: "spring" }, credits: 30, limit: 24 },
    { kind: "requirements-missing", target: { kind: "program", requirementsFile: "cs-2027" }, requirementIds: ["electives"] },
  ];
  attemptWarnings = [{ kind: "grade-out-of-range", target: { kind: "attempt", id: "a1" }, value: 191 }];
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a2");

  // in words in the editor, and the mark on the card is called by the same words
  const onA2 = `${t("en", "planWarnPrerequisite", { courses: "89-109" })} ${t("en", "planWarnAssuming", { courses: isolated("89-110 Introduction to CS") })}`;
  expect(card(mounted, "a2")!.querySelector("[data-card-warnings]")!.textContent).toBe(onA2);
  expect(mark(mounted, "a2")!.getAttribute("aria-label")).toBe(t("en", "planCardWarned", { warnings: onA2 }));
  expect(mark(mounted, "a1")!.getAttribute("aria-label")).toBe(
    t("en", "planCardWarned", { warnings: t("en", "planWarnGradeRange", { value: 191 }) }),
  );
  expect(card(mounted, "a1")!.querySelector("[data-card-warnings]")).toBeNull();
  expect(column(mounted, "2027-spring")!.querySelector("[data-column-warnings]")!.textContent).toBe(
    t("en", "planWarnCreditLoad", { credits: 30, limit: 24 }),
  );
  expect(column(mounted, "2027-fall")!.querySelector("[data-column-warnings]")).toBeNull();
  expect(mounted.querySelector("[data-plan-warnings]")!.textContent).toContain(
    t("en", "planWarnRequirementsMissing", { program: "cs-2027", requirements: "electives" }),
  );

  // a Warning never disables the card it is on
  expect(card(mounted, "a2")!.querySelector<HTMLSelectElement>("select[data-attempt-move]")!.disabled).toBe(false);
  expect(toggle(mounted, "a2").draggable).toBe(true);
});

/** #474's item 1. */
it.each(["en", "he"] as const)("folds what a Warning assumes to its first Courses, opened by keyboard, in %s", async (language) => {
  const relied = Array.from({ length: 10 }, (_, index) => ({
    id: `r${index}`,
    courseNumber: `10-00${index}`,
    academicYear: 2027,
    semester: "fall",
    status: "planned",
  }));
  attempts = [...attempts, ...relied];
  planWarnings = [
    {
      kind: "prerequisite-unmet",
      target: { kind: "attempt", id: "a2" },
      requirementsFile: "cs-2027",
      courseNumber: "89-111",
      missing: ["89-109"],
      reliesOn: relied.map(({ id }) => id),
    },
  ];
  const mounted = await mount(language);
  await served(mounted);
  await openCard(mounted, "a2");
  const separator = t(language, "progressListSeparator");
  const folded = t(language, "planWarnAssumingMore", { courses: ["10-000", "10-001"].join(separator), count: 8 });
  const warning = card(mounted, "a2")!.querySelector<HTMLElement>("[data-card-warnings] li")!;
  const details = warning.querySelector("details")!;

  expect(details.querySelector("summary")!.textContent).toBe(folded);
  expect(details.open).toBe(false);
  // the Warning, what it assumes, and the padding around both
  expect(warning.getBoundingClientRect().height).toBeLessThan(5 * parseFloat(getComputedStyle(warning).lineHeight));
  expect(mark(mounted, "a2")!.getAttribute("aria-label")).toContain(folded);

  details.querySelector("summary")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(details.open).toBe(true));
  expect(details.textContent).toContain(["10-002", "10-003", "10-004", "10-005", "10-006", "10-007", "10-008", "10-009"].join(separator));
});

/**
 * #352: a column's total is the one the Plan answer serves — `core`'s, which halves a Year-long
 * Course and applies Equivalences — and never the sum of the credits printed on its cards. Here the
 * cards say 6 and 5 while the answer says 8, as two halves of a Year-long Course would.
 */
it("shows each column's credit total as the Plan answer serves it, not the sum of its cards", async () => {
  attempts = [
    { id: "a1", courseNumber: "89-110", academicYear: 2027, semester: "fall", status: "passed" },
    { id: "a2", courseNumber: "89-111", academicYear: 2027, semester: "fall", status: "planned" },
    { id: "a4", courseNumber: "89-220", academicYear: 2027, semester: "fall", status: "planned" },
  ];
  semesterCredits = [{ academicYear: 2027, semester: "fall", credits: 8, unknown: 1 }];
  const mounted = await mount();
  await served(mounted);

  expect(column(mounted, "2027-fall")!.querySelector("[data-column-credits]")!.textContent).toBe(
    `${t("en", "planColumnCredits", { credits: 8 })}${t("en", "planColumnJoin")}${t("en", "planColumnUnknown", { count: 1 })}`,
  );
  // a Semester the answer does not list adds up to nothing
  expect(column(mounted, "2027-spring")!.querySelector("[data-column-credits]")!.textContent).toBe(
    t("en", "planColumnCredits", { credits: 0 }),
  );
});

/**
 * #357: an edit that landed while `requirements/` could not be listed is answered with the new Plan
 * and the marker, and the screen says the Plan was not checked rather than showing it as clean.
 */
it("says the requirements folder could not be read when an edit's answer marks it", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a2");
  expect(mounted.querySelector("[data-plan-unlisted]")).toBeNull();

  programWarnings = [{ kind: "requirements-unlisted" }];
  card(mounted, "a2")!.querySelector<HTMLButtonElement>("button[data-attempt-remove]")!.click();

  const said = await vi.waitFor(() => {
    const found = mounted.querySelector("[data-plan-warnings] [data-plan-unlisted]");
    if (found === null) throw new Error("the marker was not said");
    return found;
  });
  expect(said.textContent).toBe(t("en", "planWarnUnlisted"));
  expect(card(mounted, "a2")).toBeNull();
});

it("speaks Hebrew right to left, the first Academic Year and Semester at the right", async () => {
  const mounted = await mount("he");
  await served(mounted);

  expect(mounted.firstElementChild?.getAttribute("dir")).toBe("rtl");
  const first = mounted.querySelector<HTMLElement>('section[data-year="2027"]')!.getBoundingClientRect();
  const second = mounted.querySelector<HTMLElement>('section[data-year="2028"]')!.getBoundingClientRect();
  expect(first.left).toBeGreaterThan(second.left);
  expect(column(mounted, "2027-fall")!.getBoundingClientRect().left).toBeGreaterThan(
    column(mounted, "2027-spring")!.getBoundingClientRect().left,
  );
  expect(card(mounted, "a1")!.textContent).toContain("מבוא למדעי המחשב");
  expect(card(mounted, "a1")!.getAttribute("aria-label")).toBe(isolated("89-110 מבוא למדעי המחשב"));
  expect(card(mounted, "a1")!.textContent).toContain(t("he", "planStatusPassed"));
  expect(mounted.querySelector("button[data-plan-layout]")!.textContent).toBe(t("he", "planLayoutAction"));
});

it("fills the Plan from the Suggested Layout, drawing the new cards and the summary", async () => {
  layout = {
    create: [{ id: "l1", courseNumber: "89-220", academicYear: 2028, semester: "fall", status: "planned" }],
    skipped: [
      { courseNumber: "89-110", reason: "attempted" },
      { courseNumber: "89-111", reason: "listed-twice" },
    ],
  };
  const mounted = await mount();
  await served(mounted);

  mounted.querySelector<HTMLButtonElement>("button[data-plan-layout]")!.click();

  await vi.waitFor(() => {
    if (card(column(mounted, "2028-fall")!, "l1") === null) throw new Error("no new card");
  });
  expect(lastSent("POST", "/api/plan/suggested-layout")?.body).toEqual({ basedOn: "v1" });
  const summary = mounted.querySelector('[role="status"] [data-plan-summary]')!.textContent;
  expect(summary).toContain(t("en", "planLayoutCreated", { count: 1 }));
  expect(summary).toContain(t("en", "planLayoutSkippedAttempted", { course: isolated("89-110 Introduction to CS") }));
  expect(summary).toContain(t("en", "planLayoutSkippedTwice", { course: isolated("89-111 Data Structures") }));
});

/** #352: a double major picks whose Suggested Layout the action follows; the first by default. */
it("lets a double major run the Suggested Layout of either Program, the first by default", async () => {
  programs = [{ requirementsFile: "cs-2027" }, { requirementsFile: "math-2027", track: "pure" }];
  const mounted = await mount();
  await served(mounted);
  const picker = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLSelectElement>("select[data-plan-layout-program]");
    if (found === null) throw new Error("no Program to choose");
    return found;
  });
  expect([...picker.options].map((option) => option.value)).toEqual(["cs-2027", "math-2027"]);
  expect(picker.value).toBe("cs-2027");

  const button = mounted.querySelector<HTMLButtonElement>("button[data-plan-layout]")!;
  button.click();
  await vi.waitFor(() => {
    if (lastSent("POST", "/api/plan/suggested-layout") === undefined) throw new Error("not sent");
  });
  expect(lastSent("POST", "/api/plan/suggested-layout")?.body).toEqual({ requirementsFile: "cs-2027", basedOn: "v1" });
  await vi.waitFor(() => {
    if (button.disabled) throw new Error("still sending");
  });

  choose(picker, "math-2027");
  await vi.waitFor(() => {
    if (picker.value !== "math-2027") throw new Error("not chosen");
  });
  button.click();
  await vi.waitFor(() => {
    if (lastSent("POST", "/api/plan/suggested-layout")?.body?.requirementsFile !== "math-2027") throw new Error("not sent");
  });
  expect(lastSent("POST", "/api/plan/suggested-layout")?.body).toEqual({ requirementsFile: "math-2027", basedOn: "v2" });
});

it("offers no Program to choose for a single Program, and names none", async () => {
  programs = [{ requirementsFile: "cs-2027" }];
  // a Cohort before every Attempt, so its column showing is the sign the Programs route was read
  cohort = { academicYear: 2026, semester: "fall" };
  const mounted = await mount();
  await served(mounted);
  await vi.waitFor(() => {
    if (mounted.querySelector('section[data-year="2026"]') === null) throw new Error("the choices were not read");
  });
  const button = mounted.querySelector<HTMLButtonElement>("button[data-plan-layout]")!;

  button.click();
  await vi.waitFor(() => {
    if (lastSent("POST", "/api/plan/suggested-layout") === undefined) throw new Error("not sent");
  });
  expect(mounted.querySelector("select[data-plan-layout-program]")).toBeNull();
  expect(lastSent("POST", "/api/plan/suggested-layout")?.body).toEqual({ basedOn: "v1" });
});

/** #361: the picker names each Program as its Requirements File does, and by file name when none can. */
it("names each Program in the layout picker by its own name, and by its file name when no file gives one", async () => {
  programs = [{ requirementsFile: "cs-2027" }, { requirementsFile: "math-2027" }, { requirementsFile: "gone-2027" }];
  const read = (name: string, program: object) => ({ name, status: "read", program, cohorts: [], tracks: [], warnings: [] });
  requirementsFiles = [
    read("cs-2027", { id: "cs", name: { he: "מדעי המחשב", en: "Computer Science" } }),
    read("math-2027", { id: "math", name: { he: "מתמטיקה" } }),
    { name: "gone-2027", status: "not-requirements", warnings: [] },
  ];
  const texts = async (mounted: HTMLElement): Promise<string[]> =>
    vi.waitFor(() => {
      const picker = mounted.querySelector<HTMLSelectElement>("select[data-plan-layout-program]");
      const said = [...(picker?.options ?? [])].map((option) => option.textContent ?? "");
      if (said[0] === "cs-2027" || said.length === 0) throw new Error("the names are not read yet");
      return said;
    });

  const english = await mount();
  await served(english);
  expect(await texts(english)).toEqual(["Computer Science", "מתמטיקה", "gone-2027"]);
  // what is sent is still the file: the name is only what the student reads
  const picker = english.querySelector<HTMLSelectElement>("select[data-plan-layout-program]")!;
  expect([...picker.options].map((option) => option.value)).toEqual(["cs-2027", "math-2027", "gone-2027"]);

  // the same screen in Hebrew: a name with no English is the Hebrew one either way
  const hebrew = await mount("he");
  await vi.waitFor(() => expect(hebrew.querySelector("select[data-plan-layout-program] option")?.textContent).toBe("מדעי המחשב"));
  expect(await texts(hebrew)).toEqual(["מדעי המחשב", "מתמטיקה", "gone-2027"]);
});

it("draws a double major's columns before the names of the Programs are read, and the names once they are (#562)", async () => {
  programs = [{ requirementsFile: "cs-2027" }, { requirementsFile: "math-2027" }];
  requirementsFiles = [
    { name: "cs-2027", status: "read", program: { id: "cs", name: { he: "מדעי המחשב", en: "Computer Science" } }, cohorts: [], tracks: [], warnings: [] },
  ];
  let answer = (): void => {};
  heldRequirements = new Promise((resolve) => (answer = resolve));
  const mounted = await mount();
  await served(mounted);
  const texts = (): string[] => [...mounted.querySelectorAll("select[data-plan-layout-program] option")].map((option) => option.textContent!);

  await vi.waitFor(() => expect(lastSent("GET", "/api/requirements")).toBeDefined());
  expect(column(mounted, "2027-fall")).not.toBeNull();
  expect(texts()).toEqual(["cs-2027", "math-2027"]);

  answer();
  await vi.waitFor(() => expect(texts()).toEqual(["Computer Science", "math-2027"]));
});

it("says the Suggested Layout added nothing when every Course is already there", async () => {
  layout = { create: [], skipped: [{ courseNumber: "89-110", reason: "attempted" }] };
  const mounted = await mount("he");
  await served(mounted);

  mounted.querySelector<HTMLButtonElement>("button[data-plan-layout]")!.click();

  await vi.waitFor(() => {
    if (!status(mounted).includes(t("he", "planLayoutNothing"))) throw new Error("not said");
  });
  expect(status(mounted)).toContain(t("he", "planLayoutSkippedAttempted", { course: isolated("89-110 מבוא למדעי המחשב") }));
});

it("says what the Suggested Layout needs, by reason, and guesses nothing", async () => {
  const mounted = await mount();
  await served(mounted);
  const cards = mounted.querySelectorAll("article[data-attempt]").length;

  for (const [reason, key] of [
    ["cohort-not-chosen", "planLayoutCohortNotChosen"],
    ["program-not-chosen", "planLayoutProgramNotChosen"],
    ["requirements-file-unavailable", "planLayoutFileUnavailable"],
    ["no-suggested-layout", "planLayoutNone"],
  ] as const) {
    layout = { unavailable: reason };
    mounted.querySelector<HTMLButtonElement>("button[data-plan-layout]")!.click();
    await vi.waitFor(() => {
      if (!status(mounted).includes(t("en", key))) throw new Error(`${reason} was not said`);
    });
  }
  expect(mounted.querySelectorAll("article[data-attempt]")).toHaveLength(cards);
  expect(mounted.querySelector("[data-plan-summary]")).toBeNull();
});

it("tells a stale revision from what the Suggested Layout needs, and reads the Plan again", async () => {
  const mounted = await mount();
  await served(mounted);
  refuseNextEdit = "state-file-changed";
  const reads = sent.filter((request) => request.pathname === "/api/plan").length;

  mounted.querySelector<HTMLButtonElement>("button[data-plan-layout]")!.click();

  await vi.waitFor(() => {
    if (!status(mounted).includes(t("en", "planStale"))) throw new Error("the refusal was not said");
  });
  await vi.waitFor(() => {
    if (sent.filter((request) => request.method === "GET" && request.pathname === "/api/plan").length <= reads) {
      throw new Error("the screen did not read again");
    }
  });
});

/** Holds every read of the Plan until the function it hands back is called. */
function holdReads(): () => void {
  let release!: () => void;
  heldRead = new Promise((resolve) => (release = resolve));
  return () => {
    heldRead = undefined;
    release();
  };
}

const removeButton = (mounted: HTMLElement, id: string): HTMLButtonElement =>
  mounted.querySelector<HTMLButtonElement>(`button[data-attempt-remove="${id}"]`)!;

/**
 * #377: an answer that says the file moved, or may have, spends the revision on screen. Until the
 * re-read it starts is drawn the controls stay disabled, as while an edit is in flight, so nothing
 * is sent on it; the next edit is based on the revision the re-read brought.
 */
it.each([
  { reason: "state-file-changed", said: "planStale" },
  { reason: "save-revision-unreadable", said: "saveUnconfirmed" },
  { reason: "unreadable-answer", said: "planAnswerUnreadable" },
] as const)("sends nothing on a spent revision after $reason, until the re-read is drawn", async ({ reason, said }) => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a1");
  refuseNextEdit = reason;
  const release = holdReads();
  const reads = sent.filter((request) => request.method === "GET" && request.pathname === "/api/plan").length;

  removeButton(mounted, "a1").click();
  await openCard(mounted, "a2");

  await vi.waitFor(() => {
    if (!status(mounted).includes(t("en", said))) throw new Error("the answer was not said");
  });
  await vi.waitFor(() => {
    if (sent.filter((request) => request.method === "GET" && request.pathname === "/api/plan").length <= reads) {
      throw new Error("the screen did not read again");
    }
  });
  // the re-read is in flight: the revision on screen is spent, and every control waits for it
  expect(removeButton(mounted, "a2").disabled).toBe(true);
  expect(mounted.querySelector<HTMLButtonElement>("button[data-plan-layout]")!.disabled).toBe(true);
  removeButton(mounted, "a2").click();
  expect(sent.filter((request) => request.method === "DELETE")).toHaveLength(1);

  release();
  await vi.waitFor(() => {
    if (removeButton(mounted, "a2").disabled) throw new Error("the controls were not released");
  });
  removeButton(mounted, "a2").click();
  await vi.waitFor(() => {
    if (card(mounted, "a2") !== null) throw new Error("the edit was not drawn");
  });
  expect(lastSent("DELETE", "/api/plan/attempts/a2")?.body).toEqual({ basedOn: "v2" });
});

it("releases the controls when the re-read after a spent revision is not served", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a1");
  refuseNextEdit = "state-file-changed";
  refuseNextRead = "state-file-unreadable";
  const release = holdReads();

  removeButton(mounted, "a1").click();
  await vi.waitFor(() => {
    if (!status(mounted).includes(t("en", "planStale"))) throw new Error("the refusal was not said");
  });
  release();
  await vi.waitFor(() => {
    if (!unread(mounted).includes(t("en", "planFileUnreadable"))) throw new Error("the re-read was not drawn");
  });
  // said where the columns would be, with the way to the files, and the strip still says what became of the edit
  expect(mounted.querySelector("[data-semester]")).toBeNull();
  expect(mounted.querySelector("[data-plan-unread] a[data-workspace-link]")).not.toBeNull();
  expect(status(mounted)).toContain(t("en", "planStale"));

  // the next read is served, and is edited on as soon as it is drawn
  await mount("en", 1);
  await served(mounted);
  await openCard(mounted, "a2");
  expect(removeButton(mounted, "a2").disabled).toBe(false);
  removeButton(mounted, "a2").click();
  await vi.waitFor(() => {
    if (card(mounted, "a2") !== null) throw new Error("the edit was not drawn");
  });
  expect(lastSent("DELETE", "/api/plan/attempts/a2")?.body).toEqual({ basedOn: "v2" });
});

it("reads the Plan again when the Workspace changes, from another tab or an editor", async () => {
  const mounted = await mount();
  await served(mounted);
  attempts = [...attempts, { id: "x1", courseNumber: "89-220", academicYear: 2029, semester: "fall", status: "planned" }];

  await mount("en", 1);

  await vi.waitFor(() => {
    if (card(column(mounted, "2029-fall")!, "x1") === null) throw new Error("not read again");
  });
});

it("offers undo based on the revision it shows, names the edit, and reads again after it", async () => {
  const mounted = await mount();
  await served(mounted);
  canUndo = true;
  await add(mounted, "2027-spring", "89-220");
  await vi.waitFor(() => {
    if (card(mounted, "n1") === null) throw new Error("not added");
  });

  const undo = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLButtonElement>('button[data-history="undo"]');
    if (found === null || found.disabled) throw new Error("undo was never offered");
    return found;
  });
  undo.click();

  await vi.waitFor(() => {
    if (card(mounted, "n1") !== null) throw new Error("the undo was not read back");
  });
  expect(lastSent("POST", "/api/history/undo")?.body).toEqual({ basedOn: "v2" });
  expect(status(mounted)).toContain(t("en", "undoneEdit", { edit: t("en", "editAddAttempt") }));
});

it("says when no Cohort is chosen, and starts at the first Attempt", async () => {
  cohort = null;
  attempts = [{ id: "a1", courseNumber: "89-110", academicYear: 2028, semester: "spring", status: "planned" }];
  const mounted = await mount();
  await served(mounted);

  expect(mounted.textContent).toContain(t("en", "planNoCohort"));
  expect(mounted.querySelector("section[data-year]")!.getAttribute("data-year")).toBe("2028");
  expect(column(mounted, "2028-fall")).toBeNull();
});

it("shows another Academic Year when asked, so a card can go further than a standard degree", async () => {
  const mounted = await mount();
  await served(mounted);
  expect(mounted.querySelector('section[data-year="2030"]')).toBeNull();

  mounted.querySelector<HTMLButtonElement>("button[data-plan-add-year]")!.click();

  await vi.waitFor(() => {
    if (mounted.querySelector('section[data-year="2030"]') === null) throw new Error("no year added");
  });
  await openCard(mounted, "a2");
  expect(
    [...card(mounted, "a2")!.querySelector<HTMLSelectElement>("select[data-attempt-move]")!.options].some(
      (option) => option.value === "2030-fall",
    ),
  ).toBe(true);
});

it("keeps a Summer with a deadline open, names what the deadline assumes, and draws one past the columns above them", async () => {
  planWarnings = [
    {
      kind: "deadline-missed",
      target: { kind: "semester", academicYear: 2027, semester: "summer" },
      requirementsFile: "cs-2027",
      name: { he: "מעבר שנה", en: "First-year progression" },
      missing: ["89-111"],
      reliesOn: ["a2"],
    },
    {
      kind: "deadline-missed",
      target: { kind: "semester", academicYear: 2035, semester: "fall" },
      requirementsFile: "cs-2027",
      missing: ["89-220"],
      reliesOn: [],
    },
  ];
  const mounted = await mount();
  await served(mounted);

  // the Summer holds no Attempt, and is open because a Warning is about it
  const summer = column(mounted, "2027-summer")!;
  expect(summer).not.toBeNull();
  expect(mounted.querySelector('[data-summer-toggle="2027"]')).toBeNull();
  const said = summer.querySelector("[data-column-warnings]")!.textContent;
  expect(said).toContain(t("en", "planWarnDeadline", { name: "First-year progression", courses: isolated("89-111 Data Structures") }));
  expect(said).toContain(t("en", "planWarnAssuming", { courses: isolated("89-111 Data Structures") }));
  expect(mounted.querySelector("[data-plan-warnings]")!.textContent).toContain(
    t("en", "planWarnDeadline", { name: t("en", "planWarnDeadlineUnnamed"), courses: isolated("89-220 אלגוריתמים") }),
  );
});

it("keeps a grade half typed on a card when a re-read brings the same grade back", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a1");
  type(card(mounted, "a1")!.querySelector<HTMLInputElement>("input[data-attempt-grade]")!, "8");
  attempts = [...attempts, { id: "x1", courseNumber: "89-220", academicYear: 2029, semester: "fall", status: "planned" }];

  await mount("en", 1);

  await vi.waitFor(() => {
    if (card(mounted, "x1") === null) throw new Error("not read again");
  });
  expect(card(mounted, "a1")!.querySelector<HTMLInputElement>("input[data-attempt-grade]")!.value).toBe("8");
});

/**
 * #406: with the server down, an edit answers `unreachable` and so does the re-read it starts. The
 * board the student was looking at stays, labelled as last read, and the status line says the API
 * is unreachable once; the server answering again is a re-read, which replaces it.
 */
it("keeps the board as last read when the server is down, says so once, and recovers", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a1");
  down = true;

  removeButton(mounted, "a1").click();

  await vi.waitFor(() => {
    if (mounted.querySelector("[data-plan-stale]") === null) throw new Error("the board was not labelled stale");
  });
  expect(card(mounted, "a1")).not.toBeNull();
  expect(card(mounted, "a2")).not.toBeNull();
  // and what the board is drawn by is kept with it: the Courses' names, the columns
  expect(card(mounted, "a1")?.querySelector("[data-course-name]")).not.toBeNull();
  expect(column(mounted, "2027-fall")).not.toBeNull();
  expect(status(mounted).split(t("en", "apiUnreachable"))).toHaveLength(2);
  expect(status(mounted)).toContain(t("en", "readStale"));
  // the revision is still the spent one (#397): nothing is sent on it
  await openCard(mounted, "a2");
  expect(removeButton(mounted, "a2").disabled).toBe(true);

  // nothing else moves: the hook asks again on its own (`RETRY_MS`)
  down = false;
  await vi.waitFor(
    () => {
      if (mounted.querySelector("[data-plan-stale]") !== null) throw new Error("the stale board was not replaced");
    },
    { timeout: 5000 },
  );
  expect(removeButton(mounted, "a2").disabled).toBe(false);
});

/**
 * #414: an edit that landed and came back with no view is said as saved, never as unknown, and the
 * board is read again to show it; the next edit is based on the revision that re-read brought.
 */
it("says an edit answered with no view was saved, and draws it from the re-read", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a1");
  noViewNext = true;

  removeButton(mounted, "a1").click();

  await vi.waitFor(() => {
    if (card(mounted, "a1") !== null) throw new Error("the re-read did not draw the removal");
  });
  expect(status(mounted)).toContain(t("en", "editSavedRereading"));
  expect(status(mounted)).not.toContain(t("en", "planAnswerUnreadable"));
  await openCard(mounted, "a2");
  await vi.waitFor(() => {
    if (removeButton(mounted, "a2").disabled) throw new Error("the revision was not released");
  });
  removeButton(mounted, "a2").click();
  await vi.waitFor(() => {
    if (card(mounted, "a2") !== null) throw new Error("the next edit was not drawn");
  });
  expect(lastSent("DELETE", "/api/plan/attempts/a2")?.body).toEqual({ basedOn: "v2" });
});

/**
 * #436: `workspace-refused` is raised for a failed write as well as a failed read (#262), so the
 * sentence for it names both and claims neither, on a read and on an edit alike. A file that truly
 * could not be read keeps `planFileUnreadable`.
 */
it("says a refused folder as read or written, never as a file that could not be read", async () => {
  refuseNextRead = "workspace-refused";
  const mounted = await mount();
  await vi.waitFor(() => {
    if (!unread(mounted).includes(t("en", "planFileRefused"))) throw new Error("the refusal was not said");
  });
  expect(unread(mounted)).not.toContain(t("en", "planFileUnreadable"));

  await mount("en", 1);
  await served(mounted);
  await openCard(mounted, "a1");
  refuseNextEdit = "workspace-refused";
  removeButton(mounted, "a1").click();
  await vi.waitFor(() => {
    if (!status(mounted).includes(t("en", "planFileRefused"))) throw new Error("the refusal was not said");
  });
  expect(status(mounted)).not.toContain(t("en", "planFileUnreadable"));
});

/**
 * #462: the Program and its Requirements by name, a `course` Requirement by its Course, and one
 * nobody has named by its id.
 */
it.each([
  {
    language: "en",
    program: "Computer Science",
    requirements: ["Electives, 6 credits", "89-111 Data Structures"],
  },
  { language: "he", program: "מדעי המחשב", requirements: ["בחירה", "89-111 מבני נתונים"] },
] as const)("names the Program and its unmet Requirements in $language", async ({ language, program, requirements }) => {
  programNames = [
    {
      requirementsFile: "cs-2027",
      program: { id: "cs", name: { he: "מדעי המחשב", en: "Computer Science" } },
      requirements: [
        { id: "electives", name: { he: "בחירה", en: "Electives, 6 credits" } },
        { id: "course-89-111", course: "89-111" },
        { id: "course-10-001", course: "10-001" },
        { id: "unnamed" },
        { id: "blank", name: { he: "" } },
      ],
    },
  ];
  planWarnings = [
    {
      kind: "requirements-missing",
      target: { kind: "program", requirementsFile: "cs-2027" },
      requirementIds: ["electives", "course-89-111", "course-10-001", "unnamed", "blank"],
    },
  ];
  const mounted = await mount(language);
  await served(mounted);

  expect(mounted.querySelector("[data-plan-warnings]")!.textContent).toBe(
    t(language, "planWarnRequirementsMissing", {
      program: isolated(program),
      requirements: [...requirements.map(isolated), "10-001", "unnamed", "blank"].join("; "),
    }),
  );
});

/** #482: the card is the button, and its editor is over the columns. */
it("opens one editor at the card by keyboard, moving no column, and gives the focus back when it closes", async () => {
  attemptWarnings = [{ kind: "grade-out-of-range", target: { kind: "attempt", id: "a1" }, value: 191 }];
  const mounted = await mount();
  await served(mounted);
  const editor = () => mounted.querySelector<HTMLElement>("[data-plan-popover]");
  const columns = () =>
    [...mounted.querySelectorAll("section[data-semester]")].map((one) => {
      const { x, y, width, height } = one.getBoundingClientRect();
      return [x, y, width, height];
    });
  const before = columns();
  expect(mounted.querySelectorAll("main select, main input")).toHaveLength(0);
  expect(toggle(mounted, "a1").getAttribute("aria-expanded")).toBe("false");

  toggle(mounted, "a1").focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(toggle(mounted, "a1").getAttribute("aria-expanded")).toBe("true"));
  expect(columns()).toEqual(before);
  expect(card(mounted, "a1")!.contains(editor())).toBe(true);
  expect(editor()!.getAttribute("aria-label")).toBe(isolated("89-110 Introduction to CS"));
  expect(editor()!.querySelector("[data-card-warnings]")).not.toBeNull();

  // Tab goes into it, and Escape from there goes back to the card
  await userEvent.keyboard("{Tab}");
  expect(editor()!.contains(document.activeElement)).toBe(true);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(editor()).toBeNull());
  expect(document.activeElement).toBe(toggle(mounted, "a1"));

  // as its own button does
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(editor()).not.toBeNull());
  editor()!.querySelector<HTMLButtonElement>("[data-plan-close]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(editor()).toBeNull());
  expect(document.activeElement).toBe(toggle(mounted, "a1"));

  // one at a time, and a press beside it shuts it
  await openCard(mounted, "a1");
  await openCard(mounted, "a2");
  expect(mounted.querySelectorAll("[data-plan-popover]")).toHaveLength(1);
  expect(card(mounted, "a2")!.contains(editor())).toBe(true);
  editor()!.click();
  mounted.querySelector<HTMLElement>("main h1")!.click();
  await vi.waitFor(() => expect(editor()).toBeNull());
});

it("puts the editor at the bottom of a phone's screen", async () => {
  const was = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    const mounted = await mount();
    await served(mounted);
    await openCard(mounted, "a1");
    const { left, right, bottom } = mounted.querySelector("[data-plan-popover]")!.getBoundingClientRect();
    expect([left, 390 - right, 844 - bottom]).toEqual([8, 8, 8]);
  } finally {
    await page.viewport(was.width, was.height);
  }
});

it("fits a Semester of five Courses on a 1440 by 900 screen", async () => {
  const was = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  try {
    attempts = ["a1", "a2", "a3", "a4", "a5"].map((id) => ({
      id,
      courseNumber: "89-110",
      academicYear: 2027,
      semester: "fall",
      status: "planned",
    }));
    const mounted = await mount();
    await served(mounted);

    expect(window.innerHeight).toBe(900);
    expect(card(mounted, "a1")!.getBoundingClientRect().top).toBeGreaterThan(0);
    expect(column(mounted, "2027-fall")!.getBoundingClientRect().bottom).toBeLessThanOrEqual(900);
  } finally {
    await page.viewport(was.width, was.height);
  }
});

/**
 * #463: an edit disables the control it was made with, a move redraws the card in another column,
 * and a remove takes it away. Each answer is held until the browser has dropped the focus, as it does
 * against a real server, and never for a time a busy machine can outlast (#479).
 */
it("keeps the card open and the focus where it was while its edit is saved", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a2");
  const saving = async (edit: () => unknown): Promise<void> => {
    let release!: () => void;
    heldEdit = new Promise((resolve) => (release = resolve));
    await edit();
    await vi.waitFor(() => expect(document.activeElement).toBe(document.body));
    release();
  };
  const control = (name: string) => mounted.querySelector<HTMLElement>(`[data-attempt-${name}="a2"]`)!;

  statusButton(mounted, "passed").focus();
  await saving(() => userEvent.keyboard("{Enter}"));
  await vi.waitFor(() => expect(card(mounted, "a2")!.dataset.status).toBe("passed"));
  expect(document.activeElement).toBe(statusButton(mounted, "passed"));

  control("move").focus();
  await saving(() => choose(control("move") as HTMLSelectElement, "2028-fall"));
  await vi.waitFor(() => expect(card(column(mounted, "2028-fall")!, "a2")).not.toBeNull());
  expect(toggle(mounted, "a2").getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(control("move"));

  control("remove").focus();
  await saving(() => userEvent.keyboard("{Enter}"));
  await vi.waitFor(() => expect(card(mounted, "a2")).toBeNull());
  expect(document.activeElement).toBe(column(mounted, "2028-fall"));
});

it("leaves open what was opened while another card's edit was saved, with what was typed in it", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a2");
  let release!: () => void;
  heldEdit = new Promise((resolve) => (release = resolve));

  removeButton(mounted, "a2").click();
  await openCard(mounted, "add:2028-fall");
  const typed = () => mounted.querySelector<HTMLInputElement>("input[data-plan-add-course]")?.value;
  type(mounted.querySelector<HTMLInputElement>("input[data-plan-add-course]")!, "algor");
  release();

  await vi.waitFor(() => expect(card(mounted, "a2")).toBeNull());
  expect(typed()).toBe("algor");

  // text selected out of the field ends its press beside the form, which is not a press there
  const input = mounted.querySelector<HTMLInputElement>("input[data-plan-add-course]")!;
  await userEvent.dragAndDrop(input, mounted.querySelector("main h1")!);
  expect(typed()).toBe("algor");
  await userEvent.click(mounted.querySelector("main h1")!);
  await vi.waitFor(() => expect(typed()).toBeUndefined());
});

it("keeps the strip in view of a card far down the page", async () => {
  const was = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 600);
  try {
    attempts = attempts.map((attempt) => (attempt.id === "a2" ? { ...attempt, academicYear: 2029 } : attempt));
    const mounted = await mount();
    await served(mounted);
    refuseNextEdit = "backup-refused";
    toggle(mounted, "a2").scrollIntoView({ block: "center" });
    await openCard(mounted, "a2");
    statusButton(mounted, "passed").click();
    const strip = await vi.waitFor(() => {
      const found = mounted.querySelector("[data-plan-refused]");
      if (found === null) throw new Error("the refusal was not said");
      return found;
    });
    expect(mounted.querySelector("main")!.scrollTop).toBeGreaterThan(200);
    expect(strip.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);

    // the Suggested Layout's account can be long, so it scrolls away with the page
    mounted.querySelector<HTMLButtonElement>("button[data-plan-layout]")!.click();
    await vi.waitFor(() => expect(mounted.querySelector("[data-plan-summary]")).not.toBeNull());
    mounted.querySelector("main")!.scrollTop = 400;
    expect(mounted.querySelector("[data-plan-summary]")!.getBoundingClientRect().bottom).toBeLessThan(0);
  } finally {
    await page.viewport(was.width, was.height);
  }
});

it("closes by Escape while an edit is saved, and leaves the focus on the card once it is", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a2");
  let release!: () => void;
  heldEdit = new Promise((resolve) => (release = resolve));

  statusButton(mounted, "passed").focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(document.activeElement).toBe(document.body));
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(document.activeElement).toBe(toggle(mounted, "a2")));
  release();

  await vi.waitFor(() => expect(card(mounted, "a2")!.dataset.status).toBe("passed"));
  expect(mounted.querySelector("[data-plan-popover]")).toBeNull();
  expect(document.activeElement).toBe(toggle(mounted, "a2"));
});

it("leaves the focus where the student moved it while an edit was saved", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a2");

  statusButton(mounted, "passed").focus();
  statusButton(mounted, "passed").click();
  toggle(mounted, "a1").focus();

  await vi.waitFor(() => expect(card(mounted, "a2")!.dataset.status).toBe("passed"));
  expect(document.activeElement).toBe(toggle(mounted, "a1"));
});

it("puts the focus back on the control after an edit is refused as stale, once the re-read is drawn", async () => {
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "a1");
  refuseNextEdit = "state-file-changed";
  const release = holdReads();
  const set = mounted.querySelector<HTMLButtonElement>('[data-attempt-grade-set="a1"]')!;

  set.focus();
  set.click();
  await vi.waitFor(() => expect(document.activeElement).toBe(document.body));
  release();

  await vi.waitFor(() => expect(set.disabled).toBe(false));
  expect(document.activeElement).toBe(set);
  expect(toggle(mounted, "a1").getAttribute("aria-expanded")).toBe("true");
});

it("puts the focus on the Summer's button when its only card is removed and it collapses", async () => {
  attempts = [...attempts, { id: "s1", courseNumber: "89-220", academicYear: 2028, semester: "summer", status: "planned" }];
  const mounted = await mount();
  await served(mounted);
  await openCard(mounted, "s1");

  removeButton(mounted, "s1").focus();
  removeButton(mounted, "s1").click();

  await vi.waitFor(() => expect(card(mounted, "s1")).toBeNull());
  expect(document.activeElement).toBe(mounted.querySelector('button[data-summer-toggle="2028"]'));
});

it.each(["fall", "spring"])("keeps the focus in the Plan when the only exemption from before a %s Cohort is removed by keyboard, and its column goes (#558)", async (semester) => {
  cohort = { academicYear: 2027, semester };
  attempts = [...attempts, { id: "e1", courseNumber: "89-220", academicYear: 2026, semester: "fall", status: "exempt" }];
  const mounted = await mount();
  await served(mounted);
  await vi.waitFor(() => expect(column(mounted, "2026-fall")).not.toBeNull());
  await openCard(mounted, "e1");

  removeButton(mounted, "e1").focus();
  await userEvent.keyboard("{Enter}");

  await vi.waitFor(() => expect(card(mounted, "e1")).toBeNull());
  await vi.waitFor(() => expect(column(mounted, "2026-fall")).toBeNull());
  // the first of the columns left
  expect(document.activeElement).toBe(mounted.querySelector("section[data-semester]"));
});

it.each(["en", "he"] as const)("never breaks a course number or an Academic Year across lines, in %s (#474)", async (language) => {
  // a Course nothing names, so that its card says its number
  attempts = [...attempts, { id: "a3", courseNumber: "10-001", academicYear: 2027, semester: "fall", status: "planned" }];
  planWarnings = [{ kind: "prerequisite-unmet", target: { kind: "attempt", id: "a3" }, missing: ["89-110"], reliesOn: ["a1", "a2"] }];
  const mounted = await mount(language);
  await served(mounted);
  await openCard(mounted, "a3");
  const editor = mounted.querySelector<HTMLElement>("[data-plan-popover]")!;
  expect(editor.textContent).toContain("89-110");

  const face = card(mounted, "a3")!.querySelector<HTMLElement>("[data-card-face]")!;
  expect(brokenAcross(face, face, { from: 40, to: 120 })).toEqual([]);
  expect(brokenAcross(editor, editor, { from: 160, to: 340 })).toEqual([]);
  const main = mounted.querySelector<HTMLElement>("main")!;
  expect(brokenAcross(main, main, { from: 320, to: 390 })).toEqual([]);
});
