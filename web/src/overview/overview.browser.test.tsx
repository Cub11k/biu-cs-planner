/// <reference types="@vitest/browser-playwright" />
/**
 * The Overview as a student meets it (#488): four panes, each one link and nothing else to focus or
 * press; the Semester that sets the Week and the Exams and saves nothing; each pane opening its screen
 * on that Semester; each pane saying for itself that it is empty or unread; and what does not fit
 * counted, never cut in silence. A browser, because it is about focus, presses, the URL and geometry.
 *
 * The Timetable's half of the API is `fakeTimetableApi.ts`; the Plan's and Progress's answers are this
 * file's, as a test arranges them. Fixture data is invented (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../index.css";
import { AppShell } from "../AppShell.tsx";
import { brokenAcross } from "../i18n/broken.ts";
import { t, type Language } from "../i18n/strings.ts";
import { SCREENS } from "../screens.tsx";
import type { Offering } from "../timetable/catalog.ts";
import { chooseSemester, cutAcross } from "../timetable/driving.ts";
import { installFakeApi, type FakeApi, type FakeExams } from "../timetable/fakeTimetableApi.ts";
import type { GroupPick } from "../timetable/picks.ts";

const TODAY = new Date(2026, 9, 15);
const NAMES = ["week", "exams", "plan", "progress"] as const;
type PaneName = (typeof NAMES)[number];

const offering = (courseNumber: string, nameEnglish: string, semester: "fall" | "spring", start: string, end: string): Offering => ({
  courseNumber,
  nameHebrew: `קורס ${courseNumber}`,
  nameEnglish,
  credits: { known: true, total: 4 },
  semesters: [semester],
  groups: [{ number: "01", lessonType: "הרצאה", lecturers: [], meetings: [{ semester, day: "sunday", start, end }] }],
  exams: { known: true, sittings: [] },
});
const INTRO = offering("89-110", "Invented Intro", "fall", "10:00", "12:00");
const LOGIC = offering("89-112", "Invented Logic", "fall", "13:00", "15:00");
/** With no Meetings: it is in the strip under the week. */
const ONLINE: Offering = { ...offering("89-114", "Invented Online", "fall", "10:00", "12:00"), groups: [{ number: "01", lessonType: "הרצאה", lecturers: [], meetings: [] }] };
const LATER = offering("89-120", "Invented Later", "spring", "10:00", "12:00");

const pickOf = ({ courseNumber, groups: [group] }: Offering): GroupPick => ({
  courseNumber,
  lessonType: group!.lessonType,
  groupNumber: "01",
  meetings: [...group!.meetings],
});
const sitting = (courseNumber: string, moed: string, date: string) => ({ courseNumber, moed, date, time: "09:00" });
/** Intro and Logic on one day. */
const EXAMS: FakeExams = {
  sittings: [
    { ...sitting("89-110", "מועד א", "2027-01-21"), daysSincePrevious: undefined, yearLong: false },
    { ...sitting("89-112", "מועד א", "2027-01-21"), daysSincePrevious: 0, yearLong: false },
    { ...sitting("89-110", "מועד ב", "2027-02-20"), daysSincePrevious: 30, yearLong: false },
  ],
  warnings: [
    { kind: "exam-clash", date: "2027-01-21", sittings: [sitting("89-110", "מועד א", "2027-01-21"), sitting("89-112", "מועד א", "2027-01-21")] },
  ],
  coursesWithoutExams: ["89-114"],
};

const attempt = (id: string, courseNumber: string, semester: string, academicYear = 2027) => ({ id, courseNumber, academicYear, semester, status: "planned" });
const planBody = () => ({
  attempts,
  attemptWarnings: [],
  // four Courses assumed: on the Plan screen such a Warning opens to them
  planWarnings: [
    { kind: "credit-load", target: { kind: "semester", academicYear: 2027, semester: "fall" }, credits: 30, limit: 24 },
    { kind: "prerequisite-unmet", target: { kind: "attempt", id: "a2" }, missing: ["89-110"], reliesOn: ["a1", "a2", "a3", "a4"] },
    { kind: "deadline-missed", target: { kind: "semester", academicYear: 2027, semester: "spring" }, missing: ["89-110"], reliesOn: ["a1", "a2", "a3", "a4"] },
    // past the last column, so it is said above them
    { kind: "deadline-missed", target: { kind: "semester", academicYear: 2040, semester: "fall" }, missing: ["89-110"], reliesOn: ["a1", "a2", "a3", "a4"] },
  ],
  semesterCredits: [],
  programWarnings: [],
  programNames: [],
  version: "v0",
  warnings: [],
});

