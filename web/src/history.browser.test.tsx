/// <reference types="@vitest/browser-playwright" />
/**
 * Undo and redo as a student meets them: two buttons in the Timetable header, a week that
 * changes when one is pressed, and a sentence for each of the four ways a press can come to
 * nothing (#144).
 *
 * A browser, because what is under test is a click, an effect, a re-render and — for the
 * focus ring — the cascade. `renderToStaticMarkup` runs no effect and fires no handler, and
 * jsdom has no cascade (issue #45).
 *
 * The API is stood in for by a fake `fetch` that keeps **real stacks**: it pushes the Variant
 * as it stood before each edit, pops on an undo and pushes what it displaced onto the redo
 * side, exactly as `server/src/history.ts` does. A fake that simply answered "moved" could
 * not say what the week shows afterwards, which is the half of this the ticket asks for.
 *
 * Fixture data is invented: 89-110 is a real BIU course number, the name and the times are
 * not, and no crawled data is committed to this repo (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import "./index.css";
import { t, type Language } from "./i18n/strings.ts";
import { SCHEME_ATTRIBUTE, SCHEME_STORAGE_KEY, applyScheme } from "./scheme.ts";
import { academicYearSpan } from "./timetable/calendar.ts";
import type { Offering } from "./timetable/catalog.ts";
import { openCourse } from "./timetable/driving.ts";
import type { GroupPick } from "./timetable/picks.ts";
import { TimetableScreen } from "./timetable/TimetableScreen.tsx";

const ROOT = document.documentElement;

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
  ],
  exams: { known: false, sittings: [] },
};

let host: HTMLElement | undefined;
let before: HTMLElement | undefined;
let root: Root | undefined;
const realFetch = globalThis.fetch;

/** One entry on a stack: the label the use case gave the edit, and what it displaced. */
type Entry = { label: string; picks: GroupPick[] };

/** The fake server's State File, its two stacks, and its revision. */
let picks: GroupPick[];
let undoStack: Entry[];
let redoStack: Entry[];
let version: number;
/** Every request the fake was sent. */
let sent: Array<{ method: string; pathname: string; body: unknown }>;
/**
 * Made the next step refuse with this reason, the way a 409 arrives. Set by a test that is
 * about the sentence rather than about the stacks.
 */
let refuseStep: { reason?: string; status?: number } | undefined;
/**
 * Makes the next step answer with a body that is **not JSON**, at this status. Vite's proxy
 * answers an HTML 500 page for a server that is not running and hono answers a plain-text 404
 * for a path only a newer bundle asks for, so this is the shape of both (#206). The stacks are
 * left exactly as they were, which is the honest fake: whether the step landed is the thing
 * nobody can establish, so a test may not assert it either way.
 */
let unreadableStep: { status: number } | undefined;
/**
 * A lie the fake tells about availability, so a test can drive the refusal a button that was
 * wrong produces. The real server can be in this state honestly: `GET /api/history` is
 * answered from memory, and a second tab can empty a stack between the ask and the click.
 */
let claimCanUndo: boolean | undefined;
/**
 * Makes the served view carry no revision, which is what a Workspace with no State File in it
 * yet looks like. Not the same as an unreadable one: the view is served, it is simply based on
 * no revision.
 */
let noStateFile: boolean;
/**
 * Fields a step's 200 is answered with in place of the fake's own: another edit's label, the
 * Semesters it changed. A field set to `undefined` is left out of the body altogether.
 */
let stepAnswered: Record<string, unknown> | undefined;
/** The State File's Warnings every answer carries, the way each read of the file raises them (#172). */
let fileWarnings: unknown[];
/** Holds the next step's answer open, so a test can look at the buttons mid-step. */
let stepHeld: Promise<void> | undefined;
/**
 * Holds the Timetable *reads* open, which is the window between a step's answer and the week
 * catching up to it. Only the reads: a step a test asks for still goes through at once, so
 * "nothing was sent" can be told from "something was sent and is waiting".
 */
let readHeld: Promise<void> | undefined;
/** Makes every read of the Timetable answer a body nobody can read, so the week shown is kept (#218). */
let unreadableReads: boolean;

/** Holds something open and gives back the release. */
function hold(): [Promise<void>, () => void] {
  let release = (): void => {};
  const promise = new Promise<void>((resolve) => {
    release = (): void => resolve();
  });
  return [promise, release];
}

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const conflict = (body: unknown, status = 409): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const availability = () => ({
  canUndo: claimCanUndo ?? undoStack.length > 0,
  canRedo: redoStack.length > 0,
});

const view = () => ({
  variantName: "A",
  picks,
  clashes: [],
  version: noStateFile ? undefined : `v${version}`,
  warnings: fileWarnings,
});

/** One of the fixture's Groups as a Pick, the way a State File on disk would hold it. */
function pickOf(groupNumber: string): GroupPick {
  const group = OFFERING.groups.find((candidate) => candidate.number === groupNumber);
  if (group === undefined) throw new Error(`the fixture has no Group ${groupNumber}`);
  return {
    courseNumber: OFFERING.courseNumber,
    lessonType: group.lessonType,
    groupNumber: group.number,
    meetings: [...group.meetings],
  };
}

