/// <reference types="@vitest/browser-playwright" />
/**
 * The Progress screen as a student meets it (#288, #483): the credits, the Requirements by where they
 * stand and what is inside each, Pinning and unpinning a Course, ticking a Manual Requirement, the
 * state with no Program chosen, Warnings, "Change" and its what-if, and the keyboard. A browser,
 * because what is under test is a click, a key, a request and a re-render.
 *
 * The API is a fake `fetch` that keeps the Pins and ticks it was sent and answers with Progress
 * built from them, the way `server/src/api.ts` answers every edit with the evaluation afterwards.
 * Its evaluation is a stand-in — the real one is `core`'s and is tested there and over the real
 * API — so these tests are about what the screen does with an answer, not about the engine.
 *
 * The Program, its Requirements and the Courses are invented (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../index.css";
import { AppShell } from "../AppShell.tsx";
import { brokenAcross } from "../i18n/broken.ts";
import { t, type Language } from "../i18n/strings.ts";
import { PROGRESS_SCREEN } from "./ProgressScreen.tsx";

const ROOT = document.documentElement;
const realFetch = globalThis.fetch;
let host: HTMLElement | undefined;
let root: Root | undefined;

let sent: Array<{ method: string; pathname: string; body: unknown }>;
let programs: Array<{ requirementsFile: string; track?: string }>;
let cohort: { academicYear: number; semester: string } | null;
let programWarnings: unknown[];
/** Every what-if the screen asked Progress for, as the Programs it carried (#289). */
let previews: unknown[];
/** Files the real read finds missing and a what-if's read, made later, finds there. */
let unreadableInReal: string[];
let pins: Array<{ courseNumber: string; requirementId: string }>;
let ticked: boolean;
/** The Courses the tick names (#458). */
let tickCourses: string[];
let undoLabel: string;
/** While set, the Manual Requirement is inside another. */
let manualNested: boolean;
/** While set, a reissued file asks for credits under the id that was ticked. */
let manualReissued: boolean;
let version: number;
let refuseNextEdit: string | undefined;
/** While set, a read of Progress waits on it, so a test can look at the screen mid-re-read (#377). */
let heldRead: Promise<void> | undefined;
/** The reason the next read of Progress is refused with, rather than served. */
let refuseNextRead: string | undefined;
let stoppedEarly: boolean;
let onlyUnreadableFiles: boolean;
let canUndo: boolean;
/** While set, the server is not there: every request to the API fails as a fetch does (#406). */
let down: boolean;
/** While set, the next tick lands and is answered with no view (#414). */
let noViewNext: boolean;
let stateWarnings: unknown[];
/** While set, the `intro` Requirement has no name of its own, as a file may leave it (#462). */
let introUnnamed: boolean;
/** While set, both files are of one Program, as two Cohorts' files are. */
let sameNames: boolean;
/** While set, every Program's name, Track's name and file's name is far longer than a phone is wide (#498). */
let longNames: boolean;
/** The credits each Program's file asks for, in order; one with none is left out (#483). */
let degreeCredits: (number | undefined)[];
/** While set, the degree's total names this Pool and counts these credits (#489). */
let degreePool: object | undefined;
let totalCredits: { completed: number; projected: number };
/** While set, the file asks for one credit, and has a limit with nothing inside it to open to (#490). */
let limited: boolean;
/** The attempted Courses no Requirement takes, and where the student stands with each. */
let loose: [courseNumber: string, status: string][];
/** While set, the file has a Requirement of three Courses: one done, one not chosen, one planned. */
let nested: boolean;
/** While set, the Attempt of 89-110 was made under its old number. */
let renumbered: boolean;

const LONG = {
  he: "תוכנית לימודים מומצאת עם שם ארוך במיוחד שאינו נכנס ברוחב של טלפון, חד-חוגי מורחב",
  en: "An invented program with a name far too long to fit across a phone, extended single major",
};
const LONG_FILES = ["cs-2027", "an_invented_requirements_file_whose_name_has_nowhere_to_break_2027"].map((name) => ({
  name,
  status: "read",
  program: { id: name, name: LONG },
  cohorts: [],
  tracks: [{ id: "ai", name: LONG }],
  warnings: [],
}));

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** The Requirements Files the fake's Workspace holds; a Program naming any other is missing. */
const KNOWN_FILES = ["cs-2027", "math-2027"];

/**
 * What the fake's stand-in evaluation makes of the Pins and the tick it holds, for the Programs it
 * is asked about: the stored ones, or a what-if's. Under the AI Track the electives are met and an
 * AI core is added, still to do, so a switch has something to compare.
 */
function progressBody(of: typeof programs = programs, real = true): unknown {
  const pinnedToElectives = pins.some((pin) => pin.courseNumber === "89-110" && pin.requirementId === "electives");
  const evaluation = (status: string, courses: string[], extra: object = {}) => ({ status, courses, ...extra });
  const credits = { credits: { counted: 0, needed: 6 } };
  const manual = manualReissued
    ? {
        id: "hebrew",
        kind: "credits",
        name: { he: "הבעה עברית", en: "Hebrew expression" },
        completed: evaluation("missing", [], credits),
        projected: evaluation("missing", [], credits),
        children: [],
      }
    : {
        id: "hebrew",
        kind: "manual",
        name: { he: "הבעה עברית", en: "Hebrew expression" },
        text: { he: "עמידה בבחינת הבעה", en: "Pass the expression exam" },
        ticked,
        completed: evaluation(ticked ? "satisfied" : "missing", []),
        projected: evaluation(ticked ? "satisfied" : "missing", []),
        children: [],
      };
  const tree = (track: string | undefined) => [
    {
      id: "intro",
      kind: "course",
      name: { he: "מבוא", en: "Introduction" },
      completed: evaluation(pinnedToElectives ? "missing" : "satisfied", pinnedToElectives ? [] : ["89-110"]),
      projected: evaluation(pinnedToElectives ? "missing" : "satisfied", pinnedToElectives ? [] : ["89-110"]),
      children: [],
    },
    {
      id: "electives",
      kind: "credits",
      name: { he: "בחירה", en: "Electives" },
      completed:
        track === "ai"
          ? evaluation("satisfied", ["89-110"], { credits: { counted: 5, needed: 5 } })
          : evaluation(pinnedToElectives ? "partial" : "missing", pinnedToElectives ? ["89-110"] : [], {
              credits: { counted: pinnedToElectives ? 5 : 0, needed: 6 },
            }),
      projected: evaluation("satisfied", pinnedToElectives ? ["89-110", "89-320"] : ["89-320"], {
        credits: { counted: pinnedToElectives ? 8 : 6, needed: 6 },
      }),
      children: [],
    },
    ...(manualNested
      ? [
          {
            id: "skills",
            kind: "allOf",
            name: { he: "מיומנויות", en: "Skills" },
            completed: evaluation("missing", [], { met: { count: 0, needed: 1 } }),
            projected: evaluation("missing", [], { met: { count: 0, needed: 1 } }),
            children: [manual],
          },
        ]
      : [manual]),
    ...(nested
      ? [
          {
            id: "core",
            kind: "allOf",
            name: { he: "ליבה", en: "Core" },
            completed: evaluation("partial", ["89-201"], { met: { count: 1, needed: 3 } }),
            projected: evaluation("partial", ["89-201", "89-203"], { met: { count: 2, needed: 3 } }),
            children: [
              ["first", ["89-201"], ["89-201"]] as const,
              ["second", [], []] as const,
              ["third", [], ["89-203"]] as const,
            ].map(([id, completed, projected]) => ({
              id,
              kind: "course",
              completed: evaluation(completed.length > 0 ? "satisfied" : "missing", [...completed]),
              projected: evaluation(projected.length > 0 ? "satisfied" : "missing", [...projected]),
              children: [],
            })),
          },
        ]
      : []),
    ...(limited
      ? [
          {
            id: "one-credit",
            kind: "credits",
            name: { he: "סדנה", en: "Workshop" },
            completed: evaluation("missing", [], { credits: { counted: 0, needed: 1 } }),
            projected: evaluation("missing", [], { credits: { counted: 0, needed: 1 } }),
            children: [],
          },
          {
            id: "limit",
            kind: "cap",
            name: { he: "תקרה", en: "Limit" },
            completed: evaluation("satisfied", [], { capped: { counted: 0, max: 1, cut: 0 } }),
            projected: evaluation("satisfied", [], { capped: { counted: 0, max: 1, cut: 0 } }),
            children: [],
          },
        ]
      : []),
    ...(track === "ai"
      ? [
          {
            id: "ai-core",
            kind: "course",
            name: { he: "ליבת בינה", en: "AI core" },
            completed: evaluation("missing", []),
            projected: evaluation("missing", []),
            children: [],
          },
        ]
      : []),
  ];
  return {
    cohort,
    programs: of.map(({ requirementsFile, track }, index) => {
      const named = { requirementsFile, ...(track === undefined ? {} : { track }) };
      if (!KNOWN_FILES.includes(requirementsFile) || (real && unreadableInReal.includes(requirementsFile))) {
        return { ...named, status: "missing" };
      }
      return {
        ...named,
        status: "evaluated",
        program: { id: "cs", name: { he: "מדעי המחשב", en: "Computer Science" } },
        progress: {
          requirements: tree(track),
          status: { completed: "partial", projected: ticked ? "satisfied" : "partial" },
          totalCredits,
          ...(degreeCredits[index] === undefined ? {} : { degreeCredits: degreeCredits[index] }),
          ...(degreePool === undefined ? {} : { degreePool }),
          warnings: [{ kind: "course-unknown", courseNumber: "10-001" }],
        },
        pins,
        tickCourses: ticked && tickCourses.length > 0 ? [{ requirementId: "hebrew", courseNumbers: tickCourses }] : [],
        candidates: [
          { requirementIds: ["intro", "electives"], status: "passed", ...(renumbered ? { courseNumber: "89-109", countsAs: "89-110" } : { courseNumber: "89-110" }) },
          { courseNumber: "89-320", requirementIds: ["electives"], status: "planned" },
          ...loose.map(([courseNumber, status]) => ({ courseNumber, requirementIds: [], status })),
        ],
      };
    }),
    stoppedEarly,
    solverWarnings: [],
    programWarnings,
    // the fake's Pins are all in cs-2027, so Programs without it leave each reaching nothing
    pinWarnings: of.some((program) => program.requirementsFile === "cs-2027")
      ? []
      : pins.map((pin) => ({ kind: "pin-file-not-chosen", ...pin, requirementsFile: "cs-2027" })),
    programNames: [...new Set([...of, ...pins.map(() => ({ requirementsFile: "cs-2027" }))].map((p) => p.requirementsFile))]
      .filter((name) => KNOWN_FILES.includes(name))
      .map((requirementsFile) => ({
        requirementsFile,
        program: longNames
          ? { id: "cs", name: LONG }
          : requirementsFile === "math-2027" && !sameNames
            ? { id: "math", name: { he: "מתמטיקה", en: "Mathematics" } }
            : { id: "cs", name: { he: "מדעי המחשב", en: "Computer Science" } },
        requirements: [
          ...[...tree("ai"), ...(manualNested ? [manual] : [])].map(({ id, name }) => (id === "intro" && introUnnamed ? { id, course: "89-110" } : { id, name })),
        ],
      })),
    version: `v${version}`,
    warnings: stateWarnings,
  };
}