const evaluation = (status: string, extra: object = {}) => ({ status, courses: [], ...extra });
const requirement = (id: string, en: string, status: string, kind = "allOf") => ({
  id,
  kind,
  name: { he: `דרישה ${id}`, en },
  completed: evaluation(status),
  projected: evaluation(status),
  children: [],
});
const program = (requirementsFile: string, en: string, requirements: object[]) => ({
  requirementsFile,
  status: "evaluated",
  program: { id: requirementsFile, name: { he: `תוכנית ${requirementsFile}`, en } },
  progress: {
    requirements,
    status: { completed: "partial", projected: "partial" },
    totalCredits: { completed: 40, projected: 60 },
    degreeCredits: 120,
    warnings: [],
  },
  pins: [],
  tickCourses: [],
  candidates: [],
});
const progressBody = () => ({
  cohort: null,
  programs,
  stoppedEarly: false,
  solverWarnings: [],
  programWarnings: [],
  pinWarnings: [],
  programNames: programs.map(({ requirementsFile, program: named, progress }) => ({
    requirementsFile,
    program: named,
    requirements: (progress.requirements as Array<{ id: string; name: object }>).map(({ id, name }) => ({ id, name })),
  })),
  version: "v0",
  warnings: [],
});

let fake: FakeApi;
let attempts: Array<ReturnType<typeof attempt>>;
let programs: Array<ReturnType<typeof program>>;
let cohort: { academicYear: number; semester: "fall" | "spring" } | null;
/** A route answered with a page of HTML, or that the State File cannot be read. */
let broken: { route: string; refused?: true; noView?: true } | undefined;
/** While set, the read of the Cohort waits on it (#558). */
let heldPrograms: Promise<void> | undefined;
let written: string[];
let host: HTMLElement | undefined;
let root: Root | undefined;
let startedAt: string;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  startedAt = location.pathname + location.search + location.hash;
  fake = installFakeApi({
    offerings: [INTRO, LOGIC, ONLINE, LATER],
    variants: [
      { name: "Spare", primary: false, picks: [], tray: [] },
      { name: "Chosen", primary: true, picks: [INTRO, LOGIC, ONLINE].map(pickOf), tray: [] },
    ],
    // over Intro's lecture, so its Pick Clashes
    blockedTimes: [{ semester: "fall", day: "sunday", start: "11:00", end: "12:00", label: "Work" }],
    exams: EXAMS,
    semesters: { "2027/spring": { variants: [{ name: "Later one", primary: true, picks: [pickOf(LATER)], tray: [] }] } },
  });
  attempts = [attempt("a1", "89-110", "fall"), attempt("a2", "89-112", "fall"), attempt("a3", "89-114", "fall"), attempt("a4", "89-120", "spring")];
  programs = [program("one", "Invented Program", [requirement("core", "Invented core", "missing"), requirement("hebrew", "Invented expression", "missing", "manual"), requirement("done", "Invented and done", "satisfied")])];
  cohort = { academicYear: 2027, semester: "fall" };
  broken = undefined;
  heldPrograms = undefined;
  written = [];
  const timetableFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href);
    const method = (input instanceof Request ? input.method : init?.method) ?? "GET";
    if (pathname.startsWith("/api/") && method !== "GET") written.push(`${method} ${pathname}`);
    if (broken !== undefined && pathname.startsWith(broken.route)) {
      if (broken.noView) return json({ noView: true, version: "v0", warnings: [] });
      return broken.refused ? json({ reason: "state-file-unreadable", warnings: [] }, 422) : new Response("<html>500</html>", { status: 500 });
    }
    if (pathname === "/api/plan") return json(planBody());
    if (pathname === "/api/progress") return json(progressBody());
    if (pathname === "/api/programs" && heldPrograms !== undefined) await heldPrograms;
    if (pathname === "/api/programs") return json({ cohort, programs: [], version: "v0", warnings: [] });
    if (pathname === "/api/requirements") return json({ files: [] });
    if (pathname === "/api/courses") {
      return json({ courses: [INTRO, LOGIC, ONLINE, LATER].map(({ courseNumber, nameEnglish: en, nameHebrew: he }) => ({ courseNumber, name: { he, en }, credits: 4 })) });
    }
    return timetableFetch(input as RequestInfo, init);
  }) as typeof fetch;
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  fake.restore();
  history.replaceState(null, "", startedAt);
  document.documentElement.dir = "ltr";
});