/**
 * One step over the stacks, written once for both directions as the server writes it once —
 * so a redo in this fake cannot drift from its undo either.
 */
function step(direction: "undo" | "redo", basedOn: string | undefined): Response {
  if (unreadableStep !== undefined) {
    const { status } = unreadableStep;
    unreadableStep = undefined;
    return new Response("<!doctype html><h1>502 Bad Gateway</h1>", {
      status,
      headers: { "content-type": "text/html" },
    });
  }
  if (refuseStep !== undefined) {
    const { reason, status } = refuseStep;
    refuseStep = undefined;
    if (reason === undefined) return conflict({ error: "not-a-history-step" }, status ?? 400);
    // an invalidation throws both stacks away, which is the whole point of it
    if (reason === "history-invalidated") {
      undoStack = [];
      redoStack = [];
    }
    return conflict({ reason, ...availability(), warnings: fileWarnings });
  }

  const from = direction === "undo" ? undoStack : redoStack;
  const onto = direction === "undo" ? redoStack : undoStack;
  if (from.length === 0) {
    const nothing = direction === "undo" ? "nothing-to-undo" : "nothing-to-redo";
    return conflict({ reason: nothing, ...availability(), warnings: [] });
  }
  if (basedOn !== `v${version}`) {
    return conflict({ reason: "state-file-changed", ...availability(), warnings: [] });
  }

  const held = from.pop()!;
  onto.push({ label: held.label, picks });
  picks = held.picks;
  version += 1;

  return json({
    label: held.label,
    at: 1_700_000_000_000,
    version: `v${version}`,
    // the fixture's one Semester, which is also the one shown
    semesters: [{ academicYear: 2027, semester: "fall" }],
    ...availability(),
    warnings: fileWarnings,
    ...stepAnswered,
  });
}

beforeEach(() => {
  picks = [];
  undoStack = [];
  redoStack = [];
  version = 0;
  sent = [];
  refuseStep = undefined;
  unreadableStep = undefined;
  claimCanUndo = undefined;
  stepHeld = undefined;
  readHeld = undefined;
  unreadableReads = false;
  noStateFile = false;
  fileWarnings = [];
  stepAnswered = undefined;
  localStorage.removeItem(SCHEME_STORAGE_KEY);

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const { pathname } = new URL(url, location.href);
    if (!pathname.startsWith("/api/")) return realFetch(input as RequestInfo, init);

    const method = init?.method ?? "GET";
    const body = init?.body === undefined ? undefined : JSON.parse(String(init.body));
    sent.push({ method, pathname, body });

    if (pathname === "/api/workspace/changes") return json({ changeCount: 0 });
    if (pathname === "/api/history") return json(availability());

    if (pathname === "/api/history/undo" || pathname === "/api/history/redo") {
      if (stepHeld !== undefined) await stepHeld;
      const direction = pathname.endsWith("undo") ? "undo" : "redo";
      return step(direction, (body as { basedOn?: string } | undefined)?.basedOn);
    }

    if (!pathname.startsWith("/api/timetable")) return json({ offerings: [OFFERING] });
    if (method === "GET" && readHeld !== undefined) await readHeld;
    if (method === "GET" && unreadableReads) return new Response("<!doctype html>", { status: 200 });

    if (method === "POST" || method === "DELETE") {
      const { basedOn } = body as { basedOn?: string };
      if (basedOn !== `v${version}`) {
        return conflict({ reason: "state-file-changed", warnings: [] });
      }
      // an edit pushes what it displaced, and a new edit is a new future (ADR-0013)
      undoStack.push({
        label: method === "POST" ? "pick-group" : "remove-pick",
        picks,
      });
      redoStack = [];
      version += 1;

      if (method === "POST") {
        const pick = body as GroupPick;
        picks = [
          ...picks.filter(
            (held) =>
              held.courseNumber !== pick.courseNumber || held.lessonType !== pick.lessonType,
          ),
          pick,
        ];
      } else {
        const slot = body as { courseNumber: string; lessonType: string };
        picks = picks.filter(
          (held) =>
            held.courseNumber !== slot.courseNumber || held.lessonType !== slot.lessonType,
        );
      }
    }

    return json(view());
  }) as typeof fetch;
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  before?.remove();
  root = undefined;
  host = undefined;
  before = undefined;
  globalThis.fetch = realFetch;
  localStorage.removeItem(SCHEME_STORAGE_KEY);
  applyScheme(ROOT, "system");
});

/** Draws the screen; a higher change count is news that the folder changed, and is read again. */
const render = (language: Language, workspaceChanges: number): void =>
  root?.render(
    <TimetableScreen language={language} onLanguage={() => {}} today={TODAY} workspaceChanges={workspaceChanges} />,
  );