beforeEach(() => {
  sent = [];
  programs = [{ requirementsFile: "cs-2027" }];
  cohort = null;
  programWarnings = [];
  previews = [];
  unreadableInReal = [];
  pins = [];
  ticked = false;
  tickCourses = [];
  undoLabel = "pin-course";
  manualNested = false;
  manualReissued = false;
  version = 1;
  refuseNextEdit = undefined;
  heldRead = undefined;
  refuseNextRead = undefined;
  stoppedEarly = false;
  onlyUnreadableFiles = false;
  canUndo = false;
  down = false;
  noViewNext = false;
  stateWarnings = [];
  introUnnamed = false;
  sameNames = false;
  longNames = false;
  degreeCredits = [];
  degreePool = undefined;
  totalCredits = { completed: 5, projected: 11 };
  limited = false;
  loose = [["10-001", "passed"]];
  nested = false;
  renumbered = false;
  ROOT.lang = "en";
  ROOT.dir = "ltr";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const { pathname, searchParams } = new URL(url, location.href);
    if (!pathname.startsWith("/api/")) return realFetch(input as RequestInfo, init);
    if (down) throw new TypeError("Failed to fetch");
    const method = (input instanceof Request ? input.method : init?.method) ?? "GET";
    const text = input instanceof Request ? await input.clone().text() : init?.body;
    const body = typeof text === "string" && text !== "" ? (JSON.parse(text) as Record<string, unknown>) : undefined;
    sent.push({ method, pathname, body });

    if (pathname === "/api/history") return json({ canUndo, canRedo: false });
    if (pathname === "/api/history/undo") {
      canUndo = false;
      version += 1;
      return json({ label: undoLabel, at: 1, version: `v${version}`, canUndo: false, canRedo: true, warnings: [] });
    }
    if (pathname === "/api/progress" && searchParams.has("whatIf")) {
      const whatIf = JSON.parse(searchParams.get("whatIf")!) as typeof programs;
      previews.push(whatIf);
      return json(progressBody(whatIf, false));
    }
    if (pathname === "/api/progress") {
      if (heldRead !== undefined) await heldRead;
      if (refuseNextRead !== undefined) {
        const reason = refuseNextRead;
        refuseNextRead = undefined;
        return json({ reason, warnings: [] }, 409);
      }
      return json(progressBody());
    }
    if (pathname === "/api/courses") {
      return json({ courses: [{ courseNumber: "89-110", name: { he: "מבוא לחישוב", en: "Intro to Computing" } }] });
    }
    if (pathname === "/api/requirements" && onlyUnreadableFiles) {
      return json({ files: [{ name: "notes", status: "not-requirements", warnings: [{ kind: "file-unreadable" }] }] });
    }
    if (pathname === "/api/requirements") {
      return json({
        files: longNames ? LONG_FILES : [
          {
            name: "cs-2027",
            status: "read",
            program: { id: "cs", name: { he: "מדעי המחשב", en: "Computer Science" } },
            cohorts: [],
            tracks: [{ id: "ai", name: { he: "בינה מלאכותית", en: "AI" } }],
            warnings: [],
          },
          {
            name: "math-2027",
            status: "read",
            program: { id: "math", name: { he: "מתמטיקה", en: "Mathematics" } },
            cohorts: [],
            tracks: [],
            warnings: [],
          },
          { name: "notes", status: "not-requirements", warnings: [{ kind: "file-unreadable" }] },
        ],
      });
    }
    // #326's reason, which is not the claim that nothing was written: the fake makes the edit, as
    // the server did, and then cannot say the revision it wrote (#344)
    if (method !== "GET" && refuseNextEdit === "save-revision-unreadable" && pathname === "/api/progress/ticks") {
      refuseNextEdit = undefined;
      ticked = method === "POST";
      version += 1;
      return json({ reason: "save-revision-unreadable", warnings: [] }, 409);
    }
    if (method !== "GET" && refuseNextEdit !== undefined) {
      const reason = refuseNextEdit;
      refuseNextEdit = undefined;
      version += 1; // somebody else wrote the file
      // an answer nobody can read, which is not the claim that nothing was written
      if (reason === "unreadable-answer") return new Response("<html>", { status: 502 });
      return json({ reason, warnings: [] }, 409);
    }
    if (pathname === "/api/programs" && method === "PUT") {
      programs = body?.programs as typeof programs;
      programWarnings = [];
      version += 1;
      return json({ cohort, programs, programWarnings, version: `v${version}`, warnings: [] });
    }
    if (pathname === "/api/cohort" && method === "PUT") {
      cohort = body?.cohort as typeof cohort;
      version += 1;
      return json({ cohort, programs, programWarnings, version: `v${version}`, warnings: [] });
    }
    if (pathname === "/api/progress/pins") {
      const pin = { courseNumber: body?.courseNumber as string, requirementId: body?.requirementId as string };
      pins = pins.filter((held) => held.courseNumber !== pin.courseNumber);
      if (method === "POST") pins.push(pin);
      version += 1;
      return json(progressBody());
    }
    if (pathname === "/api/progress/ticks/courses") {
      tickCourses = body?.courseNumbers as string[];
      version += 1;
      return json(progressBody());
    }
    if (pathname === "/api/progress/ticks") {
      ticked = method === "POST";
      version += 1;
      if (noViewNext) {
        noViewNext = false;
        return json({ noView: true, version: `v${version}`, warnings: [] });
      }
      return json(progressBody());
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

async function mount(language: Language = "en", workspaceChanges = 0): Promise<HTMLElement> {
  if (host === undefined) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  root!.render(
    <AppShell
      screens={[PROGRESS_SCREEN]}
      language={language}
      onLanguage={() => {}}
      workspaceChanges={workspaceChanges}
    />,
  );
  return host;
}

const requirement = (mounted: HTMLElement, id: string): HTMLElement => {
  const found = mounted.querySelector<HTMLElement>(`[data-requirement="${id}"]`);
  if (found === null) throw new Error(`the screen has no Requirement ${id}`);
  return found;
};

/** Opens the row of a top-level Requirement, as a click on it does. */
async function openRow(mounted: HTMLElement, id: string): Promise<HTMLElement> {
  requirement(mounted, id).querySelector("summary")!.click();
  await vi.waitFor(() => expect(requirement(mounted, id).hasAttribute("open")).toBe(true));
  return requirement(mounted, id);
}

const panel = (mounted: HTMLElement): HTMLElement | null => mounted.querySelector<HTMLElement>("[data-change-panel]");

/** Opens "Change", which holds the Programs, the Cohort and the what-if. */
async function openChange(mounted: HTMLElement): Promise<HTMLElement> {
  mounted.querySelector<HTMLButtonElement>("button[data-change]")!.click();
  return vi.waitFor(() => {
    const opened = panel(mounted);
    if (opened === null) throw new Error("Change did not open");
    return opened;
  });
}

async function served(mounted: HTMLElement): Promise<void> {
  await vi.waitFor(() => requirement(mounted, "intro"));
}

/** A name as a sentence holds it: isolated from the direction around it. */
const isolated = (name: string): string => `\u2068${name}\u2069`;

const lastSent = (pathname: string) => [...sent].reverse().find((request) => request.pathname === pathname);

/** The Requirements in a section, by id, in the order drawn. */
const inSection = (mounted: HTMLElement, section: string): (string | undefined)[] =>
  [...mounted.querySelectorAll<HTMLElement>(`[data-section="${section}"] details[data-requirement]`)].map(
    (row) => row.dataset.requirement,
  );

const sections = (mounted: HTMLElement): (string | undefined)[] =>
  [...mounted.querySelectorAll<HTMLElement>("[data-section]")].map((section) => section.dataset.section);

/** The line under the credits: what the Plan adds, and what is left when the file gives a total. */
const ahead = (language: Language, planned: number, left?: number): string =>
  [
    t(language, "progressPlannedMore", { planned }),
    left === undefined ? t(language, "progressNoTotal") : t(language, "progressLeftMore", { left }),
  ].join(" ");

it("says the credits first, then the Requirements by where they stand, then the Courses that count toward none", async () => {
  degreeCredits = [20];
  const mounted = await mount();
  await served(mounted);

  expect(mounted.querySelector("h1 [data-credits]")!.textContent).toBe(t("en", "progressDone", { done: 5, total: 20 }));
  expect(mounted.querySelector("[data-credits-ahead]")!.textContent).toBe(ahead("en", 6, 9));
  expect(sections(mounted)).toEqual(["missing", "planned", "done", "nowhere"]);
  expect(inSection(mounted, "missing")).toEqual(["hebrew"]);
  expect(inSection(mounted, "planned")).toEqual(["electives"]);
  expect(inSection(mounted, "done")).toEqual(["intro"]);
  const nowhere = mounted.querySelector<HTMLElement>('[data-section="nowhere"]')!;
  expect(nowhere.textContent).toContain(t("en", "progressNowhere"));
  expect([...nowhere.querySelectorAll<HTMLElement>("[data-course]")].map((one) => one.dataset.course)).toEqual(["10-001"]);
  expect(mounted.querySelector("[data-chosen]")!.textContent).toContain("Computer Science");
});

/** The two parts of a Program's bar, as shares of it. */
const shares = (program: Element): string[] =>
  [...program.querySelectorAll<HTMLElement>("[data-credits-bar] i")].map((part) => part.style.width);

it("draws one bar per Program of a double major, never one for both, and none for a Program with no total", async () => {
  programs = [{ requirementsFile: "cs-2027" }, { requirementsFile: "math-2027" }];
  degreeCredits = [20, 50];
  const mounted = await mount();
  await served(mounted);
  const drawn = () => [...mounted.querySelectorAll("[data-program]")];
  expect(drawn().map((program) => program.getAttribute("data-program"))).toEqual(["cs-2027", "math-2027"]);
  expect(drawn().map(shares)).toEqual([
    ["25%", "30%"],
    ["10%", "12%"],
  ]);
  // done and planned read apart, and the bar has a height and a width to be seen in
  const [done, planned] = [...drawn()[0]!.querySelectorAll("[data-credits-bar] i")];
  expect(getComputedStyle(done!).backgroundColor).not.toBe(getComputedStyle(planned!).backgroundColor);
  expect(done!.getBoundingClientRect().height).toBeGreaterThan(5);
  expect(done!.getBoundingClientRect().width).toBeGreaterThan(20);

  degreeCredits = [20, undefined];
  await mount("en", 1);
  await vi.waitFor(() => expect(mounted.querySelectorAll("[data-credits-bar]")).toHaveLength(1));
  const math = drawn()[1]!;
  expect(math.querySelector("[data-credits-bar]")).toBeNull();
  expect(math.querySelector("[data-credits]")!.textContent).toBe(t("en", "progressDoneNoTotal", { done: 5 }));
  expect(math.querySelector("[data-credits-ahead]")!.textContent).toBe(ahead("en", 6));
});

it.each([
  ["en", "Department courses"],
  ["he", "קורסי המחלקה"],
] as const)("draws the bar from the Pool the degree's total names, and says which Courses those are, in %s", async (language, said) => {
  degreeCredits = [20];
  degreePool = {
    id: "department",
    name: { he: "קורסי המחלקה", en: "Department courses" },
    credits: { completed: 4, projected: 9 },
  };
  const mounted = await mount(language);
  await served(mounted);

  // every Course together is 5 done and 6 planned, which nothing here says
  expect(mounted.querySelector("[data-credits]")!.textContent).toBe(t(language, "progressDone", { done: 4, total: 20 }));
  expect(shares(mounted)).toEqual(["20%", "25%"]);
  expect(mounted.querySelector("[data-credits-pool]")!.textContent!.trim()).toBe(
    t(language, "progressCreditsPool", { pool: isolated(said) }),
  );
});

it("opens a Requirement to what is inside it, in the file's order, with what is left said", async () => {
  nested = true;
  const mounted = await mount();
  await served(mounted);
  const core = requirement(mounted, "core");
  expect(core.querySelector("[data-standing-said]")!.textContent).toBe(t("en", "progressLeftCoursesOne", { left: 1 }));
  const child = core.querySelector<HTMLElement>('[data-requirement="first"]')!;
  expect(child.checkVisibility()).toBe(false);

  await openRow(mounted, "core");

  expect(child.checkVisibility()).toBe(true);
  // by the file, and not by where each stands
  expect([...core.querySelectorAll<HTMLElement>("[data-requirement]")].map((one) => [one.dataset.requirement, one.dataset.standing])).toEqual([
    ["first", "done"],
    ["second", "missing"],
    ["third", "planned"],
  ]);
  expect(core.querySelector("[data-numbers]")!.textContent).toBe(
    t("en", "progressMorePlanned", { said: t("en", "progressMet", { count: 1, needed: 3 }), planned: 1 }),
  );
  expect(child.textContent).toContain(t("en", "progressCourseDone"));
  expect(core.querySelector('[data-requirement="third"]')!.textContent).toContain(t("en", "progressCoursePlanned"));
});

it.each(["en", "he"] as const)("says in words whether a Course no Requirement counts was failed, passed or is planned, in %s", async (language) => {
  loose = [
    ["10-001", "failed"],
    ["10-002", "passed"],
    ["10-003", "planned"],
  ];
  const mounted = await mount(language);
  await served(mounted);
  const nowhere = mounted.querySelector('[data-section="nowhere"]')!;
  nowhere.querySelector("summary")!.click();

  const rows = () => [...nowhere.querySelectorAll<HTMLElement>("[data-course]")];
  await vi.waitFor(() => expect(rows().every((row) => row.checkVisibility())).toBe(true));
  // `innerText` is what is drawn, and none of it is hidden from a screen reader
  expect(rows().map((row) => row.innerText.split("\n").at(-1))).toEqual([
    t(language, "planStatusFailed"),
    t(language, "planStatusPassed"),
    t(language, "planStatusPlanned"),
  ]);
  expect(nowhere.querySelector("[data-course] [aria-hidden]")).toBeNull();
});

/** Which way the mark points: the tip of its chevron, from the middle of what is drawn. */
function pointing(row: HTMLElement): "left" | "right" | "down" | "up" {
  const path = row.querySelector<SVGPathElement>("[data-opens] path")!;
  const at = (length: number) => path.getPointAtLength(length).matrixTransform(path.getScreenCTM()!);
  const [start, tip] = [at(0), at(path.getTotalLength() / 2)];
  const end = at(path.getTotalLength());
  const [across, down] = [tip.x - (start.x + end.x) / 2, tip.y - (start.y + end.y) / 2];
  if (Math.abs(across) > Math.abs(down)) return across > 0 ? "right" : "left";
  return down > 0 ? "down" : "up";
}

it.each([
  ["en", "right"],
  ["he", "left"],
] as const)("marks a row that opens, and follows it open and closed, in %s", async (language, closed) => {
  limited = true;
  const mounted = await mount(language);
  await served(mounted);
  const intro = requirement(mounted, "intro");
  expect(pointing(intro)).toBe(closed);

  await openRow(mounted, "intro");
  await vi.waitFor(() => expect(pointing(intro)).toBe("down"));

  intro.querySelector("summary")!.click();
  await vi.waitFor(() => expect(pointing(intro)).toBe(closed));
  expect(mounted.querySelector('[data-section="nowhere"] [data-opens]')).not.toBeNull();

  // a limit has nothing inside it, so it neither opens nor says it does
  const limit = requirement(mounted, "limit");
  expect(limit.textContent).toContain(t(language, "progressCappedOne", { counted: 0 }));
  expect(limit.querySelector("[data-opens]")).toBeNull();
  expect(limit.closest("details")).toBeNull();
});

it.each(["en", "he"] as const)("words one credit as one, in %s", async (language) => {
  totalCredits = { completed: 1, projected: 2 };
  limited = true;
  const mounted = await mount(language);
  await served(mounted);
  const said = (what: string) => mounted.querySelector(`[data-credits${what}]`)!.textContent;
  expect(said("")).toBe(t(language, "progressDoneNoTotalOne"));
  const oneCredit = await openRow(mounted, "one-credit");
  expect(oneCredit.querySelector("[data-numbers]")!.textContent).toBe(t(language, "progressCreditsOfOne", { counted: 0 }));
  expect(said("-ahead")).toBe(`${t(language, "progressPlannedMoreOne")} ${t(language, "progressNoTotal")}`);

  degreeCredits = [3];
  await mount(language, 1);
  await vi.waitFor(() => expect(said("-ahead")).toBe(`${t(language, "progressPlannedMoreOne")} ${t(language, "progressLeftMoreOne")}`));
});

it("pins a Course to another Requirement it can count toward, and marks it pinned", async () => {
  const mounted = await mount();
  await served(mounted);
  const select = mounted.querySelector<HTMLSelectElement>('select[data-pin-course="89-110"]')!;
  // only what the engine said the Course can count toward is offered, plus "decided for you"
  expect([...select.options].map((option) => option.value)).toEqual(["", "intro", "electives"]);

  select.value = "electives";
  select.dispatchEvent(new Event("change", { bubbles: true }));

  await vi.waitFor(() => {
    const pin = requirement(mounted, "electives").querySelector('[data-course="89-110"] select');
    if (pin?.getAttribute("data-pinned") !== "true") throw new Error("the Pin was not drawn");
  });
  expect(lastSent("/api/progress/pins")).toEqual({
    method: "POST",
    pathname: "/api/progress/pins",
    body: { courseNumber: "89-110", requirementsFile: "cs-2027", requirementId: "electives", basedOn: "v1" },
  });
  expect(mounted.querySelector<HTMLSelectElement>('select[data-pin-course="89-110"]')!.value).toBe("electives");
  // a Course with one place to count in and no Pin has nothing to decide
  expect(mounted.querySelector('select[data-pin-course="89-320"]')).toBeNull();
});

it("ticks a Manual Requirement, showing its own text, and unticks it", async () => {
  const mounted = await mount();
  await served(mounted);
  expect(requirement(mounted, "hebrew").textContent).toContain("Pass the expression exam");
  const box = (): HTMLInputElement => mounted.querySelector<HTMLInputElement>('input[data-tick="hebrew"]')!;

  box().click();
  await vi.waitFor(() => {
    if (!box().checked || requirement(mounted, "hebrew").dataset.standing !== "done") {
      throw new Error("the tick was not drawn");
    }
  });
  expect(lastSent("/api/progress/ticks")).toMatchObject({
    method: "POST",
    body: { requirementsFile: "cs-2027", requirementId: "hebrew", basedOn: "v1" },
  });

  box().click();
  await vi.waitFor(() => {
    if (box().checked) throw new Error("the untick was not drawn");
  });
  expect(lastSent("/api/progress/ticks")).toMatchObject({ method: "DELETE", body: { basedOn: "v2" } });
});

/* #458: the Courses a ticked Manual Requirement rests on. */

const TICK_COURSES = "/api/progress/ticks/courses";
const namedOn = (row: HTMLElement): (string | undefined)[] =>
  [...row.querySelectorAll<HTMLElement>("[data-tick-course]")].map((one) => one.dataset.tickCourse);
const adder = (row: HTMLElement): HTMLSelectElement | null => row.querySelector("select[data-tick-course-add]");
const saidOn = (row: HTMLElement): string => row.querySelector("[data-standing-said]")!.textContent!;

it("names, changes and clears the Courses of a tick, one save each, and keeps them over a reload", async () => {
  const mounted = await mount();
  await served(mounted);
  const row = () => requirement(mounted, "hebrew");
  await openRow(mounted, "hebrew");
  // nothing to name them on until it is ticked
  expect(adder(row())).toBeNull();
  row().querySelector<HTMLInputElement>('input[data-tick="hebrew"]')!.click();
  await vi.waitFor(() => expect(adder(row())?.disabled).toBe(false));
  expect(saidOn(row())).toBe(t("en", "progressManualTicked"));
  // every Course with an Attempt, and no other
  expect([...adder(row())!.options].map((option) => option.value)).toEqual(["", "89-110", "89-320", "10-001"]);

  adder(row())!.focus();
  await userEvent.selectOptions(adder(row())!, "89-110");
  await vi.waitFor(() => expect(namedOn(row())).toEqual(["89-110"]));
  expect(row().querySelector("[data-tick-course]")!.textContent).toContain("Intro to Computing");
  await vi.waitFor(() => expect(document.activeElement).toBe(adder(row())));
  await userEvent.selectOptions(adder(row())!, "10-001");
  await vi.waitFor(() => expect(namedOn(row())).toEqual(["89-110", "10-001"]));
  expect(saidOn(row())).toBe(t("en", "progressManualTickedWith", { courses: "89-110, 10-001" }));
  expect([...adder(row())!.options].map((option) => option.value)).toEqual(["", "89-320"]);
  expect(sent.filter((request) => request.pathname === TICK_COURSES).map((request) => request.body)).toEqual([
    { requirementsFile: "cs-2027", requirementId: "hebrew", courseNumbers: ["89-110"], basedOn: "v2" },
    { requirementsFile: "cs-2027", requirementId: "hebrew", courseNumbers: ["89-110", "10-001"], basedOn: "v3" },
  ]);

  root!.unmount();
  host!.remove();
  host = undefined;
  const again = await mount();
  await served(again);
  expect(saidOn(requirement(again, "hebrew"))).toBe(t("en", "progressManualTickedWith", { courses: "89-110, 10-001" }));
  await openRow(again, "hebrew");

  const remove = (course: string) =>
    requirement(again, "hebrew").querySelector<HTMLButtonElement>(`[data-tick-course="${course}"] button`);
  // as a key press finds it
  remove("89-110")!.focus();
  remove("89-110")!.click();
  await vi.waitFor(() => expect(namedOn(requirement(again, "hebrew"))).toEqual(["10-001"]));
  await vi.waitFor(() => expect(remove("10-001")!.disabled).toBe(false));
  // the button pressed is gone, and the focus is on the row it was in
  expect(document.activeElement).toBe(requirement(again, "hebrew").querySelector("summary"));
  remove("10-001")!.click();
  await vi.waitFor(() => expect(saidOn(requirement(again, "hebrew"))).toBe(t("en", "progressManualTicked")));
  expect(lastSent(TICK_COURSES)!.body).toMatchObject({ courseNumbers: [] });
});

it("shows a named Course with no Attempt, and only shows the Courses in a what-if", async () => {
  ticked = true;
  tickCourses = ["89-999", "89-110"];
  const mounted = await mount();
  await served(mounted);
  const row = await openRow(mounted, "hebrew");
  expect(namedOn(row)).toEqual(["89-999", "89-110"]);
  expect([...adder(row)!.options].map((option) => option.value)).toEqual(["", "89-320", "10-001"]);

  choose((await startWhatIf(mounted)).querySelector<HTMLSelectElement>('select[data-program-track="0"]')!, "ai");
  const tried = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLElement>('[data-what-if-view] [data-requirement="hebrew"]');
    if (found === null) throw new Error("no what-if yet");
    return found;
  });
  expect(namedOn(tried)).toEqual(["89-999", "89-110"]);
  expect(tried.querySelectorAll("button, select, input")).toHaveLength(0);
});

it("names Courses on a ticked Requirement inside another", async () => {
  ticked = true;
  tickCourses = ["89-110"];
  manualNested = true;
  const mounted = await mount();
  await served(mounted);
  const row = await openRow(mounted, "skills");
  expect(namedOn(row)).toEqual(["89-110"]);
  expect(row.querySelector("[data-tick-course] button")!.getAttribute("aria-label")).toBe(
    t("en", "progressTickCourseRemove", {
      course: isolated("89-110 Intro to Computing"),
      requirement: isolated("Hebrew expression"),
    }),
  );

  await userEvent.selectOptions(adder(row)!, "89-320");
  await vi.waitFor(() => expect(namedOn(row)).toEqual(["89-110", "89-320"]));
});

it("says what is left of a Requirement a reissued file no longer lets the student tick", async () => {
  ticked = true;
  tickCourses = ["89-110"];
  manualReissued = true;
  const mounted = await mount();
  await served(mounted);
  expect(saidOn(requirement(mounted, "hebrew"))).toBe(t("en", "progressLeftCredits", { left: 6 }));
});

it("says a tick's Courses in Hebrew, and names the edit an undo took back", async () => {
  ticked = true;
  tickCourses = ["89-110", "89-320"];
  canUndo = true;
  undoLabel = "name-tick-courses";
  const mounted = await mount("he");
  await served(mounted);
  const row = await openRow(mounted, "hebrew");
  expect(saidOn(row)).toBe("סומן: 89-110, 89-320");
  expect(row.querySelector("[data-tick-course]")!.textContent).toContain("מבוא לחישוב");
  expect(adder(row)!.options[0]!.textContent).toBe("איזה קורס?");

  const undo = await vi.waitFor(() => {
    const button = mounted.querySelector<HTMLButtonElement>('button[data-history="undo"]');
    if (button === null || button.disabled) throw new Error("undo is not offered");
    return button;
  });
  undo.click();
  await vi.waitFor(() =>
    expect([...mounted.querySelectorAll('[role="status"]')].map((one) => one.textContent).join(" ")).toContain(
      "שינוי הקורסים של דרישה מסומנת",
    ),
  );
});

it("says when no Program is chosen, and lets the student choose one", async () => {
  programs = [];
  const mounted = await mount();

  await vi.waitFor(() => {
    if (!(mounted.textContent ?? "").includes(t("en", "progressNoProgram"))) throw new Error("not said");
  });
  const file = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLSelectElement>('select[data-choose="file"]');
    if (found === null) throw new Error("no Program to choose from");
    return found;
  });
  // a file that is not a Requirements File is not offered as a Program
  expect([...file.options].map((option) => option.value)).toEqual(["", "cs-2027", "math-2027"]);
  file.value = "cs-2027";
  file.dispatchEvent(new Event("change", { bubbles: true }));
  const track = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLSelectElement>('select[data-choose="track"]');
    if (found === null) throw new Error("no Track to choose from");
    return found;
  });
  track.value = "ai";
  track.dispatchEvent(new Event("change", { bubbles: true }));
  mounted.querySelector<HTMLButtonElement>('button[data-choose="submit"]')!.click();

  await served(mounted);
  expect(lastSent("/api/programs")).toEqual({
    method: "PUT",
    pathname: "/api/programs",
    body: { programs: [{ requirementsFile: "cs-2027", track: "ai" }], basedOn: "v1" },
  });
});