const render = (options: { language?: Language; workspaceChanges?: number } = {}): void =>
  root!.render(<AppShell screens={SCREENS} language={options.language ?? "en"} onLanguage={() => undefined} today={TODAY} workspaceChanges={options.workspaceChanges ?? 0} />);

async function mount(options: { language?: Language; width?: number; height?: number; at?: string } = {}): Promise<HTMLElement> {
  await page.viewport(options.width ?? 1440, options.height ?? 900);
  history.replaceState(null, "", options.at ?? "/overview");
  document.documentElement.dir = options.language === "he" ? "rtl" : "ltr";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  render(options);
  return host;
}

const pane = (name: PaneName): HTMLElement => host!.querySelector<HTMLElement>(`[data-pane="${name}"]`)!;
const linkOf = (name: PaneName): HTMLAnchorElement => pane(name).querySelector("a")!;
/** What a pane says that is in sight. */
const shows = (name: PaneName, text: string): Promise<void> => vi.waitFor(() => expect(pane(name).innerText).toContain(text));
const allDrawn = async (): Promise<void> => {
  await shows("week", "Invented Intro");
  await vi.waitFor(() => expect(pane("exams").querySelectorAll("[data-exam-lane]")).toHaveLength(2));
  await shows("plan", "Invented Logic");
  await shows("progress", "Invented core");
};

it("draws the week, the exams, the Plan and Progress with their Warnings, at once in the window", async () => {
  await mount();
  await allDrawn();

  expect(pane("week").querySelector(".tile.is-clashing")!.textContent).toContain("Invented Intro");
  await shows("week", "clashes with “Work”");
  expect(pane("exams").querySelectorAll(".exam-card.is-clashing")).toHaveLength(2);
  expect(pane("plan").querySelector('[data-attempt="a2"] [data-card-warned]')).not.toBeNull();
  await shows("plan", "30");
  expect(pane("plan").querySelectorAll("[data-plan-warnings] li")).toHaveLength(1);
  expect(pane("progress").querySelector("[data-credits]")!.textContent).toContain("40");
  // what is done is not still to choose
  expect(pane("progress").textContent).not.toContain("Invented and done");

  for (const name of NAMES) {
    const { top, bottom, left, right } = pane(name).getBoundingClientRect();
    expect(Math.min(top, left), name).toBeGreaterThanOrEqual(0);
    expect(bottom, name).toBeLessThanOrEqual(900);
    expect(right, name).toBeLessThanOrEqual(1440);
  }
  expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(900);
});

it("marks a Pick that has moved on its week, and says so in the week's line (#586)", async () => {
  const { meetings: before, ...slot } = pickOf(LOGIC);
  fake.restore();
  fake = installFakeApi({
    offerings: [INTRO, LOGIC],
    variants: [{ name: "Chosen", primary: true, picks: [pickOf(LOGIC)], tray: [] }],
    pickChanges: { Chosen: [{ ...slot, kind: "moved", before, after: [], clashes: [] }] },
  });
  await mount();
  await shows("week", "Invented Logic");
  await vi.waitFor(() => expect(pane("week").querySelector('.tile [data-pick-change="moved"]')!.textContent).toBe(t("en", "pickMovedShort")));
  await shows("week", "changed since you picked it. Now: no fixed time.");
});

it.each(["en", "he"] as const)("draws the Plan by study year for a Spring Cohort, as the Plan screen does, in %s (#553)", async (language) => {
  cohort = { academicYear: 2027, semester: "spring" };
  attempts = [attempt("a4", "89-120", "spring")];
  await mount({ language });
  const headings = (): string[] => [...pane("plan").querySelectorAll('[data-study-year="1"] :is(h3, h4)')].map((heading) => heading.textContent!);
  const said = (semester: "semesterSpring" | "semesterFall", years: string): string => `${t(language, semester)} ${years}`;
  await vi.waitFor(() =>
    expect(headings()).toEqual([t(language, "planStudyYear", { year: 1 }), said("semesterSpring", "2026-27"), said("semesterFall", "2027-28")]),
  );
  expect(pane("plan").querySelectorAll("[data-year]")).toHaveLength(0);
});