/** The screen, with the fixture Course chosen so its Groups are on the week as options. */
async function openWeek(language: Language = "en"): Promise<HTMLElement> {
  // Focus starts from a button of this test's own, so a Tab assertion starts from a known
  // place rather than from wherever the previous test left it.
  const first = document.createElement("button");
  first.textContent = "before";
  before = first;
  document.body.append(first);

  const mounted = document.createElement("div");
  host = mounted;
  document.body.append(mounted);
  root = createRoot(mounted);
  render(language, 0);

  await openCourse(mounted, OFFERING.courseNumber);
  await vi.waitFor(() => {
    if (mounted.querySelector(".day-column .tile") === null) {
      throw new Error("choosing the Course put no Meeting on the week");
    }
  });

  return mounted;
}

const buttonFor = (mounted: HTMLElement, which: "undo" | "redo"): HTMLButtonElement => {
  const found = mounted.querySelector<HTMLButtonElement>(`button[data-history="${which}"]`);
  if (found === null) throw new Error(`the header has no ${which} button`);
  return found;
};

/**
 * The tile for one Group, found by the detail line `tileText` writes on it — the Lesson Type
 * as well as the number, because a Group is identified by both (GLOSSARY.md, "Group").
 */
function tileFor(
  mounted: HTMLElement,
  groupNumber: string,
  // `lessonType.ts` renders the Hebrew label Shoham printed into the screen's language, so
  // the line a Hebrew screen writes is not the line an English one writes
  lessonType = "Lecture",
): HTMLElement {
  const detail = `89-110 · ${lessonType} · ${groupNumber}`;
  const found = [...mounted.querySelectorAll<HTMLElement>(".day-column .tile")].find((tile) =>
    tile.textContent?.includes(detail),
  );
  if (found === undefined) throw new Error(`no tile reading "${detail}"`);
  return found;
}

const isPicked = (mounted: HTMLElement, groupNumber: string, lessonType?: string): boolean =>
  tileFor(mounted, groupNumber, lessonType).classList.contains("is-picked");

/**
 * The sentences these tests wait for and rule out, named by their keys and never written out
 * here, so a rewording in the translation files changes what they look for rather than turning a
 * `not.toContain` into a check that can never fail (#309, after #252 did the same for picking).
 */
const UNDID_PICKING = t("en", "undoneEdit", { edit: t("en", "editPickGroup") });
const REDID_PICKING = t("en", "redoneEdit", { edit: t("en", "editPickGroup") });

/**
 * The longest stretch of a template with no placeholder in it: the part of a sentence that is the
 * same whatever is put into it, and for these templates the part that makes the claim — "Undid "
 * for `undoneEdit`, " is there, but could not be read:" for `catalogUnreadable`. How a fragment is
 * named by its key when the whole sentence cannot be, because what fills the placeholder is the
 * thing that could be wrong.
 */
const stem = (template: string): string =>
  template
    .split(/\{[^}]*\}/)
    .reduce((longest, piece) => (piece.length > longest.length ? piece : longest), "");

/** Waits for a sentence to reach the screen, and says which one was missing when it does not. */
async function saying(mounted: HTMLElement, sentence: string): Promise<void> {
  await vi.waitFor(() => {
    if (!(mounted.textContent ?? "").includes(sentence)) {
      throw new Error(`the screen never said "${sentence}"`);
    }
  });
}

/** How many times the week itself has been read, which is how a re-read is measured. */
const timetableReads = (): number =>
  sent.filter((request) => request.pathname.startsWith("/api/timetable") && request.method === "GET")
    .length;

/** How many times the two buttons' availability has been asked about. */
const availabilityAsks = (): number =>
  sent.filter((request) => request.pathname === "/api/history").length;

/** Picks Group 01 and waits for the ink, which is the edit every test below starts from. */
async function pickOne(mounted: HTMLElement, lessonType?: string): Promise<void> {
  tileFor(mounted, "01", lessonType).click();
  await vi.waitFor(() => {
    if (!isPicked(mounted, "01", lessonType)) {
      throw new Error("the click never reached the file");
    }
  });
}

/** `#16324f` as a browser reports a resolved colour, so the two can be compared. */
function asRgb(hex: string): string {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) =>
    Number.parseInt(hex.slice(at, at + 2), 16),
  );
  return `rgb(${red}, ${green}, ${blue})`;
}

it("offers neither direction until there is an edit to undo", async () => {
  const mounted = await openWeek();

  // Availability is the server's answer, and on a fresh State File the answer is no to both.
  expect(buttonFor(mounted, "undo").disabled).toBe(true);
  expect(buttonFor(mounted, "redo").disabled).toBe(true);
  expect(sent.some((request) => request.pathname === "/api/history")).toBe(true);
});

it("offers undo as soon as a Pick is made, without waiting for the change count", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);

  // The change count never moves in this fake, so nothing but the screen's own ask after an
  // edit can light this: a button that waited for the poll would still be grey here.
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  // …and redo stays out, because a new edit is a new future (ADR-0013)
  expect(buttonFor(mounted, "redo").disabled).toBe(true);
});