it("shows both Programs of a double major", async () => {
  programs = [{ requirementsFile: "cs-2027" }, { requirementsFile: "math-2027" }];
  const mounted = await mount();
  await served(mounted);

  expect(mounted.querySelectorAll("[data-program]")).toHaveLength(2);
  // each under its own name, and a Course the other Program could take can be pinned in either
  expect(mounted.querySelector('[data-program="math-2027"]')!.textContent).toContain("Mathematics");
  expect(mounted.querySelectorAll('select[data-pin-course="89-320"]')).toHaveLength(2);
});

it("shows the Warnings and a solver that stopped early, and blocks nothing", async () => {
  stoppedEarly = true;
  const mounted = await mount();
  await served(mounted);

  expect(mounted.textContent).toContain(t("en", "progressWarnCourseUnknown", { course: "10-001" }));
  expect(mounted.querySelector('[role="status"]')?.textContent).toContain(t("en", "progressStoppedEarly"));
  expect(mounted.querySelector<HTMLInputElement>('input[data-tick="hebrew"]')!.disabled).toBe(false);
});

it("says a Pin was refused over a stale view, and reads the screen again", async () => {
  const mounted = await mount();
  await served(mounted);
  refuseNextEdit = "state-file-changed";
  const reads = sent.filter((request) => request.pathname === "/api/progress").length;

  mounted.querySelector<HTMLInputElement>('input[data-tick="hebrew"]')!.click();

  await vi.waitFor(() => {
    if (!(mounted.querySelector('[role="status"]')?.textContent ?? "").includes(t("en", "progressStale"))) {
      throw new Error("the refusal was not said");
    }
  });
  await vi.waitFor(() => {
    if (sent.filter((request) => request.pathname === "/api/progress").length <= reads) {
      throw new Error("the screen did not read again");
    }
  });
});