it("draws no column of the Plan until the Cohort has been read (#558)", async () => {
  cohort = { academicYear: 2027, semester: "spring" };
  let answer = (): void => {};
  heldPrograms = new Promise((resolve) => (answer = resolve));
  await mount();
  // the panes beside it are drawn, and so would this one be
  await shows("week", "Invented Intro");
  await shows("progress", "Invented core");
  for (let frame = 0; frame < 5; frame++) await new Promise(requestAnimationFrame);
  expect(pane("plan").querySelectorAll("[data-semester]")).toHaveLength(0);
  await shows("plan", t("en", "planLoading"));

  answer();
  await vi.waitFor(() => expect(pane("plan").querySelector('[data-study-year="1"] h3')?.textContent).toBe(t("en", "planStudyYear", { year: 1 })));
});

it.each(["en", "he"] as const)("says in the Plan that the Cohort could not be read, over its columns, in %s (#558)", async (language) => {
  broken = { route: "/api/programs" };
  await mount({ language });
  await shows("plan", t(language, "planCohortUnread"));
  expect(pane("plan").querySelectorAll("[data-semester]").length).toBeGreaterThan(0);
});

it("names the primary Variant on the Week and the Exams", async () => {
  await mount();
  await allDrawn();
  await expect.element(page.getByRole("link", { name: /^Week Variant \u2068?Chosen/ })).toBeInTheDocument();
  await expect.element(page.getByRole("link", { name: /^Exams Variant \u2068?Chosen/ })).toBeInTheDocument();
  await expect.element(page.getByRole("link", { name: /Spare/ })).not.toBeInTheDocument();
});

it("holds one link in each pane and nothing else that takes the focus", async () => {
  await mount();
  await allDrawn();
  for (const name of NAMES) {
    const takers = [...pane(name).querySelectorAll<HTMLElement>("*")].filter((element) => {
      element.focus();
      return document.activeElement === element;
    });
    expect(takers, name).toEqual([linkOf(name)]);
    expect(pane(name).querySelectorAll('button, input, select, textarea, summary, [draggable="true"], [role="button"]'), name).toHaveLength(0);
  }

  host!.querySelector<HTMLElement>('[data-menu="semester"]')!.focus();
  for (const name of NAMES) {
    await userEvent.tab();
    expect(document.activeElement, name).toBe(linkOf(name));
  }
});

it.each([
  ["week", "/", "?year=2027&semester=spring"],
  ["exams", "/", "?year=2027&semester=spring&view=exams"],
  ["plan", "/plan", ""],
  ["progress", "/progress", ""],
] as const)("opens the %s pane's screen from anywhere on it, by mouse and by keyboard", async (name, path, search) => {
  await mount();
  await allDrawn();
  await chooseSemester(host!, "spring");
  await shows("week", "Invented Later");

  // the pane, over whatever is drawn there, is the link
  const { left, top, width, height } = pane(name).getBoundingClientRect();
  for (const [x, y] of [[0.5, 0.5], [0.1, 0.9], [0.9, 0.2]] as const) {
    expect(document.elementFromPoint(left + width * x, top + height * y)).toBe(linkOf(name));
  }
  await userEvent.click(pane(name), { position: { x: width / 2, y: height / 2 } });
  await vi.waitFor(() => expect(host!.querySelector("[data-pane]")).toBeNull());
  expect(location.pathname).toBe(path);
  expect(location.search.startsWith(search)).toBe(true);

  // back finds the Semester that was chosen, and Enter goes the same way
  history.back();
  await vi.waitFor(() => expect(host!.querySelector("[data-pane]")).not.toBeNull());
  await shows("week", "Invented Later");
  linkOf(name).focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(host!.querySelector("[data-pane]")).toBeNull());
  expect(location.pathname).toBe(path);
  if (path === "/") {
    await vi.waitFor(() => expect(host!.querySelector('[data-view][aria-pressed="true"]')?.getAttribute("data-view")).toBe(name));
    expect(host!.querySelector("[data-semester-shown]")!.getAttribute("data-semester-shown")).toBe("spring");
  }
  expect(written).toEqual([]);
});