it("undoes a Pick: the week stops showing it, and says what was undone", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });

  buttonFor(mounted, "undo").click();

  // The week is re-read rather than guessed at: the answer carries the new revision and no
  // Variant, so what is drawn here came back from the file.
  await vi.waitFor(() => {
    if (isPicked(mounted, "01")) throw new Error("the undo left the Pick on the week");
  });
  await saying(mounted, UNDID_PICKING);
  await saying(mounted, t("en", "picksNone"));
  // the label is a key the UI translates, never words to show
  expect(mounted.textContent).not.toContain("pick-group");
});

it("redoes it again: the Pick comes back, and says what was redone", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  buttonFor(mounted, "undo").click();
  // Waited for by what the *week* shows, not by the button lighting up. The button is the
  // step's answer and the week is the read after it, and pressing on the first of those was
  // how this test used to reach the window `steppedOn` now closes — it went red for real.
  await vi.waitFor(() => {
    if (isPicked(mounted, "01")) throw new Error("the undo never reached the week");
  });
  expect(buttonFor(mounted, "redo").disabled).toBe(false);

  buttonFor(mounted, "redo").click();

  await vi.waitFor(() => {
    if (!isPicked(mounted, "01")) throw new Error("the redo did not put the Pick back");
  });
  await saying(mounted, REDID_PICKING);
  await saying(mounted, t("en", "picksCountOne"));
  // and the undo that displaced it is available again, from the server's own answer
  expect(buttonFor(mounted, "undo").disabled).toBe(false);
});

it("names the edit in Hebrew too, rather than showing an English sentence", async () => {
  const mounted = await openWeek("he");
  await pickOne(mounted, "הרצאה");
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });

  buttonFor(mounted, "undo").click();

  await saying(
    mounted,
    t("he", "undoneEdit", { edit: t("he", "editPickGroup") }),
  );
  // No English account of the undo at all — not the whole sentence, and not its English stem
  // around a Hebrew name either, which is the half-translated way this could go wrong.
  expect(mounted.textContent).not.toContain(stem(t("en", "undoneEdit")));
  expect(buttonFor(mounted, "undo").getAttribute("aria-label")).toBe(t("he", "undo"));
  expect(buttonFor(mounted, "redo").getAttribute("aria-label")).toBe(t("he", "redo"));
});

it("says a label it has no name for is an edit, rather than printing the key", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  // a label a newer server attached: the contract types `label` as a `string`
  undoStack[0]!.label = "reorder-semesters";

  buttonFor(mounted, "undo").click();

  await saying(mounted, t("en", "undoneEdit", { edit: t("en", "editUnknown") }));
  expect(mounted.textContent).not.toContain("reorder-semesters");
});

it("neither button can be pressed while a step is in flight", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });

  const [held, release] = hold();
  stepHeld = held;
  buttonFor(mounted, "undo").click();

  // A second press would go out on a revision the first has already moved past and come back
  // `state-file-changed`, telling the student their page was stale about their own press.
  await vi.waitFor(() => {
    if (!buttonFor(mounted, "undo").disabled) throw new Error("a second press is still offered");
  });
  expect(buttonFor(mounted, "redo").disabled).toBe(true);

  stepHeld = undefined;
  release();
  await vi.waitFor(() => {
    if (isPicked(mounted, "01")) throw new Error("the undo never landed");
  });
});

it("offers no press over a view with no State File, whatever the stacks say", async () => {
  // The reachable window, and it is not hypothetical: another tab creates the file, so the
  // server has an undo to offer, and this page's availability re-ask lands before its
  // Timetable re-read. `basedOn: undefined` is the claim that there is no file at all, and a
  // press sent on it comes back `state-file-changed` — the student told their page was showing
  // an older version of a file it had never read, which is #111 in as many words.
  //
  // Availability and a revision are two different facts and they can disagree. The button is
  // the conjunction, not either one.
  noStateFile = true;
  claimCanUndo = true;

  const mounted = await openWeek();
  await vi.waitFor(() => {
    if (!sent.some((request) => request.pathname === "/api/history")) {
      throw new Error("the header never asked whether there was anything to undo");
    }
  });

  // The server's answer is yes, and the press is still not offered.
  expect(buttonFor(mounted, "undo").disabled).toBe(true);
  expect(buttonFor(mounted, "redo").disabled).toBe(true);
  // …and nothing was sent, so there is no refusal for the student to read about
  expect(sent.some((request) => request.pathname.startsWith("/api/history/"))).toBe(false);
  expect(mounted.textContent).not.toContain(t("en", "historyStale"));
});