/**
 * #344: a save whose revision could not be read may have landed (#326), so the screen says so and
 * reads the file again, as the Timetable does — rather than keeping a view that may be stale and a
 * revision the next edit would be refused on. The fake lands the tick, so the re-read is what
 * draws it: the box turning checked is the visible change this waits on.
 */
it("reads the screen again when a tick may have been saved and its revision could not be read", async () => {
  const mounted = await mount();
  await served(mounted);
  refuseNextEdit = "save-revision-unreadable";
  const box = (): HTMLInputElement => mounted.querySelector<HTMLInputElement>('input[data-tick="hebrew"]')!;
  expect(box().checked).toBe(false);

  box().click();

  await vi.waitFor(() => {
    if (!(mounted.querySelector('[role="status"]')?.textContent ?? "").includes(t("en", "saveUnconfirmed"))) {
      throw new Error("the sentence was not said");
    }
  });
  await vi.waitFor(() => {
    if (!box().checked || requirement(mounted, "hebrew").dataset.standing !== "done") {
      throw new Error("the screen did not read the landed tick again");
    }
  });
  // and the next edit is based on the revision the re-read brought, not the spent one
  box().click();
  await vi.waitFor(() => {
    if (box().checked) throw new Error("the untick was not drawn");
  });
  expect(lastSent("/api/progress/ticks")).toMatchObject({ method: "DELETE", body: { basedOn: "v2" } });
});

/** Holds every read of Progress until the function it hands back is called. */
function holdReads(): () => void {
  let release!: () => void;
  heldRead = new Promise((resolve) => (release = resolve));
  return () => {
    heldRead = undefined;
    release();
  };
}