it("leaves the Timetable on the week when it is opened any other way, and forgets the Exams once the week is chosen", async () => {
  await mount({ at: "/" });
  await vi.waitFor(() => expect(host!.querySelector('[data-view="week"]')?.getAttribute("aria-pressed")).toBe("true"));
  root!.unmount();
  host!.remove();

  await mount({ at: "/?year=2027&semester=fall&view=exams" });
  await vi.waitFor(() => expect(host!.querySelector('[data-view="exams"]')?.getAttribute("aria-pressed")).toBe("true"));
  // the Variant is put into the URL beside it
  await vi.waitFor(() => expect(location.search).toContain("variant=Chosen"));
  expect(location.search).toContain("view=exams");
  host!.querySelector<HTMLButtonElement>('[data-view="week"]')!.click();
  await vi.waitFor(() => expect(location.search).not.toContain("view"));
  expect(location.search).toContain("semester=fall");
});

it("sets the Week and the Exams by one Semester, which it keeps in the URL and never saves", async () => {
  await mount();
  await allDrawn();
  await chooseSemester(host!, "spring");
  await shows("week", "Invented Later");
  expect(pane("week").textContent).not.toContain("Invented Intro");
  await vi.waitFor(() => expect(linkOf("exams").textContent).toContain("Later one"));
  expect(pane("exams").textContent).not.toContain("Invented Intro");
  await shows("plan", "Invented Logic");
  expect(location.pathname + location.search).toBe("/overview?year=2027&semester=spring");
  expect(written).toEqual([]);
});

it("draws every pane again when the Workspace changes, without a reload", async () => {
  await mount();
  await allDrawn();
  fake.variants[1]!.picks = [pickOf(LOGIC)];
  fake.exams = { sittings: [], warnings: [], coursesWithoutExams: ["89-112"] };
  attempts = [attempt("a4", "89-120", "spring")];
  programs = [program("one", "Invented Program", [requirement("new", "Invented and new", "missing")])];
  render({ workspaceChanges: 1 });
  await vi.waitFor(() => expect(pane("week").textContent).not.toContain("Invented Intro"));
  await shows("exams", "No published exam yet: Invented Logic");
  await vi.waitFor(() => expect(pane("plan").querySelectorAll("[data-attempt]")).toHaveLength(1));
  await shows("progress", "Invented and new");
});

it("undoes from the top bar, and draws what the undo changed", async () => {
  fake.undo.push({ label: "pick-group", key: "2027/fall", variants: [{ name: "Chosen", primary: true, picks: [pickOf(LOGIC)], tray: [] }], blockedTimes: [] });
  await mount();
  await allDrawn();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await vi.waitFor(() => expect(pane("week").querySelectorAll(".tile")).toHaveLength(1));
  await vi.waitFor(() => expect(host!.querySelector('main [role="status"]')!.textContent).toContain("Undid"));
});

it.each([
  ["the Timetable", "/api/timetable", ["week", "exams"], t("en", "picksAnswerUnreadable")],
  ["the exam dates", "/api/timetable/2027/fall/exams", ["exams"], t("en", "examsUnread")],
  ["the Plan", "/api/plan", ["plan"], t("en", "planAnswerUnreadable")],
  ["Progress", "/api/progress", ["progress"], t("en", "progressAnswerUnreadable")],
] as const)("says %s could not be read in its own pane, and draws the others", async (_what, route, unread, said) => {
  broken = { route };
  await mount();
  const drawn = { week: "Invented Logic", exams: "Invented Logic", plan: "Invented Logic", progress: "Invented core" };
  for (const name of NAMES) {
    if ((unread as readonly string[]).includes(name)) {
      await shows(name, said);
      expect(pane(name).textContent).not.toContain(drawn[name]);
      expect(pane(name).querySelectorAll("a")).toHaveLength(1);
    } else await shows(name, drawn[name]);
  }
});

// an edit's answer, which our server gives no read; it used to leave the pane with nothing said (#235)
it.each([
  ["/api/timetable", "week", "picksAnswerUnreadable"],
  ["/api/progress", "progress", "progressAnswerUnreadable"],
] as const)("says a read of %s answered with no view could not be read", async (route, name, said) => {
  broken = { route, noView: true };
  await mount();
  await shows(name, t("en", said));
});

it("says in the Week that the Catalog could not be read, and draws the Picks by number", async () => {
  broken = { route: "/api/catalog" };
  await mount();
  await shows("week", t("en", "catalogAnswerUnreadable"));
  await shows("week", "89-110");
  expect(pane("week").querySelectorAll("a")).toHaveLength(1);
  await shows("plan", "Invented Logic");
});