it("offers no second press until the week has caught up with the first", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  // a second edit, so there is still something to undo after the first undo lands
  tileFor(mounted, "02").click();
  await vi.waitFor(() => {
    if (!isPicked(mounted, "02")) throw new Error("the second click never reached the file");
  });
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });

  // From here the step's answer arrives and its re-read does not, which is the window: the
  // step has moved the file, so the revision on screen is spent, and a press sent on it would
  // come back `state-file-changed` — the page blaming the student's view for staleness the
  // button it offered had caused.
  const [held, release] = hold();
  readHeld = held;
  buttonFor(mounted, "undo").click();
  await saying(mounted, UNDID_PICKING);

  // The answer has landed, so nothing is in flight any more — and the press is still not
  // offered, because what it would be based on is a revision the file has moved past.
  expect(buttonFor(mounted, "undo").disabled).toBe(true);
  expect(buttonFor(mounted, "redo").disabled).toBe(true);

  readHeld = undefined;
  release();

  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo never came back");
  });
  expect(buttonFor(mounted, "redo").disabled).toBe(false);
  // …and the press that is now offered goes through, rather than being refused on a spent
  // revision. This is the whole point: no `state-file-changed` for a press the page offered.
  buttonFor(mounted, "undo").click();
  await vi.waitFor(() => {
    if (isPicked(mounted, "01")) throw new Error("the second undo never reached the week");
  });
  expect(mounted.textContent).not.toContain(t("en", "historyStale"));
});

/**
 * The four refusals, which are the half of this ticket that carries weight. Each is asserted
 * against the string in the translation files rather than a sentence written here, so a
 * reworded message is not a failing test — and each is checked for what it must *not* say.
 */
it("tells the student the history was let go, without reusing the wording #111 replaced", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  // somebody else wrote the file, so every snapshot predates their change (ADR-0013)
  refuseStep = { reason: "history-invalidated" };
  // …and this is what they wrote, which the screen must go and read
  picks = [pickOf("02")];
  version += 1;

  buttonFor(mounted, "undo").click();

  await saying(mounted, t("en", "historyInvalidated"));
  // #111: the page must not claim to know the file changed *since it read it*, which is the
  // sentence that was shown for a file the page had simply not read. This one says what the
  // server actually compared — and says nothing about a click, because none was made.
  expect(mounted.textContent).not.toContain(t("en", "picksStale"));
  // and the other sentence that says a click was not saved, which is about a backup (#229)
  expect(mounted.textContent).not.toContain(t("en", "picksBackupRefused"));
  // the file it was showing is stale by definition, so it re-read: Group 02 is the file now
  await vi.waitFor(() => {
    if (!isPicked(mounted, "02")) throw new Error("the screen never re-read the changed file");
  });
  // and the buttons are the server's answer to the invalidation, not a memory of before it
  await vi.waitFor(() => {
    if (!buttonFor(mounted, "undo").disabled) throw new Error("undo survived the invalidation");
  });
});

it("tells the student a missing file is recoverable and that nothing was lost", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  refuseStep = { reason: "state-file-missing" };

  buttonFor(mounted, "undo").click();

  await saying(mounted, t("en", "historyFileMissing"));
  // Nothing was written and both stacks are intact, so the undo is still offered: a greyed
  // button here would say the history had gone, which is the other refusal's news and not this
  // one's.
  expect(buttonFor(mounted, "undo").disabled).toBe(false);
  // and the week is left exactly as it was, because there is nothing newer to fetch
  expect(isPicked(mounted, "01")).toBe(true);
});

it("corrects a button that was wrong, from the refusal it produced", async () => {
  // The server answers availability from memory, so a second tab can empty the stack between
  // this page asking and this page clicking. The refusal carries the flags for exactly this.
  // Set before the mount, because the header asks the question as it mounts and this fake is
  // never asked again unless an edit or the change count makes it be.
  claimCanUndo = true;
  const mounted = await openWeek();

  const mountedUndo = await vi.waitFor(() => {
    const button = buttonFor(mounted, "undo");
    if (button.disabled) throw new Error("the wrong availability never reached the button");
    return button;
  });
  claimCanUndo = undefined;
  mountedUndo.click();

  await saying(mounted, t("en", "historyNothingToUndo"));
  await vi.waitFor(() => {
    if (!buttonFor(mounted, "undo").disabled) {
      throw new Error("the button did not correct itself from the refusal");
    }
  });
});

it("says nothing changed for a refusal the route named no reason for", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  // the 400 on a body the client does not send: no reason to name, and none is invented
  refuseStep = { status: 400 };

  buttonFor(mounted, "undo").click();

  await saying(mounted, t("en", "historyNotDone"));
  // none of the sentences that say something could not be read: the step was refused for no
  // reason the route named, and inventing one is what this test is about
  for (const unread of [
    "historyUnreadable",
    "picksUnreadable",
    "settingsFileUnreadable",
    "settingsFileRefused",
    "settingsUnread",
    "settingsUnreread",
    "settingsUnreadable",
    "settingsUnreadableNamed",
    "catalogUnreadable",
  ] as const) {
    expect(mounted.textContent, unread).not.toContain(stem(t("en", unread)));
  }
  expect(isPicked(mounted, "01")).toBe(true);
});