const said = (mounted: HTMLElement): string =>
  [...mounted.querySelectorAll('[role="status"]')].map((region) => region.textContent).join(" ");
const realReads = () => sent.filter((request) => request.pathname === "/api/progress").length;

/**
 * #377: an answer that says the file moved, or may have, spends the revision on screen. Until the
 * re-read it starts is drawn the controls stay disabled, as while an edit is in flight, so nothing
 * is sent on it; the next edit is based on the revision the re-read brought.
 */
it.each([
  { reason: "state-file-changed", sentence: "progressStale" },
  { reason: "save-revision-unreadable", sentence: "saveUnconfirmed" },
  { reason: "unreadable-answer", sentence: "progressAnswerUnreadable" },
] as const)("sends nothing on a spent revision after $reason, until the re-read is drawn", async ({ reason, sentence }) => {
  const mounted = await mount();
  await served(mounted);
  refuseNextEdit = reason;
  const box = (): HTMLInputElement => mounted.querySelector<HTMLInputElement>('input[data-tick="hebrew"]')!;
  const release = holdReads();
  const reads = realReads();

  box().click();

  await vi.waitFor(() => {
    if (!said(mounted).includes(t("en", sentence))) throw new Error("the answer was not said");
  });
  await vi.waitFor(() => {
    if (realReads() <= reads) throw new Error("the screen did not read again");
  });
  // the re-read is in flight: the revision on screen is spent, and every control waits for it
  expect(box().disabled).toBe(true);
  const edits = sent.filter((request) => request.method !== "GET").length;
  box().click();
  expect(sent.filter((request) => request.method !== "GET")).toHaveLength(edits);

  release();
  await vi.waitFor(() => {
    if (box().disabled) throw new Error("the controls were not released");
  });
  const was = box().checked;
  box().click();
  await vi.waitFor(() => {
    if (box().checked === was) throw new Error("the edit was not drawn");
  });
  expect(lastSent("/api/progress/ticks")).toMatchObject({ body: { basedOn: "v2" } });
});

it("releases the controls when the re-read after a spent revision is not served", async () => {
  const mounted = await mount();
  await served(mounted);
  refuseNextEdit = "state-file-changed";
  refuseNextRead = "state-file-unreadable";
  const box = (): HTMLInputElement | null => mounted.querySelector<HTMLInputElement>('input[data-tick="hebrew"]');
  const release = holdReads();

  box()!.click();
  await vi.waitFor(() => {
    if (!said(mounted).includes(t("en", "progressStale"))) throw new Error("the refusal was not said");
  });
  release();
  await vi.waitFor(() => {
    if (!said(mounted).includes(t("en", "progressFileUnreadable"))) throw new Error("the re-read was not drawn");
  });

  // the next read is served, and is edited on as soon as it is drawn
  await mount("en", 1);
  await served(mounted);
  expect(box()!.disabled).toBe(false);
  box()!.click();
  await vi.waitFor(() => {
    if (!box()!.checked) throw new Error("the edit was not drawn");
  });
  expect(lastSent("/api/progress/ticks")).toMatchObject({ method: "POST", body: { basedOn: "v2" } });
});

it("opens a Requirement and pins from the keyboard, and keeps the place after the save", async () => {
  const mounted = await mount();
  await served(mounted);
  const summary = requirement(mounted, "hebrew").querySelector("summary")!;
  summary.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(requirement(mounted, "hebrew").hasAttribute("open")).toBe(true));
  await userEvent.tab();
  const box = () => mounted.querySelector<HTMLInputElement>('input[data-tick="hebrew"]')!;
  expect(document.activeElement).toBe(box());

  await userEvent.keyboard(" ");

  // ticked, it is in another section, still open and still under the focus
  await vi.waitFor(() => expect(inSection(mounted, "done")).toContain("hebrew"));
  await vi.waitFor(() => expect(document.activeElement).toBe(box()));
  expect(box().checkVisibility()).toBe(true);
});

it("puts the focus on the row a Course was pinned away from", async () => {
  const mounted = await mount();
  await served(mounted);
  await openRow(mounted, "intro");
  const select = mounted.querySelector<HTMLSelectElement>('select[data-pin-course="89-110"]')!;
  select.focus();

  choose(select, "electives");

  await vi.waitFor(() => expect(requirement(mounted, "electives").querySelector('[data-course="89-110"]')).not.toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(requirement(mounted, "intro").querySelector("summary")));
});

it("speaks Hebrew right to left, with the Requirement names from the file in Hebrew", async () => {
  degreeCredits = [20];
  const mounted = await mount("he");
  await served(mounted);

  expect(mounted.firstElementChild?.getAttribute("dir")).toBe("rtl");
  expect(requirement(mounted, "intro").textContent).toContain("מבוא");
  expect(mounted.querySelector('[data-section="done"]')!.textContent).toContain(t("he", "progressAllDone"));
  expect(mounted.textContent).toContain("מדעי המחשב");
  // the bar fills from the start, which is the right in Hebrew
  const [done, planned] = [...mounted.querySelectorAll("[data-credits-bar] i")];
  expect(done!.getBoundingClientRect().left).toBeGreaterThan(planned!.getBoundingClientRect().left);
});

it("reads Progress again when the Workspace changes, from another tab or an editor", async () => {
  const mounted = await mount();
  await served(mounted);
  const reads = sent.filter((request) => request.pathname === "/api/progress").length;
  ticked = true; // what another tab saved

  await mount("en", 1);

  await vi.waitFor(() => {
    if (requirement(mounted, "hebrew").dataset.standing !== "done") throw new Error("not read again");
  });
  expect(sent.filter((request) => request.pathname === "/api/progress").length).toBe(reads + 1);
});

it("says there is nothing to choose a Program from when no file in the folder is a Requirements File", async () => {
  programs = [];
  onlyUnreadableFiles = true;
  const mounted = await mount();

  await vi.waitFor(() => {
    if (!(mounted.textContent ?? "").includes(t("en", "progressNoRequirementsFiles"))) {
      throw new Error("the empty folder was not said");
    }
  });
  expect(mounted.querySelector('select[data-choose="file"]')).toBeNull();
  // and leads to where one is imported (#464), until there is one
  expect(mounted.querySelector("a[data-workspace-link]")?.textContent).toBe(t("en", "openWorkspaceScreen"));

  onlyUnreadableFiles = false;
  await mount("en", 1);
  await vi.waitFor(() => {
    if (mounted.querySelector('select[data-choose="file"]') === null) throw new Error("no file was offered");
  });
  expect(mounted.querySelector("a[data-workspace-link]")).toBeNull();
});

it("offers undo on the Progress screen, based on the revision it shows, and reads again after it", async () => {
  canUndo = true;
  const mounted = await mount();
  await served(mounted);
  const reads = sent.filter((request) => request.pathname === "/api/progress").length;

  const undo = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLButtonElement>('button[data-history="undo"]');
    if (found === null || found.disabled) throw new Error("undo was never offered");
    return found;
  });
  undo.click();

  await vi.waitFor(() => {
    if (sent.filter((request) => request.pathname === "/api/progress").length <= reads) {
      throw new Error("the screen did not read again after the undo");
    }
  });
  expect(lastSent("/api/history/undo")?.body).toEqual({ basedOn: "v1" });
  expect(mounted.querySelector('[role="status"]')?.textContent).toContain(
    t("en", "undoneEdit", { edit: t("en", "editPinCourse") }),
  );
});

it("puts the Pin back in the solver's hands when \"decided for you\" is chosen", async () => {
  pins = [{ courseNumber: "89-110", requirementId: "electives" }];
  const mounted = await mount();
  await served(mounted);
  const select = mounted.querySelector<HTMLSelectElement>('select[data-pin-course="89-110"]')!;
  expect(select.value).toBe("electives");

  select.value = "";
  select.dispatchEvent(new Event("change", { bubbles: true }));

  await vi.waitFor(() => {
    if (mounted.querySelector("select[data-pinned]") !== null) throw new Error("still pinned");
  });
  expect(requirement(mounted, "intro").textContent).toContain("89-110");
  expect(lastSent("/api/progress/pins")).toMatchObject({
    method: "DELETE",
    body: { courseNumber: "89-110", requirementsFile: "cs-2027", requirementId: "electives" },
  });
});

it("shows what reading the saved file had to leave out", async () => {
  stateWarnings = [
    { kind: "entry-dropped", at: "pins[0]", field: "requirementId" },
    { kind: "cohort-unreadable", field: "semester" },
  ];
  const mounted = await mount();
  await served(mounted);

  expect(mounted.textContent).toContain(t("en", "progressWarnEntryDropped", { at: "pins[0]" }));
  expect(mounted.textContent).toContain(t("en", "progressWarnCohortUnreadable"));
});

it("offers a Requirements File dropped into the folder while the chooser is open", async () => {
  programs = [];
  onlyUnreadableFiles = true;
  const mounted = await mount();
  await vi.waitFor(() => {
    if (!(mounted.textContent ?? "").includes(t("en", "progressNoRequirementsFiles"))) throw new Error("not said");
  });

  onlyUnreadableFiles = false; // a file arrived, and the watcher moved the change count
  await mount("en", 1);

  await vi.waitFor(() => {
    if (mounted.querySelector('select[data-choose="file"]') === null) throw new Error("the new file was not offered");
  });
});

/* #331: the student's Programs and Cohort, changed from the screen. */