it("does not say nothing is left while a Program was not evaluated", async () => {
  programs = [program("one", "Invented Program", [requirement("done", "Invented and done", "satisfied")]), { ...program("two", "Second", []), status: "missing" }];
  await mount();
  await shows("progress", t("en", "progressProgramMissing", { file: "two" }));
  expect(pane("progress").textContent).not.toContain(t("en", "overviewNothingLeft"));
});

it("says why the saved work could not be read, with no second link in a pane", async () => {
  broken = { route: "/api/timetable", refused: true };
  await mount();
  await shows("week", t("en", "picksUnreadable"));
  await shows("exams", t("en", "picksUnreadable"));
  expect(pane("week").querySelectorAll("a")).toHaveLength(1);
  await shows("plan", "Invented Logic");
});

it("says what is empty in each pane, and draws no exam period without a Catalog", async () => {
  fake.variants.length = 0;
  fake.blockedTimes = [];
  attempts = [];
  programs = [];
  await mount();
  await shows("week", t("en", "picksNone"));
  await shows("exams", t("en", "examsNonePicked"));
  await shows("plan", t("en", "planEmpty"));
  await shows("progress", t("en", "progressNoProgram"));
  expect(linkOf("week").textContent).toBe("Week");
});

it.each([
  ["no Cohort is chosen", "planNoCohort", (): void => { cohort = null; }],
  ["the Cohort could not be read", "planCohortUnread", (): void => { broken = { route: "/api/programs" }; }],
] as const)("says that %s over the Plan's columns, and not where it draws none (#562)", async (_when, sentence, arrange) => {
  arrange();
  await mount();
  await shows("plan", t("en", sentence));

  attempts = [];
  render({ workspaceChanges: 1 });
  await shows("plan", t("en", "planEmpty"));
  expect(pane("plan").textContent).not.toContain(t("en", sentence));
});

it("gives a double major both credits first, then what each Program has left, and says when nothing is", async () => {
  programs = [
    program("one", "Invented Program", [requirement("core", "Invented core", "missing")]),
    program("two", "Second Program", [requirement("other", "Second core", "missing")]),
  ];
  await mount({ height: 1300 });
  await shows("progress", "Second core");
  const said = pane("progress").innerText;
  expect(pane("progress").querySelectorAll("[data-credits-bar]")).toHaveLength(2);
  expect(said.indexOf("Second Program")).toBeLessThan(said.indexOf("Invented core"));
  expect(said).toContain("Still to choose: \u2068Second Program\u2069");

  programs = [program("one", "Invented Program", [requirement("done", "Invented and done", "satisfied")])];
  render({ workspaceChanges: 1 });
  await shows("progress", t("en", "overviewNothingLeft"));
});

/** The entries of a pane that are drawn, and those hidden for want of room. */
const entriesOf = (name: PaneName, selector: string) => {
  const all = [...pane(name).querySelectorAll<HTMLElement>(selector)];
  const isHidden = (element: HTMLElement): boolean => getComputedStyle(element).visibility === "hidden";
  return { drawn: all.filter((element) => !isHidden(element)), hidden: all.filter(isHidden) };
};

it.each(["en", "he"] as const)("counts what a pane has no room for, draws the rest whole, and scrolls nothing, in %s", async (language) => {
  attempts = Array.from({ length: 30 }, (_, index) => attempt(`b${index}`, "89-110", index % 2 === 0 ? "fall" : "spring", 2027 + Math.floor(index / 10)));
  programs = [program("one", "Invented Program", Array.from({ length: 20 }, (_, index) => requirement(`r${index}`, `Invented ${index}`, "missing")))];
  await mount({ language });
  for (const [name, selector] of [["plan", "[data-attempt], [data-column-warnings] li"], ["progress", "[data-requirement]"]] as const) {
    await vi.waitFor(() => expect(entriesOf(name, selector).hidden.length).toBeGreaterThan(0));
    const { drawn, hidden } = entriesOf(name, selector);
    const foot = pane(name).querySelector<HTMLElement>("[data-more]")!;
    expect(drawn.length, name).toBeGreaterThan(0);
    expect(foot.textContent).toBe(t(language, "overviewMore", { count: hidden.length }));
    expect(getComputedStyle(foot).visibility).toBe("visible");
    const limit = foot.getBoundingClientRect().top;
    for (const element of drawn) expect(element.getBoundingClientRect().bottom).toBeLessThanOrEqual(limit);
    for (const element of hidden) expect(element.getBoundingClientRect().bottom).toBeGreaterThan(limit);
    for (const element of pane(name).querySelectorAll("*")) {
      expect(["auto", "scroll"]).not.toContain(getComputedStyle(element).overflowY);
    }
  }

  // more room, and more is drawn
  const before = entriesOf("plan", "[data-attempt]").drawn.length;
  await page.viewport(1440, 1400);
  await vi.waitFor(() => expect(entriesOf("plan", "[data-attempt]").drawn.length).toBeGreaterThan(before));
});