/**
 * **The hole #206 is named for, as a student meets it.** `history.ts` read both of its bodies
 * outside the catch, so an undo answered with an HTML 500 or a plain-text 404 rejected inside
 * `useHistory.step` and the screen said nothing at all — for the one click a student makes
 * *because* something has already gone wrong.
 *
 * Both directions, and the status is a **200**, which is the shape that carries the trap: the
 * answer said the step was taken and the body saying what it did could not be read. So the
 * assertions below are about what is said and what is **not**: no sentence here may claim the
 * undo did or did not happen, and three of the screen's existing sentences do claim it.
 */
it.each(["undo", "redo"] as const)(
  "says something a student can act on when a %s is answered with a body it cannot read",
  async (direction) => {
    const mounted = await openWeek();
    await pickOne(mounted);
    if (direction === "redo") {
      // a redo needs something on the redo stack, which is an undo that went through
      buttonFor(mounted, "undo").click();
      await vi.waitFor(() => {
        if (isPicked(mounted, "01")) throw new Error("the undo never reached the week");
      });
    }
    await vi.waitFor(() => {
      if (buttonFor(mounted, direction).disabled) throw new Error(`${direction} is still grey`);
    });
    // the 200 and not a refusal: the step may perfectly well have been taken
    unreadableStep = { status: 200 };

    buttonFor(mounted, direction).click();

    await saying(mounted, t("en", "historyAnswerUnreadable"));
  },
);

/**
 * …and the sentence it says claims nothing about the file.
 *
 * This is #197's defect, in the place its reviewers said to look next. `historyNotDone` and
 * `historyUnreadable` both end "nothing changed", `historyStale` names a cause the body says
 * nothing about, and all three would be affirmative statements about a student's own work in
 * exactly the case where nobody knows.
 */
it("claims nothing about whether the undo happened, because the page cannot know", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still grey");
  });
  unreadableStep = { status: 200 };

  buttonFor(mounted, "undo").click();

  await saying(mounted, t("en", "historyAnswerUnreadable"));
  const said = mounted.textContent ?? "";
  for (const forbidden of ["historyNotDone", "historyUnreadable", "historyStale"] as const) {
    expect(said, `${forbidden} claims what this page cannot know`).not.toContain(
      t("en", forbidden),
    );
  }
  // and not the Pick's either, which is an account of a click on a Group
  expect(said).not.toContain(t("en", "picksStale"));
});

/**
 * **It goes and looks rather than assuming nothing happened.** The arm is reached from the 200,
 * so the step may have landed and the revision on screen may already be spent — and treating it
 * as a refusal that wrote nothing would leave the next press to be refused `state-file-changed`
 * for staleness the screen had caused, which is the window `steppedOn` was added to close.
 *
 * Measured as a second read of the week **and** a button that can be pressed again: `steppedOn`
 * is released by a newer Timetable answer and by nothing else, so a screen that sat on this arm
 * would leave both buttons dead for the life of the page.
 */
it("re-reads the week after an answer it could not read, and offers the buttons again", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still grey");
  });
  const readsBefore = timetableReads();
  const asksBefore = availabilityAsks();
  unreadableStep = { status: 200 };

  buttonFor(mounted, "undo").click();

  await saying(mounted, t("en", "historyAnswerUnreadable"));
  await vi.waitFor(() => {
    if (timetableReads() <= readsBefore) throw new Error("the week was never read again");
    // the flags arrive in the body nobody could read, so they are asked for rather than kept
    if (availabilityAsks() <= asksBefore) throw new Error("the buttons were never asked about");
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still held shut");
  });
});

/** In Hebrew too, because a sentence in one language is half a sentence (`CLAUDE.md`). */
it("says it in Hebrew as well, rather than falling back to the English sentence", async () => {
  const mounted = await openWeek("he");
  await pickOne(mounted, "הרצאה");
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still grey");
  });
  unreadableStep = { status: 200 };

  buttonFor(mounted, "undo").click();

  await saying(mounted, t("he", "historyAnswerUnreadable"));
  expect(mounted.textContent).not.toContain(t("en", "historyAnswerUnreadable"));
});

it("retires what a press said when the next click is made", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  buttonFor(mounted, "undo").click();
  await saying(mounted, UNDID_PICKING);

  tileFor(mounted, "02").click();

  // The account belongs to the press. A click is a new thing the student did, and the
  // sentence about the press before it would read as an account of this one.
  await vi.waitFor(() => {
    if ((mounted.textContent ?? "").includes(UNDID_PICKING)) {
      throw new Error("the undo's account outlived the click after it");
    }
  });
});

it("is reachable by Tab, as the first thing in the header", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  before?.focus();

  await userEvent.tab();

  expect(document.activeElement).toBe(buttonFor(mounted, "undo"));

  // Redo is reached once there is one to make. A `disabled` button is deliberately not
  // tabbable — an unavailable undo is not a thing to tab to and be refused by — so both are
  // asserted where both are real: two edits, and one of them undone.
  tileFor(mounted, "02").click();
  await vi.waitFor(() => {
    if (!isPicked(mounted, "02")) throw new Error("the second click never reached the file");
  });
  buttonFor(mounted, "undo").click();
  await vi.waitFor(() => {
    const undo = buttonFor(mounted, "undo");
    const redo = buttonFor(mounted, "redo");
    if (undo.disabled || redo.disabled) throw new Error("both directions are not available");
  });
  before?.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(buttonFor(mounted, "undo"));
  await userEvent.tab();
  expect(document.activeElement).toBe(buttonFor(mounted, "redo"));
});