function choose(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

const found = <T extends Element>(mounted: HTMLElement, selector: string): Promise<T> =>
  vi.waitFor(() => {
    const element = mounted.querySelector<T>(selector);
    if (element === null) throw new Error(`nothing matches ${selector}`);
    return element;
  });

/** Waits for the screen to show a read made after the save it just sent, the revision moved on. */
async function readAfter(pathname: string): Promise<void> {
  await vi.waitFor(() => {
    const saved = sent.findLastIndex((request) => request.pathname === pathname);
    const read = sent.findLastIndex((request) => request.pathname === "/api/progress");
    if (saved < 0 || read < saved) throw new Error(`Progress was not read after ${pathname}`);
  });
}

it("changes a Program's Track, sending the whole list to the Programs route", async () => {
  const mounted = await mount();
  await served(mounted);
  await openChange(mounted);
  const track = await found<HTMLSelectElement>(mounted, 'select[data-program-track="0"]');
  expect([...track.options].map((option) => option.value)).toEqual(["", "ai"]);

  choose(track, "ai");

  await readAfter("/api/programs");
  expect(lastSent("/api/programs")).toEqual({
    method: "PUT",
    pathname: "/api/programs",
    body: { programs: [{ requirementsFile: "cs-2027", track: "ai" }], basedOn: "v1" },
  });
  await vi.waitFor(() => {
    if (mounted.querySelector<HTMLSelectElement>('select[data-program-track="0"]')?.value !== "ai") {
      throw new Error("the new Track was not drawn");
    }
  });
});

it("changes a Program's file, and the Track of the old file goes with it", async () => {
  programs = [{ requirementsFile: "cs-2027", track: "ai" }];
  const mounted = await mount();
  await served(mounted);
  await openChange(mounted);
  const file = await found<HTMLSelectElement>(mounted, 'select[data-program-file="0"]');
  expect(file.value).toBe("cs-2027");
  // only Requirements Files this build could read are offered
  expect([...file.options].map((option) => option.value)).toEqual(["cs-2027", "math-2027"]);

  choose(file, "math-2027");

  await readAfter("/api/programs");
  expect(lastSent("/api/programs")?.body).toEqual({
    programs: [{ requirementsFile: "math-2027" }],
    basedOn: "v1",
  });
});

it("adds a double major's second Program, and removes it", async () => {
  const mounted = await mount();
  await served(mounted);
  await openChange(mounted);

  choose(await found<HTMLSelectElement>(mounted, "select[data-program-add]"), "math-2027");
  (await found<HTMLButtonElement>(mounted, "button[data-program-add-submit]")).click();

  await readAfter("/api/programs");
  expect(lastSent("/api/programs")?.body).toEqual({
    programs: [{ requirementsFile: "cs-2027" }, { requirementsFile: "math-2027" }],
    basedOn: "v1",
  });
  const removeSecond = await found<HTMLButtonElement>(mounted, 'button[data-program-remove="1"]');
  // a double major is two Programs: there is no third to add
  expect(mounted.querySelector("select[data-program-add]")).toBeNull();

  await vi.waitFor(() => {
    if (removeSecond.disabled) throw new Error("still sending");
  });
  removeSecond.click();

  await vi.waitFor(() => {
    if ((lastSent("/api/programs")?.body as { basedOn?: string }).basedOn !== "v2") throw new Error("not removed");
  });
  expect(lastSent("/api/programs")?.body).toEqual({ programs: [{ requirementsFile: "cs-2027" }], basedOn: "v2" });
  await vi.waitFor(() => {
    if (mounted.querySelector('[data-program-row="1"]') !== null) throw new Error("the second row stayed");
  });
});

it("sets the Cohort with each choice, says it, and clears it", async () => {
  const mounted = await mount();
  await served(mounted);
  const cohortSaid = () => mounted.querySelector("[data-chosen]")!.textContent;
  expect(cohortSaid()).toContain(t("en", "progressCohortNone"));
  await openChange(mounted);

  const year = () => mounted.querySelector<HTMLSelectElement>("select[data-cohort-year]")!;
  const semester = () => mounted.querySelector<HTMLSelectElement>("select[data-cohort-semester]")!;
  // the Academic Year is offered as the span it is, never as a bare year to guess the meaning of
  expect(year().querySelector('option[value="2026"]')?.textContent).toBe(t("en", "academicYear", { first: "2025", second: "26" }));
  // a Semester of no year is no Cohort
  expect(semester().disabled).toBe(true);
  choose(year(), "2026");
  await vi.waitFor(() => expect(semester().disabled).toBe(false));
  expect(lastSent("/api/cohort")).toEqual({
    method: "PUT",
    pathname: "/api/cohort",
    body: { cohort: { academicYear: 2026, semester: "fall" }, basedOn: "v1" },
  });

  choose(semester(), "spring");
  await vi.waitFor(() =>
    expect(cohortSaid()).toContain(
      t("en", "progressCohortSaid", {
        year: t("en", "academicYear", { first: "2025", second: "26" }),
        semester: t("en", "semesterSpring"),
      }),
    ),
  );
  expect(lastSent("/api/cohort")?.body).toEqual({ cohort: { academicYear: 2026, semester: "spring" }, basedOn: "v2" });

  await vi.waitFor(() => expect(year().disabled).toBe(false));
  choose(year(), "");
  await vi.waitFor(() => expect(cohortSaid()).toContain(t("en", "progressCohortNone")));
  expect(lastSent("/api/cohort")?.body).toEqual({ cohort: null, basedOn: "v3" });
});

it("offers the Cohort before any Program is chosen, since the Plan reads it too", async () => {
  programs = [];
  const mounted = await mount();
  choose(await found<HTMLSelectElement>(mounted, "select[data-cohort-year]"), "2026");
  await vi.waitFor(() => expect(lastSent("/api/cohort")?.body).toMatchObject({ cohort: { academicYear: 2026, semester: "fall" } }));
});

it("draws a missing file's Warning on its row, which offers another file and the remove", async () => {
  programs = [{ requirementsFile: "gone-2026" }];
  programWarnings = [{ kind: "program-file-missing", index: 0, requirementsFile: "gone-2026" }];
  const mounted = await mount();
  const warned = () => mounted.querySelector("[data-progress-warnings]")?.textContent ?? "";
  // said above while "Change" is closed, and the file is named where its Program would have been
  await vi.waitFor(() => expect(warned()).toContain(t("en", "progressWarnFileMissing", { file: "gone-2026" })));
  expect(mounted.querySelector("h2")!.textContent).toBe("gone-2026");
  await openChange(mounted);

  const row = await found<HTMLElement>(mounted, '[data-program-row="0"]');
  await vi.waitFor(() => {
    if (!(row.textContent ?? "").includes(t("en", "progressWarnFileMissing", { file: "gone-2026" }))) {
      throw new Error("the Warning is not on the row");
    }
  });
  // the file held is still what the select says, and the row's own controls are what fix it
  const file = row.querySelector<HTMLSelectElement>('select[data-program-file="0"]')!;
  expect(file.value).toBe("gone-2026");
  expect(file.selectedOptions[0]?.textContent).toBe(t("en", "progressFileNotOffered", { file: "gone-2026" }));
  expect(row.querySelector('button[data-program-remove="0"]')).not.toBeNull();
  // and the Warning is said once, there, not again in the list above
  expect(warned()).not.toContain("gone-2026");

  choose(file, "cs-2027");

  await readAfter("/api/programs");
  expect(lastSent("/api/programs")?.body).toEqual({ programs: [{ requirementsFile: "cs-2027" }], basedOn: "v1" });
});

it("draws an unknown Track's Warning on its row, which offers the Tracks the file has", async () => {
  programs = [{ requirementsFile: "cs-2027", track: "robotics" }];
  programWarnings = [{ kind: "program-track-unknown", index: 0, requirementsFile: "cs-2027", track: "robotics" }];
  const mounted = await mount();
  await served(mounted);
  await openChange(mounted);

  const row = await found<HTMLElement>(mounted, '[data-program-row="0"]');
  expect(row.querySelector('[data-program-warnings="0"]')?.textContent).toContain(
    t("en", "progressWarnTrackUnknown", { file: isolated("Computer Science"), track: "robotics" }),
  );
  const track = row.querySelector<HTMLSelectElement>('select[data-program-track="0"]')!;
  expect(track.value).toBe("robotics");
  expect([...track.options].map((option) => option.value)).toEqual(["", "robotics", "ai"]);

  choose(track, "ai");

  await readAfter("/api/programs");
  expect(lastSent("/api/programs")?.body).toEqual({
    programs: [{ requirementsFile: "cs-2027", track: "ai" }],
    basedOn: "v1",
  });
});

it("says the Programs and the Cohort in Hebrew, right to left", async () => {
  cohort = { academicYear: 2026, semester: "fall" };
  const mounted = await mount("he");
  await served(mounted);

  await openChange(mounted);
  expect(mounted.querySelector("[data-programs]")?.textContent).toContain(t("he", "progressChooseProgram"));
  expect(mounted.querySelector("[data-chosen]")?.textContent).toContain(
    t("he", "progressCohortSaid", {
      year: t("he", "academicYear", { first: "2025", second: "26" }),
      semester: t("he", "semesterFall"),
    }),
  );
  const file = mounted.querySelector<HTMLElement>('select[data-program-file="0"]')!;
  const remove = mounted.querySelector<HTMLElement>('button[data-program-remove="0"]')!;
  // the row starts at the right: the file's select, then the remove to its left
  expect(file.getBoundingClientRect().left).toBeGreaterThan(remove.getBoundingClientRect().left);
});

/* #289: "what if I switched Track", evaluated and never saved. */

/** Every request that is not a read: a preview must add none. */
const writes = () => sent.filter((request) => request.method !== "GET");

async function startWhatIf(mounted: HTMLElement): Promise<HTMLElement> {
  await openChange(mounted);
  (await found<HTMLButtonElement>(mounted, 'button[data-what-if="start"]')).click();
  return found<HTMLElement>(mounted, "section[data-what-if]");
}

async function previewShown(mounted: HTMLElement): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const view = mounted.querySelector<HTMLElement>("[data-what-if-view]");
    if (view === null || view.querySelector("[data-program]") === null) throw new Error("no preview drawn");
    return view;
  });
}

const changed = (view: HTMLElement, which: string): string[] =>
  [...view.querySelectorAll(`[data-what-if-change="${which}"] [data-requirement-changed]`)].map(
    (element) => element.getAttribute("data-requirement-changed")!,
  );