it("draws the week whole by its hours, from early to late, before it leaves anything out", async () => {
  fake.variants[1]!.picks = [
    pickOf({ ...INTRO, groups: [{ ...INTRO.groups[0]!, meetings: [{ semester: "fall", day: "sunday", start: "08:00", end: "20:00" }] }] }),
    pickOf({ ...LOGIC, groups: [{ ...LOGIC.groups[0]!, meetings: [{ semester: "fall", day: "thursday", start: "18:00", end: "20:00" }] }] }),
  ];
  await mount();
  await shows("week", "Invented Logic");
  await vi.waitFor(() => expect(pane("week").querySelector("[data-more]")).toBeNull());
  const bottom = pane("week").getBoundingClientRect().bottom;
  for (const tile of pane("week").querySelectorAll(".tile")) expect(tile.getBoundingClientRect().bottom).toBeLessThan(bottom);

  // the hours take up more room when there is more
  const tall = (): number => pane("week").querySelector(".day-column .tile")!.getBoundingClientRect().height;
  const before = tall();
  await page.viewport(1440, 1400);
  await vi.waitFor(() => expect(tall()).toBeGreaterThan(before * 1.5));

  // too low a window even for the lowest hours: what is left out is said, and what is cut through is
  // drawn as far as it goes, so its hours do not look free
  await page.viewport(1440, 600);
  await vi.waitFor(() => expect(pane("week").querySelector("[data-more]")).not.toBeNull());
  const limit = pane("week").querySelector("[data-more]")!.getBoundingClientRect().top;
  for (const tile of pane("week").querySelectorAll(".day-column .tile")) {
    expect(getComputedStyle(tile).visibility).toBe(tile.getBoundingClientRect().top < limit ? "visible" : "hidden");
  }
});

it.each(["en", "he"] as const)("is one column on a phone, whole and no wider than it, in %s", async (language) => {
  // a day as long as one gets, which is more than the pane's own height
  fake.blockedTimes = [{ semester: "fall", day: "monday", start: "00:00", end: "23:00", label: "Work" }];
  await mount({ language, width: 390, height: 844 });
  await vi.waitFor(() => expect(pane("week").querySelectorAll(".tile")).toHaveLength(3));
  await vi.waitFor(() => expect(pane("progress").querySelectorAll("[data-requirement]")).toHaveLength(2));
  await vi.waitFor(() => expect(pane("plan").querySelectorAll("[data-attempt]")).toHaveLength(4));
  const tops = NAMES.map((name) => pane(name).getBoundingClientRect());
  for (const [index, box] of tops.entries()) {
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(390);
    if (index > 0) expect(box.top).toBeGreaterThan(tops[index - 1]!.bottom);
  }
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  expect(host!.querySelectorAll("[data-more]")).toHaveLength(0);
});

it.each([
  ["en", 1440, 900],
  ["he", 1440, 900],
  ["en", 390, 844],
  ["he", 390, 844],
] as const)("draws the last hour's label of the week whole, in %s at %i by %i", async (language, width, height) => {
  await mount({ language, width, height });
  await vi.waitFor(() => expect(pane("week").querySelectorAll(".tile")).toHaveLength(3));
  await vi.waitFor(() => expect(pane("exams").querySelectorAll("[data-exam-lane]")).toHaveLength(2));
  const [last, week] = [[...pane("week").querySelectorAll<HTMLElement>(".hour-label")].at(-1)!, pane("week").querySelector(".week")!];
  await vi.waitFor(() => {
    expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(week.getBoundingClientRect().bottom);
    // and nothing is left for the foot to cover
    expect(pane("week").querySelector("[data-more]")).toBeNull();
    expect(getComputedStyle(last).visibility).toBe("visible");
  });
});