it("is pressed by the keyboard, not only by a mouse", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });

  buttonFor(mounted, "undo").focus();
  await userEvent.keyboard("{Enter}");

  await vi.waitFor(() => {
    if (isPicked(mounted, "01")) throw new Error("Enter on the undo button did nothing");
  });
});

it.each([
  { scheme: "light", where: "a light page" },
  { scheme: "dark", where: "a dark page" },
] as const)("shows the stylesheet's own focus ring on $where", async ({ scheme }) => {
  /**
   * Chromium draws a focus ring of its own, so `matches(":focus-visible")` alone would pass
   * with `index.css`'s rule deleted — that has happened in this repo before. What is asserted
   * instead is the ring *that rule* makes: a solid 2px outline in `--ink`, where the user
   * agent's is `auto` and 1px in a colour of its own.
   *
   * Asked in both schemes, because a ring is only visible if it follows the tokens — and #137
   * made light and dark an explicit choice, so the ring could be left reading one palette
   * while the page around it used the other.
   */
  // Stamped here, the way `main.tsx` stamps it before React mounts. `SchemeControl` no longer
  // writes the attribute at all — `scheme.ts` owns it and the entry module makes the startup
  // stamp (#168) — so a test that only put the choice in the store would be waiting for a
  // write nothing performs. The store is set too, so the control agrees with the page.
  localStorage.setItem(SCHEME_STORAGE_KEY, scheme);
  applyScheme(ROOT, scheme);

  const mounted = await openWeek();
  expect(ROOT.getAttribute(SCHEME_ATTRIBUTE)).toBe(scheme);
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  before?.focus();

  await userEvent.tab();

  const undo = buttonFor(mounted, "undo");
  expect(document.activeElement).toBe(undo);
  expect(undo.matches(":focus-visible")).toBe(true);
  const ring = getComputedStyle(undo);
  expect(ring.outlineStyle).toBe("solid");
  expect(ring.outlineWidth).toBe("2px");
  // read out of the document rather than written here, so tuning a hue is not a failing test
  const ink = getComputedStyle(ROOT).getPropertyValue("--ink").trim();
  expect(ring.outlineColor).toBe(asRgb(ink));
  // …and the two schemes are two rings rather than one reported twice
  expect(ring.outlineColor).not.toBe(
    asRgb(getComputedStyle(ROOT).getPropertyValue("--paper").trim()),
  );
});

/**
 * **A Warning attached to a click is said once (#172).** The State File's Warnings travel on every
 * answer about it, and an edit's answer is the moment the student is looking: one sentence in the
 * status region, pointing at the Workspace screen's line rather than repeating it, and gone with the
 * next click.
 */
it("says once that a Pick's answer carried the file's Warnings, and not after the next click", async () => {
  const mounted = await openWeek();
  fileWarnings = [{ kind: "pick-not-unique", at: "timetables[0]", courseNumber: "89-110", lessonType: "הרצאה" }];

  await pickOne(mounted);

  await saying(mounted, t("en", "clickWarned"));
  expect(mounted.querySelector('[role="status"] [data-click-warned]')).not.toBeNull();

  fileWarnings = [];
  tileFor(mounted, "02").click();
  await vi.waitFor(() => {
    if (!isPicked(mounted, "02")) throw new Error("the second click never reached the file");
  });
  expect(mounted.textContent).not.toContain(t("en", "clickWarned"));
});

it.each([
  { answer: "200", refuse: undefined },
  { answer: "409", refuse: "state-file-unreadable" },
] as const)("says the file's Warnings an undo's $answer carried", async ({ refuse }) => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  expect(mounted.textContent).not.toContain(t("en", "clickWarned"));
  fileWarnings = [{ kind: "entry-dropped", at: "pins[0]" }];
  if (refuse !== undefined) refuseStep = { reason: refuse };

  buttonFor(mounted, "undo").click();

  await saying(mounted, t("en", "clickWarned"));
});

it("does not point at the Workspace screen for a Warning the shell already says", async () => {
  const mounted = await openWeek();
  // `settings-unreadable` is said on every screen by the shell (#115), not on the Workspace line
  fileWarnings = [{ kind: "settings-unreadable", field: "language" }];

  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });

  expect(mounted.textContent).not.toContain(t("en", "clickWarned"));
});

/**
 * **Several Semesters, each named through the tables (#433).** An undo that changed two Semesters,
 * neither of them the one shown, names both — and in Hebrew the preposition is the prefix ב, which
 * has to reach every name, not only the first as a hard-coded ", " left it.
 */