it("previews another Track, marked as a what-if, with what would change, and writes nothing", async () => {
  const mounted = await mount();
  await served(mounted);
  const whatIf = await startWhatIf(mounted);
  // nothing tried yet is the real choice, so nothing is asked and the real Progress stays
  expect(mounted.textContent).toContain(t("en", "progressWhatIfSame"));
  expect(previews).toEqual([]);

  choose(whatIf.querySelector<HTMLSelectElement>('select[data-program-track="0"]')!, "ai");

  const view = await previewShown(mounted);
  expect(previews).toEqual([[{ requirementsFile: "cs-2027", track: "ai" }]]);
  expect(view.querySelector("[data-what-if-mark]")?.textContent).toBe(t("en", "progressWhatIfHeading"));
  // with the Plan holding, the electives are met either way: only the AI core is new
  expect(changed(view, "satisfied")).toEqual([]);
  expect(changed(view, "missing")).toEqual(["ai-core"]);
  expect(changed(view, "dropped")).toEqual([]);
  expect(view.textContent).toContain(t("en", "progressWhatIfMissing"));
  expect(view.querySelector('[data-requirement="ai-core"]')).not.toBeNull();
  // nothing in a what-if edits: no Pin control and no tick
  expect(view.querySelector("select, input")).toBeNull();
  expect(view.querySelector('[data-requirement="hebrew"]')!.textContent).toContain("Pass the expression exam");
  // the real one is not on screen beside it, so the two cannot be mistaken for each other
  expect(mounted.querySelectorAll("[data-program]")).toHaveLength(1);
  expect(writes()).toEqual([]);
});

it("keeps the focus and the open rows into a what-if and back, and says a Pin there", async () => {
  pins = [{ courseNumber: "89-110", requirementId: "electives" }];
  const mounted = await mount();
  await served(mounted);
  await openRow(mounted, "electives");
  await openChange(mounted);
  const button = (which: string) => mounted.querySelector<HTMLButtonElement>(`button[data-what-if="${which}"]`)!;
  button("start").focus();
  button("start").click();
  await vi.waitFor(() => expect(document.activeElement).toBe(button("leave")));
  choose(mounted.querySelector<HTMLSelectElement>('select[data-program-track="0"]')!, "ai");
  await vi.waitFor(() => expect(mounted.querySelector("[data-what-if-view] [data-program]")).not.toBeNull());
  expect(requirement(mounted, "electives").hasAttribute("open")).toBe(true);
  expect(requirement(mounted, "electives").querySelector('[data-course="89-110"]')!.textContent).toContain(t("en", "progressPinned"));

  button("leave").click();

  await vi.waitFor(() => expect(document.activeElement).toBe(button("start")));
  expect(requirement(mounted, "electives").hasAttribute("open")).toBe(true);
  // closing it all from the keyboard leaves the focus on the button that did
  const change = () => mounted.querySelector<HTMLButtonElement>("button[data-change]")!;
  button("start").click();
  await vi.waitFor(() => expect(mounted.querySelector("section[data-what-if]")).not.toBeNull());
  change().focus();
  change().click();
  await vi.waitFor(() => expect(panel(mounted)).toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(change()));
});

it("closes the what-if with Change, back to the real Progress", async () => {
  const mounted = await mount();
  await served(mounted);
  choose((await startWhatIf(mounted)).querySelector<HTMLSelectElement>('select[data-program-track="0"]')!, "ai");
  await previewShown(mounted);

  mounted.querySelector<HTMLButtonElement>("button[data-change]")!.click();

  await vi.waitFor(() => expect(mounted.querySelector("[data-what-if-view]")).toBeNull());
  expect(mounted.querySelector("section[data-what-if]")).toBeNull();
  expect(panel(mounted)).toBeNull();
  expect(writes()).toEqual([]);
});

it("adopts the previewed Track with one set-Programs edit, and shows the real Progress again", async () => {
  const mounted = await mount();
  await served(mounted);
  choose((await startWhatIf(mounted)).querySelector<HTMLSelectElement>('select[data-program-track="0"]')!, "ai");
  await previewShown(mounted);

  (await found<HTMLButtonElement>(mounted, 'button[data-what-if="adopt"]')).click();

  await readAfter("/api/programs");
  expect(writes()).toEqual([
    {
      method: "PUT",
      pathname: "/api/programs",
      body: { programs: [{ requirementsFile: "cs-2027", track: "ai" }], basedOn: "v1" },
    },
  ]);
  await vi.waitFor(() => {
    if (mounted.querySelector("section[data-what-if]") !== null) throw new Error("still in the what-if");
  });
  expect(mounted.querySelector("[data-what-if-view]")).toBeNull();
  expect(mounted.querySelector("[data-what-if-mark]")).toBeNull();
  expect(mounted.querySelector<HTMLSelectElement>('select[data-program-track="0"]')!.value).toBe("ai");
  expect(requirement(mounted, "ai-core")).not.toBeNull();
});

it("stays in the what-if when adopting it is refused, and says why", async () => {
  const mounted = await mount();
  await served(mounted);
  choose((await startWhatIf(mounted)).querySelector<HTMLSelectElement>('select[data-program-track="0"]')!, "ai");
  await previewShown(mounted);
  refuseNextEdit = "state-file-changed";

  (await found<HTMLButtonElement>(mounted, 'button[data-what-if="adopt"]')).click();

  await vi.waitFor(() => {
    if (!(mounted.querySelector('[role="status"]')?.textContent ?? "").includes(t("en", "progressStale"))) {
      throw new Error("the refusal was not said");
    }
  });
  expect(mounted.querySelector("section[data-what-if]")).not.toBeNull();
});

it("leaves the what-if, back to the real Progress, having written nothing", async () => {
  const mounted = await mount();
  await served(mounted);
  choose((await startWhatIf(mounted)).querySelector<HTMLSelectElement>('select[data-program-track="0"]')!, "ai");
  await previewShown(mounted);

  (await found<HTMLButtonElement>(mounted, 'button[data-what-if="leave"]')).click();

  await vi.waitFor(() => {
    if (mounted.querySelector("[data-what-if-view]") !== null) throw new Error("the preview stayed");
  });
  expect(mounted.querySelector("section[data-what-if]")).toBeNull();
  expect(mounted.querySelector('[data-requirement="ai-core"]')).toBeNull();
  expect(mounted.querySelector("select[data-pin-course]")).not.toBeNull();
  expect(writes()).toEqual([]);
});

it("previews another Program, comparing nothing across files, and shows the Pins it would strand", async () => {
  pins = [{ courseNumber: "89-110", requirementId: "electives" }];
  const mounted = await mount();
  await served(mounted);

  choose((await startWhatIf(mounted)).querySelector<HTMLSelectElement>('select[data-program-file="0"]')!, "math-2027");

  const view = await previewShown(mounted);
  expect(previews).toEqual([[{ requirementsFile: "math-2027" }]]);
  expect(view.querySelector('[data-what-if-changes="math-2027"]')?.textContent).toBe(
    t("en", "progressWhatIfOtherProgram", { file: isolated("Mathematics") }),
  );
  expect(view.textContent).toContain(
    t("en", "progressWarnPinFileNotChosen", {
      course: isolated("89-110 Intro to Computing"),
      file: isolated("Computer Science"),
    }),
  );
  expect(writes()).toEqual([]);
});

it("marks the what-if in Hebrew, right to left", async () => {
  const mounted = await mount("he");
  await served(mounted);
  const whatIf = await startWhatIf(mounted);
  expect(whatIf.textContent).toContain(t("he", "progressWhatIfNote"));

  choose(whatIf.querySelector<HTMLSelectElement>('select[data-program-track="0"]')!, "ai");

  const view = await previewShown(mounted);
  expect(view.querySelector("[data-what-if-mark]")?.textContent).toBe(t("he", "progressWhatIfHeading"));
  expect(view.textContent).toContain(t("he", "progressWhatIfMissing"));
  const adopt = mounted.querySelector<HTMLElement>('button[data-what-if="adopt"]')!;
  const leave = mounted.querySelector<HTMLElement>('button[data-what-if="leave"]')!;
  // adopting comes first, which is the right in Hebrew
  expect(adopt.getBoundingClientRect().left).toBeGreaterThan(leave.getBoundingClientRect().left);
});

it("drops an open what-if once no Program is chosen any more, as after an undo", async () => {
  const mounted = await mount();
  await served(mounted);
  choose((await startWhatIf(mounted)).querySelector<HTMLSelectElement>('select[data-program-track="0"]')!, "ai");
  await previewShown(mounted);
  programs = []; // what another tab saved

  await mount("en", 1);

  await found(mounted, 'select[data-choose="file"]');
  expect(mounted.querySelector("[data-what-if-view]")).toBeNull();
  programs = [{ requirementsFile: "cs-2027" }];
  await mount("en", 2);
  await served(mounted);
  expect(mounted.querySelector("section[data-what-if]")).toBeNull();
});

it("offers a Cohort held further back than the form's years, as what it is", async () => {
  cohort = { academicYear: 1999, semester: "summer" };
  const mounted = await mount();
  await served(mounted);
  await openChange(mounted);

  const year = await found<HTMLSelectElement>(mounted, "select[data-cohort-year]");
  expect(year.value).toBe("1999");
  expect(mounted.querySelector<HTMLSelectElement>("select[data-cohort-semester]")!.value).toBe("summer");
});

it("keeps a what-if's last Program, and offers adopting only what has been shown", async () => {
  const mounted = await mount();
  await served(mounted);
  const whatIf = await startWhatIf(mounted);
  // a what-if of no Program at all is not one: its last Program is changed, never removed
  expect(whatIf.querySelector<HTMLButtonElement>('button[data-program-remove="0"]')!.disabled).toBe(true);
  // nothing tried yet, so nothing to adopt
  expect(mounted.querySelector<HTMLButtonElement>('button[data-what-if="adopt"]')!.disabled).toBe(true);

  choose(whatIf.querySelector<HTMLSelectElement>('select[data-program-track="0"]')!, "ai");
  await previewShown(mounted);

  expect(mounted.querySelector<HTMLButtonElement>('button[data-what-if="adopt"]')!.disabled).toBe(false);
});

it("says a what-if of a Program held but not evaluated has nothing to compare with, not that it is not held", async () => {
  // the file could not be read for the real Progress, and could by the time the what-if was asked
  unreadableInReal = ["math-2027"];
  programs = [{ requirementsFile: "math-2027" }];
  const mounted = await mount();
  await found(mounted, "button[data-change]");
  const whatIf = await startWhatIf(mounted);

  choose(whatIf.querySelector<HTMLSelectElement>("select[data-program-add]")!, "cs-2027");
  whatIf.querySelector<HTMLButtonElement>("button[data-program-add-submit]")!.click();

  await previewShown(mounted);
  expect(mounted.querySelector('[data-what-if-changes="math-2027"]')?.textContent).toBe(
    t("en", "progressWhatIfNotEvaluated", { file: isolated("Mathematics") }),
  );
  expect(mounted.querySelector('[data-what-if-changes="cs-2027"]')?.textContent).toBe(
    t("en", "progressWhatIfOtherProgram", { file: isolated("Computer Science") }),
  );
});