it.each(["en", "he"] as const)("never breaks a course number or an Academic Year across lines in a pane, in %s (#474)", async (language) => {
  // nothing names it, so the week, the Exams and the Plan say its number
  fake.variants[1]!.picks = [{ ...pickOf(INTRO), courseNumber: "10-001" }, pickOf(LOGIC)];
  attempts = [attempt("a1", "10-001", "fall"), attempt("a2", "89-112", "fall")];
  await mount({ language, width: 390, height: 844 });
  await vi.waitFor(() => expect(pane("week").querySelectorAll(".tile")).toHaveLength(2));
  await vi.waitFor(() => expect(pane("exams").querySelectorAll("[data-exam-lane]")).toHaveLength(2));
  await vi.waitFor(() => expect(pane("plan").querySelectorAll("[data-attempt]")).toHaveLength(2));
  await vi.waitFor(() => expect(pane("progress").querySelector("[data-credits]")).not.toBeNull());

  expect(brokenAcross(host!, host!, { from: 320, to: 390 })).toEqual([]);
});

it.each(
  (["en", "he"] as const).flatMap((language) => [5, 6].map((abreast) => ({ language, abreast }))),
)("cuts no letter of a Course name across its line, in $abreast Picks side by side on a wide screen, in $language (#546)", async ({ language, abreast }) => {
  fake.variants[1]!.picks = Array.from({ length: abreast }, (_, index) => ({ ...pickOf(LOGIC), groupNumber: `0${index + 1}` }));
  await mount({ language, width: 1040 });
  await vi.waitFor(() => expect(pane("week").querySelectorAll(".day-column .tile")).toHaveLength(abreast));
  for (const name of pane("week").querySelectorAll<HTMLElement>(".day-column .tile-name")) {
    expect(cutAcross(name)).toBeLessThan(0.5);
    expect(getComputedStyle(name).clipPath).toBe("none");
  }
});

it.each(["en", "he"] as const)("cuts no course number and no time in a tile of the week, however wide it is, in %s (#526)", async (language) => {
  fake.variants[1]!.picks = [{ ...pickOf(INTRO), courseNumber: "89-1195", meetings: [{ semester: "fall", day: "sunday", start: "08:00", end: "20:00" }] }];
  await mount({ language });
  await vi.waitFor(() => expect(pane("week").querySelectorAll(".tile")).toHaveLength(1));
  const tile = pane("week").querySelector<HTMLElement>(".tile")!;
  const [name, detail] = [tile.querySelector(".tile-name")!, tile.querySelector(".tile-detail")!];
  const seen = { alone: 0, number: 0, times: 0 };

  for (let width = 30; width <= 110; width += 1) {
    tile.style.width = `${width}px`;
    const box = detail.getBoundingClientRect();
    if (getComputedStyle(detail).clipPath !== "none") {
      // the name alone, in the middle of the tile
      const [text, around, letters] = [name.getBoundingClientRect(), tile.getBoundingClientRect(), document.createRange()];
      letters.selectNodeContents(name);
      const { left, right } = letters.getBoundingClientRect();
      const edges = getComputedStyle(tile);
      const middle = (around.left + parseFloat(edges.borderLeftWidth) + around.right - parseFloat(edges.borderRightWidth)) / 2;
      expect(Math.abs((left + right) / 2 - middle), `name at ${width}`).toBeLessThan(1);
      // with its first letter whole
      expect(text.top, `name at ${width}`).toBeGreaterThanOrEqual(around.top + parseFloat(edges.borderTopWidth) - 0.5);
      seen.alone += 1;
      continue;
    }
    const drawn = [["number", detail.querySelector(".whitespace-nowrap")!]] as ["number" | "times", Element][];
    if (getComputedStyle(detail.querySelector(".tile-times")!).clipPath === "none") drawn.push(["times", detail.querySelector("bdi")!]);
    for (const [what, element] of drawn) {
      const text = element.getBoundingClientRect();
      // a pixel either way is the room beside a digit, not the digit
      expect(text.left, `${what} at ${width}`).toBeGreaterThanOrEqual(box.left - 1);
      expect(text.right, `${what} at ${width}`).toBeLessThanOrEqual(box.right + 1);
      seen[what] += 1;
    }
  }
  for (const times of Object.values(seen)) expect(times).toBeGreaterThan(0);

  // an hour of a low pane is wider than it is tall, and its name runs across it
  tile.style.width = "40px";
  expect(getComputedStyle(name).writingMode).toBe("vertical-rl");
  tile.style.height = "18px";
  expect(getComputedStyle(name).writingMode).toBe("horizontal-tb");
});