it("names every Semester a step changed in Hebrew, each with its own prefix", async () => {
  const lecture = t("he", "lessonLecture");
  const mounted = await openWeek("he");
  await pickOne(mounted, lecture);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  stepAnswered = {
    semesters: [
      { academicYear: 2027, semester: "spring" },
      { academicYear: 2027, semester: "summer" },
    ],
  };

  buttonFor(mounted, "undo").click();

  const year = t("he", "academicYear", academicYearSpan(2027));
  const spring = `ב${t("he", "semesterSpring")} ${year}`;
  const summer = `ב${t("he", "semesterSummer")} ${year}`;
  await saying(
    mounted,
    t("he", "undoneEditIn", {
      edit: t("he", "editPickGroup"),
      semesters: new Intl.ListFormat("he", { type: "conjunction" }).format([spring, summer]),
    }),
  );
  // the prefix on the second name too, which a join outside the tables left off
  expect(mounted.textContent).toContain(summer);
});

/** A suggested year is a Variant in each Semester (#584), and only one of the two is on screen. */
it("names both Semesters when a step changed the one shown and another", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  stepAnswered = {
    label: "generate-variant",
    semesters: [
      { academicYear: 2027, semester: "fall" },
      { academicYear: 2027, semester: "spring" },
    ],
  };

  buttonFor(mounted, "undo").click();

  await saying(mounted, "Undid making a suggested variant in Semester A 2026-27 and in Semester B 2026-27.");
});

/**
 * **An edit that changed no Semester, undone from the Timetable (#433).** A Cohort set on Progress:
 * the undo reverts it, the week re-reads and nothing on it moves, so the notice names the edit and
 * says no timetable changed.
 */
it("names an edit made on Progress when it is undone from the Timetable", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  stepAnswered = { label: "set-cohort", semesters: [] };

  buttonFor(mounted, "undo").click();

  await saying(mounted, t("en", "undoneEditElsewhere", { edit: t("en", "editSetCohort") }));
});

/** …and an answer that did not say which Semesters it changed is not read as "none" (#184). */
it("says no timetable changed only when the answer said so", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  stepAnswered = { label: "set-cohort", semesters: undefined };

  buttonFor(mounted, "undo").click();

  await saying(mounted, t("en", "undoneEdit", { edit: t("en", "editSetCohort") }));
  expect(mounted.textContent).not.toContain(stem(t("en", "undoneEditElsewhere")));
});

/**
 * **`workspace-refused` is raised for a failed write as well as a failed read (#262)**, so its
 * sentence names both and claims neither: an undo whose save the folder refused is not a file
 * that "could not be read".
 */
it("says a refused folder as a file that could not be read or written, not as one that could not be read", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => {
    if (buttonFor(mounted, "undo").disabled) throw new Error("undo is still disabled");
  });
  refuseStep = { reason: "workspace-refused" };

  buttonFor(mounted, "undo").click();

  await saying(mounted, t("en", "historyRefused"));
  expect(mounted.textContent).not.toContain(t("en", "historyUnreadable"));
});

/**
 * #440: a refused undo moved nothing — someone else moved the file — so while the week kept after it
 * holds undo off, the sentence does not blame the student's own change.
 */
it.each(["state-file-changed", "history-invalidated"])(
  "says the file changed elsewhere while undo is off after a step refused %s",
  async (reason) => {
    const mounted = await openWeek();
    await pickOne(mounted);
    await vi.waitFor(() => expect(buttonFor(mounted, "undo").disabled).toBe(false));

    claimCanUndo = true;
    refuseStep = { reason };
    unreadableReads = true;
    buttonFor(mounted, "undo").click();

    await saying(mounted, t("en", "picksReadStale"));
    await saying(mounted, t("en", "undoWaitsForReadElsewhere"));
    expect(mounted.textContent).not.toContain(t("en", "undoWaitsForRead"));
    expect(buttonFor(mounted, "undo").disabled).toBe(true);
  },
);

/**
 * #440: the sentence and the buttons read one moment. #455: that moment is the step's answer, since a
 * read landing between the press and its answer may be older than the step, which spent what it brought.
 */
it("keeps undo off, and says so, when a re-read landed between the press and an answer nobody could read", async () => {
  const mounted = await openWeek();
  await pickOne(mounted);
  await vi.waitFor(() => expect(buttonFor(mounted, "undo").disabled).toBe(false));

  const [held, release] = hold();
  stepHeld = held;
  unreadableStep = { status: 200 };
  buttonFor(mounted, "undo").click();
  await vi.waitFor(() => expect(buttonFor(mounted, "undo").disabled).toBe(true));

  // someone else's change is read and drawn while the step is still out
  picks = [pickOf("02")];
  version += 1;
  render("en", 1);
  await vi.waitFor(() => {
    if (!isPicked(mounted, "02")) throw new Error("the change elsewhere was never drawn");
  });

  // the step's own re-read is unreadable, so the week that change brought is kept
  unreadableReads = true;
  release();
  await saying(mounted, t("en", "picksReadStale"));
  await saying(mounted, t("en", "undoWaitsForRead"));
  expect(buttonFor(mounted, "undo").disabled).toBe(true);
});