/**
 * #406: with the server down, a tick answers `unreachable` and so does the re-read it starts. The
 * tree the student was looking at stays, labelled as last read, and the status line says the API is
 * unreachable once; the server answering again is a re-read (`changes.ts`), which replaces it.
 */
it("keeps Progress as last read when the server is down, says so once, and recovers", async () => {
  const mounted = await mount();
  await served(mounted);
  const box = (): HTMLInputElement => mounted.querySelector<HTMLInputElement>('input[data-tick="hebrew"]')!;
  down = true;

  box().click();

  await vi.waitFor(() => {
    if (mounted.querySelector("[data-progress-stale]") === null) throw new Error("Progress was not labelled stale");
  });
  expect(requirement(mounted, "intro").dataset.standing).toBe("done");
  expect(said(mounted).split(t("en", "apiUnreachable"))).toHaveLength(2);
  expect(said(mounted)).toContain(t("en", "readStale"));
  // the revision is still the spent one (#397): nothing is sent on it
  expect(box().disabled).toBe(true);

  down = false;
  await mount("en", 1);
  await vi.waitFor(() => {
    if (mounted.querySelector("[data-progress-stale]") !== null) throw new Error("the stale tree was not replaced");
  });
  expect(box().disabled).toBe(false);
});

/**
 * #414: a tick that landed and came back with no view is said as saved, never as unknown, and
 * Progress is read again to show it; the next edit is based on the revision that re-read brought.
 */
it("says a tick answered with no view was saved, and draws it from the re-read", async () => {
  const mounted = await mount();
  await served(mounted);
  noViewNext = true;
  const box = (): HTMLInputElement => mounted.querySelector<HTMLInputElement>('input[data-tick="hebrew"]')!;

  box().click();

  await vi.waitFor(() => {
    if (!box().checked || box().disabled) throw new Error("the re-read did not draw the tick");
  });
  expect(said(mounted)).toContain(t("en", "editSavedRereading"));
  expect(said(mounted)).not.toContain(t("en", "progressAnswerUnreadable"));
  box().click();
  await vi.waitFor(() => {
    if (box().checked) throw new Error("the untick was not drawn");
  });
  expect(lastSent("/api/progress/ticks")).toMatchObject({ method: "DELETE", body: { basedOn: "v2" } });
});

/**
 * #436: `workspace-refused` is raised for a failed write as well as a failed read (#262), so the
 * sentence for it names both and claims neither, on a read and on an edit alike. A file that truly
 * could not be read keeps `progressFileUnreadable`.
 */
it("says a refused folder as read or written, never as a file that could not be read", async () => {
  refuseNextRead = "workspace-refused";
  const mounted = await mount();
  await vi.waitFor(() => {
    if (!said(mounted).includes(t("en", "progressFileRefused"))) throw new Error("the refusal was not said");
  });
  expect(said(mounted)).not.toContain(t("en", "progressFileUnreadable"));

  await mount("en", 1);
  await served(mounted);
  refuseNextEdit = "workspace-refused";
  mounted.querySelector<HTMLInputElement>('input[data-tick="hebrew"]')!.click();
  await vi.waitFor(() => {
    if (!said(mounted).includes(t("en", "progressFileRefused"))) throw new Error("the refusal was not said");
  });
  expect(said(mounted)).not.toContain(t("en", "progressFileUnreadable"));
});

/**
 * #462: a `course` Requirement with no name of its own reads as its Course, by number and name, and
 * every Course has its name beside its number; one nobody has named is still its number.
 */
it.each([
  { language: "en", course: "89-110 Intro to Computing", electives: "Electives" },
  { language: "he", course: "89-110 מבוא לחישוב", electives: "בחירה" },
] as const)("names Courses, and an unnamed Requirement by its Course, in $language", async ({ language, course, electives }) => {
  introUnnamed = true;
  const mounted = await mount(language);
  await served(mounted);
  const titled = () => requirement(mounted, "intro").querySelector("[data-requirement-title]")!.textContent;
  await vi.waitFor(() => expect(titled()).toBe(isolated(course)));
  const select = () => mounted.querySelector<HTMLSelectElement>('select[data-pin-course="89-110"]')!;
  expect(select().getAttribute("aria-label")).toBe(`${t(language, "progressPinTo")}: ${isolated(course)}`);
  expect([...select().options].map((option) => option.textContent)).toEqual([
    t(language, "progressSolverDecides"),
    isolated(course),
    isolated(electives),
  ]);
  expect(mounted.querySelector('[data-section="nowhere"] [data-course] span')!.textContent).toBe("10-001");

  choose(select(), "electives");
  await vi.waitFor(() =>
    expect(requirement(mounted, "electives").querySelector('[data-course="89-110"]')?.textContent).toContain(isolated(course)),
  );
  await vi.waitFor(() => expect(select().disabled).toBe(false));
  choose(select(), "intro");
  await vi.waitFor(() =>
    expect(requirement(mounted, "intro").querySelector('[data-course="89-110"] select')?.getAttribute("data-pinned")).toBe("true"),
  );
});

it("lists a renumbered Course where it counts, and pins it by the number its Attempt has", async () => {
  renumbered = true;
  const mounted = await mount();
  await served(mounted);
  // counted as 89-110, so it is not among the Courses that count toward nothing
  expect([...mounted.querySelectorAll<HTMLElement>('[data-section="nowhere"] [data-course]')].map((one) => one.dataset.course)).toEqual(["10-001"]);

  choose(requirement(mounted, "intro").querySelector("select")!, "electives");

  await vi.waitFor(() => expect(lastSent("/api/progress/pins")?.body).toMatchObject({ courseNumber: "89-109", requirementId: "electives" }));
});

it("still says a Pin its Requirement cannot take, and takes it away", async () => {
  pins = [{ courseNumber: "10-001", requirementId: "intro" }];
  const mounted = await mount();
  await served(mounted);
  const select = mounted.querySelector<HTMLSelectElement>('[data-section="nowhere"] select')!;
  expect(select.value).toBe("intro");

  choose(select, "");

  await vi.waitFor(() => expect(lastSent("/api/progress/pins")).toMatchObject({ method: "DELETE", body: { courseNumber: "10-001" } }));
});

it("names the Requirements a what-if would change", async () => {
  const mounted = await mount();
  await served(mounted);
  const whatIf = await startWhatIf(mounted);
  choose(whatIf.querySelector<HTMLSelectElement>('select[data-program-track="0"]')!, "ai");

  const view = await previewShown(mounted);
  expect(view.querySelector('[data-what-if-change="missing"]')!.textContent).toBe(
    `${t("en", "progressWhatIfMissing")} ${isolated("AI core")}`,
  );
});

it("tells a file tried in a what-if from the chosen one when both are of one Program", async () => {
  sameNames = true;
  const mounted = await mount();
  await served(mounted);
  choose((await startWhatIf(mounted)).querySelector<HTMLSelectElement>('select[data-program-file="0"]')!, "math-2027");

  const view = await previewShown(mounted);
  expect(view.querySelector('[data-what-if-changes="math-2027"]')?.textContent).toBe(
    t("en", "progressWhatIfOtherProgram", { file: `${isolated("Computer Science")} (math-2027)` }),
  );
});

/** How far anything on the screen reaches past either side of the window, or is scrolled to. */
function overflow(mounted: HTMLElement): number {
  const main = mounted.querySelector("main")!;
  const past = [...main.querySelectorAll("*")].map((one) => {
    const { left, right } = one.getBoundingClientRect();
    return Math.max(-left, right - innerWidth);
  });
  return Math.max(main.scrollWidth - main.clientWidth, ...past);
}

it.each(["en", "he"] as const)("fits the Program's form in a phone's width, first and under Change, in %s (#498)", async (language) => {
  const size = [innerWidth, innerHeight] as const;
  await page.viewport(390, 844);
  try {
    longNames = true;
    programs = [];
    const mounted = await mount(language);
    const file = () => mounted.querySelector<HTMLSelectElement>('select[data-choose="file"]')!;
    await vi.waitFor(() => expect(file()).not.toBeNull());
    choose(file(), LONG_FILES[1]!.name);
    await vi.waitFor(() => expect(mounted.querySelector('select[data-choose="track"]')).not.toBeNull());
    expect(overflow(mounted)).toBeLessThanOrEqual(0);

    // a Program held whose file is gone is said by its file's name, on its row and above
    programs = [{ requirementsFile: "cs-2027", track: "ai" }, { requirementsFile: `${LONG_FILES[1]!.name}_gone` }];
    programWarnings = [{ kind: "program-file-missing", index: 1, requirementsFile: programs[1]!.requirementsFile }];
    await mount(language, 1);
    await served(mounted);
    await openChange(mounted);
    expect(overflow(mounted)).toBeLessThanOrEqual(0);

    programs = [programs[0]!];
    programWarnings = [];
    await mount(language, 2);
    await vi.waitFor(() => expect(mounted.querySelector("[data-program-add]")).not.toBeNull());
    expect(overflow(mounted)).toBeLessThanOrEqual(0);

    mounted.querySelector<HTMLButtonElement>('button[data-what-if="start"]')!.click();
    choose(await found<HTMLSelectElement>(mounted, '[data-what-if] select[data-program-track="0"]'), "");
    await previewShown(mounted);
    expect(overflow(mounted)).toBeLessThanOrEqual(0);
  } finally {
    await page.viewport(...size);
  }
});

it("never breaks an Academic Year or a course number across lines, on a Hebrew phone (#474)", async () => {
  const size = [innerWidth, innerHeight] as const;
  await page.viewport(390, 844);
  try {
    cohort = { academicYear: 2026, semester: "fall" };
    const mounted = await mount("he");
    await served(mounted);
    const line = mounted.querySelector<HTMLElement>("[data-chosen]")!;
    expect(line.textContent).toContain("2025-26");
    const main = mounted.querySelector<HTMLElement>("main")!;
    // at the phone's own width, and at every one near it, since the font says where a line ends
    expect(brokenAcross(line, main, { from: 390, to: 390 })).toEqual([]);
    expect(brokenAcross(main, main, { from: 250, to: 390 })).toEqual([]);
  } finally {
    await page.viewport(...size);
  }
});
