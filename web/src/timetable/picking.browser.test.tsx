/// <reference types="@vitest/browser-playwright" />
/**
 * Picking a Group by clicking it, and un-picking it by clicking it again.
 *
 * A browser, because what is under test is a click, an effect and a re-render:
 * `renderToStaticMarkup` runs no effect and fires no handler, so `render.test.ts` can say
 * what ink looks like but not that clicking a block produces any. The API is stood in for
 * by a fake `fetch` holding one Variant in memory — the same seam `geometry.browser.test.tsx`
 * uses, because `web` reaches the domain only through the typed client.
 *
 * Fixture data is invented: 89-110 is a real BIU course number, the name and the times are
 * not, and no crawled data is committed to this repo (ADR-0006).
 */
import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../index.css";
import type { Offering } from "./catalog.ts";
import type { GroupPick } from "./picks.ts";
import { t } from "../i18n/strings.ts";
import { TimetableScreen } from "./TimetableScreen.tsx";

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
      // overlaps lecture 01 on Tuesday afternoon, so picking both is a Clash
      number: "03",
      lessonType: "תרגיל",
      lecturers: [],
      meetings: [{ semester: "fall", day: "tuesday", start: "16:00", end: "17:00" }],
    },
  ],
  exams: { known: false, sittings: [] },
};

/**
 * The Clash the API would find among these Picks, in the shape the contract sends. Spelled
 * out here rather than computed: what is under test is the screen's half of it — the red pen
 * and the count — and `findMeetingClashes` has its own tests in `core`.
 */
const clashBetween = (first: string, second: string) => ({
  kind: "meeting-meeting" as const,
  overlap: { semester: "fall", day: "tuesday", start: "16:00", end: "17:00" },
  first: {
    group: { courseNumber: "89-110", lessonType: "הרצאה", number: first },
    meeting: { semester: "fall", day: "tuesday", start: "15:00", end: "18:00" },
  },
  second: {
    group: { courseNumber: "89-110", lessonType: "תרגיל", number: second },
    meeting: { semester: "fall", day: "tuesday", start: "16:00", end: "17:00" },
  },
});

let host: HTMLElement | undefined;
let root: Root | undefined;
const realFetch = globalThis.fetch;

/** The Variant the fake API holds, and every request it was sent. */
let picks: GroupPick[] = [];
let sent: Array<{ method: string; pathname: string; body: unknown }> = [];
/** Set to make the next Timetable answer a refusal, the way a 409 arrives. */
let refuse: { reason: string; warnings: unknown[] } | undefined;
/**
 * Which revision the fake server's State File is, moved by every save it accepts. A save
 * that names another one is refused, exactly as the real server refuses it (#90) — so these
 * tests only pass while the screen is carrying the revision it was served and handing it
 * back on the next click.
 */
let version: number;
/**
 * Set to answer the next save as a file that changed under the page. The other writer's change
 * is a second Variant, `B`, so the screen's re-read of the file is something a test can see
 * land: the revision it brings is not drawn anywhere, and a click sent before it lands goes out
 * on the revision the refusal already spent (#219).
 */
let changedUnderneath: boolean;
/** What that refusal says clicking again would do (#104); nothing, as an older server sent, when unset. */
let reapplyNext: string | undefined;
/** The Variants the fake's file holds, as the answer lists them; none until another writer adds one. */
let variantsInFile: Array<{ name: string; primary: boolean }> | undefined;
/** The Variant every answer is about, as the server says it. */
let answerAbout: { variantName: string; variantPosition: number };
/**
 * Set to answer the next save with a body that is not JSON, at this status, **after** the fake
 * has accepted it — so a 200 here is a click that landed and whose answer nobody could read,
 * which is the case #231 is about.
 */
let unreadableSave: number | undefined;
/**
 * Set to answer the next save `save-revision-unreadable` **after** the fake has accepted it: the
 * write landed and the revision it brought back could not be read, which is #326's case.
 */
let unconfirmedSave: boolean;
/** Set to answer the next save with no view **after** the fake has accepted it (#414). */
let noViewSave: boolean;
/** Set to answer the next read of the Timetable with a body nobody can read, or a refusal (#218). */
let nextRead: "unreadable" | "refused" | undefined;
/** How many times the screen told its host that the file's revision may have moved. */
let edits: number;
/**
 * Holds the *read* of the Timetable open while the Catalog is served at once, which is the
 * window #111 is about: the screen asks for both in parallel, so the week is clickable
 * before the State File has been read.
 */
let readHeld: Promise<void> | undefined;

/**
 * Every exchange with the fake API, in the order the answers left it: what was asked, the
 * revision a save was based on, and the answer with the revision the file was at once it was
 * given. Printed by a failing wait in the external-edit test below (#219), so a failure there
 * says which request met which revision instead of only that a tile was not inked.
 */
let exchanges: string[] = [];
let startedAt = 0;

/** The exchanges as one block, for an error message. */
const traffic = (): string => `exchanges with the fake API:\n  ${exchanges.join("\n  ")}`;

/** Holds the next save open, so a test can look at the screen with one in flight. */
let saveHeld: Promise<void> | undefined;

/** Holds the next Timetable reads, and gives back the release. */
function holdTheRead(): () => void {
  let release = (): void => {};
  const promise = new Promise<void>((resolve) => {
    release = (): void => resolve();
  });
  readHeld = promise;
  return () => {
    readHeld = undefined;
    release();
  };
}

/**
 * Holds one save's **answer**, after the fake has accepted it and moved the file. That is the
 * only way to make a refusal resolve *before* the success that caused it, which is the order
 * a single `staleSave` boolean used to lose.
 */
let answerHeldFor: string | undefined;
let answerHeld: Promise<void> | undefined;

function holdTheAnswerFor(groupNumber: string): () => void {
  let release = (): void => {};
  const promise = new Promise<void>((resolve) => {
    release = (): void => resolve();
  });
  answerHeldFor = groupNumber;
  answerHeld = promise;
  return () => {
    answerHeldFor = undefined;
    answerHeld = undefined;
    release();
  };
}

/** The same, for the saves. */
function holdTheSaves(): () => void {
  let release = (): void => {};
  const promise = new Promise<void>((resolve) => {
    release = (): void => resolve();
  });
  saveHeld = promise;
  return () => {
    saveHeld = undefined;
    release();
  };
}

/**
 * How many times the Timetable itself has been read. Counted apart from every other GET,
 * because the header asks `/api/history` as it mounts and after each save: a plain GET count
 * would let one of those answer a claim about the screen re-reading the week.
 */
const timetableReads = (): number =>
  sent.filter(
    (request) => request.method === "GET" && request.pathname.startsWith("/api/timetable"),
  ).length;

/** The header's undo button. */
const undoButton = (mounted: HTMLElement): HTMLButtonElement => {
  const found = mounted.querySelector<HTMLButtonElement>('button[data-history="undo"]');
  if (found === null) throw new Error("the header has no undo button");
  return found;
};

/** How many times the header asked whether undo and redo are available. */
const availabilityAsks = (): number =>
  sent.filter((request) => request.method === "GET" && request.pathname === "/api/history")
    .length;

/** One of the fixture's Groups as a Pick, the way a State File on disk would hold it. */
function pickOf(groupNumber: string, lessonType = "הרצאה"): GroupPick {
  const group = OFFERING.groups.find(
    (candidate) => candidate.number === groupNumber && candidate.lessonType === lessonType,
  );
  if (group === undefined) throw new Error(`the fixture has no Group ${groupNumber}`);
  return {
    courseNumber: OFFERING.courseNumber,
    lessonType: group.lessonType,
    groupNumber: group.number,
    meetings: [...group.meetings],
  };
}

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

/**
 * One Variant, served the way `server/src/api.ts` serves it — including that a second Group
 * for a Lesson Type already picked replaces the first, which is the rule the screen relies
 * on rather than one it implements.
 */
beforeEach(() => {
  picks = [];
  sent = [];
  refuse = undefined;
  version = 0;
  changedUnderneath = false;
  reapplyNext = undefined;
  variantsInFile = undefined;
  answerAbout = { variantName: "A", variantPosition: 0 };
  unreadableSave = undefined;
  unconfirmedSave = false;
  noViewSave = false;
  nextRead = undefined;
  edits = 0;
  readHeld = undefined;
  saveHeld = undefined;
  answerHeldFor = undefined;
  answerHeld = undefined;
  exchanges = [];
  startedAt = performance.now();
  const answer = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);
    const { pathname } = new URL(url, location.href);
    if (!pathname.startsWith("/api/")) return realFetch(input as RequestInfo, init);

    const method = init?.method ?? "GET";
    const body = init?.body === undefined ? undefined : JSON.parse(String(init.body));
    sent.push({ method, pathname, body });

    if (pathname === "/api/workspace/changes") return json({ changeCount: 0 });
    // The header asks this as it mounts and after every save. Nothing here is about undo —
    // `../history.browser.test.tsx` is — but a fake that answered it with a Catalog would
    // leave the two buttons reading a body that is not an answer to their question.
    if (pathname === "/api/history") return json({ canUndo: picks.length > 0, canRedo: false });
    if (!pathname.startsWith("/api/timetable")) return json({ offerings: [OFFERING] });
    // only the read is held: a save the screen decides to send still goes through at once,
    // so a test can tell "nothing was sent" from "something was sent and is waiting"
    if (method === "GET" && readHeld !== undefined) await readHeld;
    if (method === "GET" && nextRead !== undefined) {
      const kind = nextRead;
      nextRead = undefined;
      return kind === "unreadable"
        ? new Response("<!doctype html>", { status: 200, headers: { "content-type": "text/html" } })
        : new Response(JSON.stringify({ reason: "state-file-unreadable", warnings: [] }), {
            status: 409,
            headers: { "content-type": "application/json" },
          });
    }
    if (refuse !== undefined) {
      return new Response(JSON.stringify(refuse), {
        status: 409,
        headers: { "content-type": "application/json" },
      });
    }

    if (method === "POST" || method === "DELETE") {
      if (saveHeld !== undefined) await saveHeld;
      const { basedOn } = body as { basedOn?: string };
      if (changedUnderneath) {
        changedUnderneath = false;
        // somebody else wrote the file, so the revision the page holds is not the file's
        version += 1;
        variantsInFile ??= [
          { name: "A", primary: true },
          { name: "B", primary: false },
        ];
        const reapply = reapplyNext === undefined ? {} : { reapply: reapplyNext };
        return new Response(JSON.stringify({ reason: "state-file-changed", warnings: [], ...reapply }), {
          status: 409,
          headers: { "content-type": "application/json" },
        });
      }
      if (basedOn !== `v${version}`) {
        // Refused the way the real server refuses it rather than thrown: `basedOn: undefined`
        // is the claim that there is no State File, and a 409 `state-file-changed` is the
        // answer #90's guard gives it. Throwing here would come back as "unreachable" and
        // hide the very notice #111 is about — so what the screen must never say is a
        // sentence this fake can actually produce.
        return new Response(JSON.stringify({ reason: "state-file-changed", warnings: [] }), {
          status: 409,
          headers: { "content-type": "application/json" },
        });
      }
      version += 1;

      // Held here, after the file has moved and before its Picks change: another save now
      // sees a revision it cannot match and is refused, while this one's effect stays
      // invisible until its answer is read. That is what makes a refusal readable *before*
      // the success that caused it, which is the order a single boolean used to lose.
      if (
        answerHeld !== undefined &&
        (body as { groupNumber?: string } | undefined)?.groupNumber === answerHeldFor
      ) {
        await answerHeld;
      }
    }

    if (method === "POST") {
      const pick = body as GroupPick;
      picks = [
        ...picks.filter(
          (held) =>
            held.courseNumber !== pick.courseNumber || held.lessonType !== pick.lessonType,
        ),
        pick,
      ];
    }
    if (method === "DELETE") {
      const slot = body as { courseNumber: string; lessonType: string };
      picks = picks.filter(
        (held) =>
          held.courseNumber !== slot.courseNumber || held.lessonType !== slot.lessonType,
      );
    }

    if (unconfirmedSave && (method === "POST" || method === "DELETE")) {
      unconfirmedSave = false;
      return new Response(JSON.stringify({ reason: "save-revision-unreadable", warnings: [] }), {
        status: 409,
        headers: { "content-type": "application/json" },
      });
    }
    if (unreadableSave !== undefined && (method === "POST" || method === "DELETE")) {
      const status = unreadableSave;
      unreadableSave = undefined;
      return new Response("<!doctype html>", { status, headers: { "content-type": "text/html" } });
    }

    if (noViewSave && (method === "POST" || method === "DELETE")) {
      noViewSave = false;
      return json({ noView: true, version: `v${version}`, warnings: [] });
    }

    // the two Groups that overlap in this fixture, once both are picked
    const clashes =
      picks.some((p) => p.lessonType === "הרצאה" && p.groupNumber === "01") &&
      picks.some((p) => p.lessonType === "תרגיל")
        ? [clashBetween("01", "03")]
        : [];

    return json({
      ...answerAbout,
      picks,
      clashes,
      version: `v${version}`,
      warnings: [],
      ...(variantsInFile === undefined ? {} : { variants: variantsInFile }),
    });
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await answer(input, init);
    const url = input instanceof Request ? input.url : String(input);
    const { pathname } = new URL(url, location.href);
    if (pathname.startsWith("/api/timetable")) {
      const method = init?.method ?? "GET";
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body));
      const basedOn = (body as { basedOn?: string } | undefined)?.basedOn;
      const group = (body as { groupNumber?: string } | undefined)?.groupNumber;
      exchanges.push(
        `${(performance.now() - startedAt).toFixed(1)}ms ${method} ${pathname}` +
          `${group === undefined ? "" : ` group ${group}`}` +
          `${method === "GET" ? "" : ` basedOn ${String(basedOn)}`}` +
          ` -> ${response.status}, file at v${version}`,
      );
    }
    return response;
  }) as typeof fetch;
});

/** The page's URL as the file started: the Semester shown is kept in it (#418), and must not leak. */
const urlAtStart = `${location.pathname}${location.search}${location.hash}`;

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  globalThis.fetch = realFetch;
  history.replaceState(null, "", urlAtStart);
});

/** Draws the screen; a higher change count is news that the folder changed, and is read again. */
function renderScreen(workspaceChanges: number, strict = false): void {
  const screen = (
    <TimetableScreen
      language="en"
      onLanguage={() => {}}
      onEdited={() => {
        edits += 1;
      }}
      today={TODAY}
      workspaceChanges={workspaceChanges}
    />
  );
  root?.render(strict ? <StrictMode>{screen}</StrictMode> : screen);
}

/**
 * The screen, with the Course chosen, so its Groups are on the week as options.
 *
 * `strict` mounts it the way `main.tsx` mounts the app, which double-invokes every effect:
 * the effect that sends a held click has to send it once and not twice, and nothing below a
 * real mount can say whether it does.
 */
async function openWeek(options: { strict?: boolean } = {}): Promise<HTMLElement> {
  const mounted = document.createElement("div");
  host = mounted;
  document.body.append(mounted);
  root = createRoot(mounted);
  renderScreen(0, options.strict);

  const chooser = await vi.waitFor(() => {
    const found = [...mounted.querySelectorAll("button")].find((button) =>
      button.textContent?.includes(OFFERING.courseNumber),
    );
    if (found === undefined) throw new Error("the Catalog served no Course to choose");
    return found;
  });
  chooser.click();
  await vi.waitFor(() => {
    if (mounted.querySelector(".day-column .tile") === null) {
      throw new Error("choosing the Course put no Meeting on the week");
    }
  });

  return mounted;
}

/**
 * The tile for one Group, found by the detail line `tileText` writes on it — the Lesson Type
 * as well as the number, because a Group is identified by both (GLOSSARY.md, "Group").
 */
function tileFor(
  mounted: HTMLElement,
  groupNumber: string,
  lessonType = "Lecture",
): HTMLElement {
  const detail = `89-110 · ${lessonType} · ${groupNumber}`;
  const found = [...mounted.querySelectorAll<HTMLElement>(".day-column .tile")].find((tile) =>
    tile.textContent?.includes(detail),
  );
  if (found === undefined) throw new Error(`no tile reading "${detail}"`);
  return found;
}

it("picks a Group when its block is clicked, and draws it in ink", async () => {
  const mounted = await openWeek();
  expect(tileFor(mounted, "01").classList.contains("is-picked")).toBe(false);

  tileFor(mounted, "01").click();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) {
      throw new Error("the Group was clicked and the block is still pencil");
    }
  });
  const recorded = sent.find((request) => request.method === "POST");
  expect(recorded?.pathname).toBe("/api/timetable/2027/fall/picks");
  // the snapshot of the Group's Meetings travels with the Pick (GLOSSARY.md, "Pick")
  expect(recorded?.body).toMatchObject({
    courseNumber: "89-110",
    groupNumber: "01",
    meetings: [{ semester: "fall", day: "tuesday", start: "15:00", end: "18:00" }],
  });
  expect(mounted.textContent).toContain(t("en", "picksCountOne"));
});

it("removes the Pick when the picked block is clicked again", async () => {
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("not picked");
  });

  tileFor(mounted, "01").click();

  await vi.waitFor(() => {
    if (tileFor(mounted, "01").classList.contains("is-picked")) {
      throw new Error("the Pick was clicked again and the block is still ink");
    }
  });
  expect(sent.some((request) => request.method === "DELETE")).toBe(true);
  expect(mounted.textContent).toContain(t("en", "picksNone"));
});

it("replaces the Pick when another Group of the same Lesson Type is clicked", async () => {
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("not picked");
  });

  tileFor(mounted, "02").click();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "02").classList.contains("is-picked")) {
      throw new Error("the second Group was clicked and is still pencil");
    }
  });
  // one Pick per Lesson Type per Offering: the first is gone rather than kept beside it
  expect(tileFor(mounted, "01").classList.contains("is-picked")).toBe(false);
  expect(mounted.textContent).toContain(t("en", "picksCountOne"));
});

/**
 * The Clash, drawn. `core` finds it, the API sends it and `week.ts` turns it into keys — all
 * three have their own tests — and this is the join none of them can see: that the keys
 * reach the right tiles, and that the count reaches the hint line.
 */
it("draws a Pick that Clashes in red pen, and still keeps it", async () => {
  const mounted = await openWeek();

  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("not picked");
  });
  tileFor(mounted, "03", "Tirgul").click();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-clashing")) {
      throw new Error("the second Pick overlaps the first and is not in red pen");
    }
  });
  // both sides of the Clash are marked, because a Group is picked whole and the student
  // has to see which one to change
  expect(tileFor(mounted, "01").classList.contains("is-clashing")).toBe(true);
  // and nothing was refused: both are still Picks, and the Clash is counted as a Warning
  expect(tileFor(mounted, "01").classList.contains("is-picked")).toBe(true);
  expect(tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")).toBe(true);
  expect(mounted.textContent).toContain(t("en", "picksCount", { count: 2 }));
  expect(mounted.textContent).toContain(t("en", "clashesCountOne"));
});

/**
 * The external-edit guard as the student meets it (#90): the file changed under the page, the
 * click was refused rather than allowed to overwrite whoever else's edit, and the screen says
 * so and shows the file as it now is — it does not blank the week it can still see.
 */
// #219: this flaked, about once in 150 runs under load. The second click went out before the
// re-read had landed, on the revision the refusal had already spent, and was refused again —
// 28ms after the fake had *answered* that re-read, so waiting for the answer is not enough. It
// now waits for the re-read to be drawn (the other writer's Variant `B`). If it fails again,
// read the exchanges its error prints and, in CI, the `browser-test-output` artifact (ci.yml)
// before re-running it.
it("says a click was not saved when the file changed under the page, and keeps the week", async () => {
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("not picked");
  });
  // the Timetable's own reads: the header asks `/api/history` on its own schedule, and a
  // count that included those could be satisfied by one of them rather than by the re-read
  const readsBefore = timetableReads();

  changedUnderneath = true;
  tileFor(mounted, "03", "Tirgul").click();

  await vi.waitFor(() => {
    if (!(mounted.textContent ?? "").includes(t("en", "picksStale"))) {
      throw new Error(`a refused save said nothing to the student\n${traffic()}`);
    }
  });
  // the Pick that is in the file is still drawn: a refusal costs nothing already there
  expect(tileFor(mounted, "01").classList.contains("is-picked"), traffic()).toBe(true);
  expect(mounted.textContent, traffic()).toContain(t("en", "picksCountOne"));
  // and the screen re-read, so what it shows is the file rather than its own memory of it —
  // the other writer's Variant included. Waited for, not merely sent: until it is drawn the
  // page still holds the revision this refusal spent, and the click below would be refused on
  // it again. That window is the page's, not this test's (`settle` in TimetableScreen.tsx).
  expect(timetableReads(), traffic()).toBeGreaterThan(readsBefore);
  await vi.waitFor(() => {
    if (mounted.querySelector('[role="tab"][data-variant="B"]') === null) {
      throw new Error(`the re-read never showed the file as it now is\n${traffic()}`);
    }
  });

  // The notice is the account of *that* click, so the next click is what retires it — not a
  // later success, which may be another click's answer entirely (#111).
  tileFor(mounted, "03", "Tirgul").click();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) {
      throw new Error(`clicking again after a refusal saved nothing\n${traffic()}`);
    }
  });
  expect(mounted.textContent, traffic()).not.toContain(t("en", "picksStale"));
});

/**
 * #104: the refusal says what clicking again would do to the file as it now is, and the screen says
 * that rather than the bare sentence. The click is not re-sent: the student makes it again or not.
 */
it.each([
  ["still-possible", "picksStaleStillPossible"],
  ["already-done", "picksStaleAlreadyDone"],
  ["conflicts-now", "picksStaleConflicts"],
] as const)("says a refused click is %s when the refusal says so", async (reapply, sentence) => {
  const mounted = await openWeek();
  changedUnderneath = true;
  reapplyNext = reapply;
  tileFor(mounted, "01").click();

  await waitForText(mounted, t("en", sentence));
  expect(mounted.textContent, traffic()).not.toContain(t("en", "picksStale"));
  // the re-read lands and draws the other writer's Variant, and the click was not sent again
  await vi.waitFor(() => {
    if (mounted.querySelector('[role="tab"][data-variant="B"]') === null) throw new Error(traffic());
  });
  expect(sent.filter((request) => request.method === "POST").length, traffic()).toBe(1);
  expect(tileFor(mounted, "01").classList.contains("is-picked"), traffic()).toBe(false);
  // and only the one that would still work is offered again (#409)
  expect(reapplyButton(mounted) !== null).toBe(reapply === "still-possible");
});

/** The button that offers a refused Pick again (#409), while it is offered. */
const reapplyButton = (mounted: HTMLElement): HTMLButtonElement | null =>
  mounted.querySelector<HTMLButtonElement>("button[data-reapply]");

const offered = (mounted: HTMLElement): Promise<HTMLButtonElement> =>
  vi.waitFor(() => {
    const found = reapplyButton(mounted);
    if (found === null) throw new Error(`the refused Pick was never offered again\n${traffic()}`);
    return found;
  });

/** Waits for the other writer's Variant, which only the re-read a refusal asks for brings. */
const rereadDrawn = (mounted: HTMLElement): Promise<void> =>
  vi.waitFor(() => {
    if (mounted.querySelector('[role="tab"][data-variant="B"]') === null) {
      throw new Error(`the re-read was never drawn\n${traffic()}`);
    }
  });

const saves = () => sent.filter((request) => request.method === "POST" || request.method === "DELETE");

/**
 * #409: the offer's button sends the refused click again, once, on the revision the re-read brought —
 * at once when that re-read is drawn, and held for it when pressed sooner.
 */
it.each([
  ["after the re-read is drawn", false],
  ["before the re-read lands", true],
] as const)("applies a refused Pick again when its offer is pressed %s", async (_when, early) => {
  const mounted = await openWeek();
  const release = early ? holdTheRead() : undefined;
  changedUnderneath = true;
  reapplyNext = "still-possible";
  tileFor(mounted, "01").click();
  const button = await offered(mounted);
  if (!early) await rereadDrawn(mounted);

  button.focus();
  button.click();
  // the press takes the button away, and focus stays with the sentences it was among
  await vi.waitFor(() => {
    if (reapplyButton(mounted) !== null) throw new Error("the offer outlived its press");
  });
  expect(document.activeElement).toBe(mounted.querySelector('[role="status"]'));
  if (early) {
    await waitForText(mounted, t("en", "picksHeldForReread"));
    expect(saves().length, traffic()).toBe(1);
    release?.();
  }

  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error(`not applied\n${traffic()}`);
  });
  const [refused, again, ...more] = saves();
  expect(more).toEqual([]);
  expect(refused?.body).toMatchObject({ groupNumber: "01", basedOn: "v0" });
  expect(again?.body).toEqual({ ...(refused?.body as object), basedOn: "v1" });
  // it was the next click, so it retired the refusal and the offer with it
  expect(reapplyButton(mounted)).toBeNull();
  expect(mounted.textContent).not.toContain(t("en", "picksStaleStillPossible"));
});

it("offers a refused removal again as a removal", async () => {
  picks = [pickOf("01")];
  const mounted = await openWeek();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("not read");
  });
  changedUnderneath = true;
  reapplyNext = "still-possible";
  tileFor(mounted, "01").click();
  await rereadDrawn(mounted);
  (await offered(mounted)).click();

  await vi.waitFor(() => {
    if (tileFor(mounted, "01").classList.contains("is-picked")) throw new Error(`not removed\n${traffic()}`);
  });
  expect(saves()).toMatchObject([
    { method: "DELETE", body: { basedOn: "v0" } },
    { method: "DELETE", body: { basedOn: "v1" } },
  ]);
});

/** A removal is sent by Lesson Type, so it would remove whichever Group is picked there by now. */
it("withdraws the offer of a removal once another Group is picked in its place", async () => {
  picks = [pickOf("01")];
  const mounted = await openWeek();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("not read");
  });
  const release = holdTheRead();
  changedUnderneath = true;
  reapplyNext = "still-possible";
  tileFor(mounted, "01").click();
  await offered(mounted);

  picks = [pickOf("02")];
  release();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "02").classList.contains("is-picked")) throw new Error("the re-read was never drawn");
  });
  expect(reapplyButton(mounted)).toBeNull();
});

/** The offer expires on the student's next click, whatever is clicked; none of these waits for an answer. */
it.each([
  ["another Group", (mounted: HTMLElement) => tileFor(mounted, "02").click()],
  [
    "an edit that is not a Pick",
    (mounted: HTMLElement) =>
      mounted.querySelector<HTMLButtonElement>('button[data-variant-action="duplicate"]')!.click(),
  ],
  ["undo", (mounted: HTMLElement) => undoButton(mounted).click()],
  [
    "another Variant",
    (mounted: HTMLElement) => mounted.querySelector<HTMLButtonElement>('[role="tab"][data-variant="B"]')!.click(),
  ],
] as const)("withdraws the offer when the next click is on %s", async (_what, click) => {
  picks = [pickOf("03", "תרגיל")];
  const mounted = await openWeek();
  changedUnderneath = true;
  reapplyNext = "still-possible";
  tileFor(mounted, "01").click();
  await rereadDrawn(mounted);
  await offered(mounted);
  await vi.waitFor(() => {
    if (undoButton(mounted).disabled) throw new Error("undo never became available");
  });

  // nothing the click asks for is answered, so only the click itself can have withdrawn the offer
  holdTheSaves();
  holdTheRead();
  click(mounted);
  await vi.waitFor(() => {
    if (reapplyButton(mounted) !== null) throw new Error("the offer outlived the next click");
  });
});

/** Two clicks can be in flight at once: the refusal said is the latest, so the offer is its or nobody's. */
it("withdraws an offer when a click already in flight is refused without one", async () => {
  const mounted = await openWeek();
  const releaseSaves = holdTheSaves();
  tileFor(mounted, "01").click();
  tileFor(mounted, "03", "Tirgul").click();
  await vi.waitFor(() => {
    if (saves().length !== 2) throw new Error("the two clicks were never sent");
  });
  // the first is refused as still possible, the second on the same spent revision with nothing said
  changedUnderneath = true;
  reapplyNext = "still-possible";
  releaseSaves();

  await waitForText(mounted, FILE_CHANGED);
  await rereadDrawn(mounted);
  expect(mounted.textContent).not.toContain(t("en", "picksStaleStillPossible"));
  expect(reapplyButton(mounted)).toBeNull();
});

/** Two Variants may share a name (#322), so the second row is told apart by its position alone. */
it.each([
  ["B", 1],
  ["A", 1],
] as const)("offers nothing on Variant %s at %i for a Pick refused on the one before it", async (name, position) => {
  variantsInFile = [
    { name: "A", primary: true },
    { name, primary: false },
  ];
  const mounted = await openWeek();
  const tabs = await vi.waitFor(() => {
    const found = [...mounted.querySelectorAll<HTMLButtonElement>('[role="tab"][data-variant]')];
    if (found.length !== 2) throw new Error("the Variants were never drawn");
    return found;
  });
  const releaseSaves = holdTheSaves();
  changedUnderneath = true;
  reapplyNext = "still-possible";
  tileFor(mounted, "01").click();
  answerAbout = { variantName: name, variantPosition: position };
  tabs[position]!.click();
  await vi.waitFor(() => {
    if (tabs[position]!.getAttribute("aria-selected") !== "true") throw new Error("the tab was never shown");
  });

  releaseSaves();
  await waitForText(mounted, t("en", "picksStaleStillPossible"));
  expect(reapplyButton(mounted)).toBeNull();
});

it("offers no other refused edit again, though it would still work", async () => {
  variantsInFile = [{ name: "A", primary: true }];
  const mounted = await openWeek();
  const duplicate = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLButtonElement>('button[data-variant-action="duplicate"]:not([disabled])');
    if (found === null) throw new Error("the Variant was never drawn");
    return found;
  });
  changedUnderneath = true;
  reapplyNext = "still-possible";
  duplicate.click();

  await waitForText(mounted, t("en", "picksStaleStillPossible"));
  expect(reapplyButton(mounted)).toBeNull();
});

/** The refused answer the screen has to say something honest about. */
it("says the folder is not a workspace rather than that nothing is picked", async () => {
  const mounted = await openWeek();

  refuse = { reason: "workspace-not-ready", warnings: [] };
  tileFor(mounted, "01").click();

  await vi.waitFor(() => {
    if (!(mounted.textContent ?? "").includes(t("en", "workspaceNotReady"))) {
      throw new Error("the refusal reached the screen as something else");
    }
  });
  expect(mounted.textContent).not.toContain(t("en", "picksNone"));
});

/**
 * #229 as the student meets it: the State File read perfectly well and the save could not first
 * make its backup. The sentence says that and nothing else — not that the saved Picks could not
 * be read, which was what this refusal used to reach.
 */
it("says a click was not saved for want of a backup, and not that the picks are unreadable", async () => {
  const mounted = await openWeek();

  refuse = { reason: "backup-refused", warnings: [] };
  tileFor(mounted, "01").click();

  await waitForText(mounted, t("en", "picksBackupRefused"));
  expect(mounted.textContent).not.toContain(t("en", "picksUnreadable"));
});

/**
 * #231: a click whose answer arrived and could not be read. Driven as a **200** after the fake
 * accepted the Pick, so the click landed and nobody can tell from the answer — which is why the
 * sentence may say neither that it was saved nor that it was not, and why the page goes and
 * looks: the week is read again, the undo buttons are asked about, and the header is told the
 * revision may have moved. Exactly what a step whose answer could not be read does (#206).
 */
it("says whether a click was saved is not known, and goes and looks, when its answer is unreadable", async () => {
  const mounted = await openWeek();
  const readsBefore = timetableReads();
  const asksBefore = availabilityAsks();

  unreadableSave = 200;
  tileFor(mounted, "01").click();

  await waitForText(mounted, t("en", "picksSaveAnswerUnreadable"));
  // By key, not by a fragment of English: the first and the last two are every sentence that
  // says the click was not saved, and the middle two say something could not be read (#252).
  for (const claim of [
    "picksStale",
    "picksUnreadable",
    "picksAnswerUnreadable",
    "picksBackupRefused",
    "picksHeldLost",
  ] as const) {
    expect(mounted.textContent, `${claim} claims what this page cannot know`).not.toContain(
      t("en", claim),
    );
  }
  await vi.waitFor(() => {
    if (timetableReads() <= readsBefore) throw new Error("the week was never read again");
    if (availabilityAsks() <= asksBefore) throw new Error("the undo buttons were never asked");
    if (edits === 0) throw new Error("the header was never told the revision may have moved");
    // the click landed, and the re-read is what shows it
    if (!tileFor(mounted, "01").classList.contains("is-picked")) {
      throw new Error("the re-read never drew the Pick the file holds");
    }
  });
  // the account outlives the re-read: it is about the click, not about the week
  expect(mounted.textContent).toContain(t("en", "picksSaveAnswerUnreadable"));
});

/**
 * #334: a click made after a save was refused `state-file-changed` and before the re-read that
 * refusal asked for has been applied. The re-read is held open, as PR #333's capture held it for
 * 200 ms; the click used to go out at once on the revision the refusal had spent, and be refused
 * again. It is held instead, and sent on the revision the re-read brings.
 */
it("holds a click made while a refusal's re-read is in flight, and sends it on the revision it brings", async () => {
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("not picked");
  });

  changedUnderneath = true;
  const release = holdTheRead();
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksStale"));
  const refusedSaves = sent.filter((request) => request.method === "POST").length;

  // the re-read is out and held; this click is made on the week the refusal left
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  // nothing was sent on the spent revision
  expect(sent.filter((request) => request.method === "POST").length, traffic()).toBe(refusedSaves);

  release();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) {
      throw new Error(`the held click never landed\n${traffic()}`);
    }
  });
  const posts = sent.filter((request) => request.method === "POST");
  expect(posts.length, traffic()).toBe(refusedSaves + 1);
  // on the revision the re-read brought, which is the file's now
  expect((posts.at(-1)?.body as { basedOn?: string }).basedOn, traffic()).toBe(`v${version - 1}`);
  expect(mounted.textContent).not.toContain(t("en", "picksHeldForReread"));
  expect(mounted.textContent).not.toContain(t("en", "picksStale"));
});

/**
 * #345: a click made once that re-read is drawn, while the edit held for it is still being saved.
 * It used to go out at once on the revision the held edit was spending, and be refused; it is held
 * behind it, and sent on the revision its answer brings.
 */
it("holds a click made while a held edit is still being saved, and sends it after", async () => {
  const mounted = await openWeek();

  changedUnderneath = true;
  const releaseRead = holdTheRead();
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "picksStale"));
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));

  // the held edit goes out on the re-read, lands, and its answer is held open
  const releaseAnswer = holdTheAnswerFor("03");
  releaseRead();
  await vi.waitFor(() => {
    if (sent.filter((request) => request.method === "POST").length < 2) throw new Error("the held edit was never sent");
  });
  await vi.waitFor(() => {
    if (mounted.textContent?.includes(t("en", "picksHeldForReread"))) throw new Error("the re-read was never drawn");
  });

  tileFor(mounted, "02").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  expect(sent.filter((request) => request.method === "POST").length, traffic()).toBe(2);

  releaseAnswer();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "02").classList.contains("is-picked")) throw new Error(`the click was not saved\n${traffic()}`);
  });
  expect(sent.filter((request) => request.method === "POST").map((request) => request.body)).toMatchObject([
    { groupNumber: "01", basedOn: "v0" },
    { groupNumber: "03", basedOn: "v1" },
    { groupNumber: "02", basedOn: "v2" },
  ]);
  expect(mounted.textContent).not.toContain(t("en", "picksStale"));
});

/** …and when the held edit's answer has no view, the click behind it waits for the re-read that brings one. */
it("holds a click behind a held edit answered with no view until the re-read lands", async () => {
  const mounted = await openWeek();

  changedUnderneath = true;
  const releaseRead = holdTheRead();
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "picksStale"));
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));

  noViewSave = true;
  const releaseAnswer = holdTheAnswerFor("03");
  releaseRead();
  await vi.waitFor(() => {
    if (sent.filter((request) => request.method === "POST").length < 2) throw new Error("the held edit was never sent");
  });
  await vi.waitFor(() => {
    if (mounted.textContent?.includes(t("en", "picksHeldForReread"))) throw new Error("the re-read was never drawn");
  });

  tileFor(mounted, "02").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  releaseAnswer();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "02").classList.contains("is-picked")) throw new Error(`the click was not saved\n${traffic()}`);
  });
  expect(sent.filter((request) => request.method === "POST").map((request) => request.body)).toMatchObject([
    { groupNumber: "01", basedOn: "v0" },
    { groupNumber: "03", basedOn: "v1" },
    { groupNumber: "02", basedOn: "v2" },
  ]);
  expect(mounted.textContent).not.toContain(t("en", "picksStale"));
});

/** …and one held while the re-read then fails is said to be not saved, never dropped in silence. */
it("says a click held for a refusal's re-read was not saved when that re-read fails", async () => {
  const mounted = await openWeek();

  changedUnderneath = true;
  const release = holdTheRead();
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "picksStale"));

  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  const postsBefore = sent.filter((request) => request.method === "POST").length;

  refuse = { reason: "state-file-unreadable", warnings: [] };
  release();

  await waitForText(mounted, t("en", "picksHeldLost"));
  expect(sent.filter((request) => request.method === "POST").length, traffic()).toBe(postsBefore);
  expect(mounted.textContent).not.toContain(t("en", "picksHeldForReread"));
});

/**
 * #218, as the maintainer ruled it: a re-read whose answer nobody can read keeps the week the page
 * had read, with a sentence saying it is the last read — the page learned nothing from it. A
 * refused re-read still replaces the week, because from that the page did learn something.
 */
it("keeps the week it read, labelled as the last read, when a re-read's answer is unreadable", async () => {
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("not picked");
  });

  nextRead = "unreadable";
  changedUnderneath = true;
  tileFor(mounted, "03", "Tirgul").click();

  await waitForText(mounted, t("en", "picksReadStale"));
  // the week is still there, as it was read
  expect(tileFor(mounted, "01").classList.contains("is-picked"), traffic()).toBe(true);
  expect(mounted.textContent).toContain(t("en", "picksCountOne"));
  expect(mounted.textContent).not.toContain(t("en", "picksAnswerUnreadable"));
});

it("replaces the week when a re-read is refused, and says why", async () => {
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("not picked");
  });

  nextRead = "refused";
  changedUnderneath = true;
  tileFor(mounted, "03", "Tirgul").click();

  await waitForText(mounted, t("en", "picksUnreadable"));
  expect(tileFor(mounted, "01").classList.contains("is-picked")).toBe(false);
  expect(mounted.textContent).not.toContain(t("en", "picksReadStale"));
});

it("reports a click held for a re-read as not sent when that re-read is unreadable, and never re-sends it", async () => {
  const mounted = await openWeek();

  changedUnderneath = true;
  const release = holdTheRead();
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "picksStale"));
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  const postsBefore = sent.filter((request) => request.method === "POST").length;

  nextRead = "unreadable";
  release();

  await waitForText(mounted, t("en", "picksHeldLost"));
  await waitForText(mounted, t("en", "picksReadStale"));
  expect(sent.filter((request) => request.method === "POST").length, traffic()).toBe(postsBefore);
});

/**
 * #218 for clicks held before the first read: one is sent, its answer is unreadable, and the
 * re-read that asks for comes back unreadable too, so the week is kept. The clicks still waiting
 * are reported as not sent — never left waiting in silence, and never sent later on whatever the
 * next read brings.
 */
it("reports clicks held before the first read as not sent when the re-read after one is unreadable", async () => {
  const releaseRead = holdTheRead();
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, STILL_LOADING);

  const releaseSaves = holdTheSaves();
  unreadableSave = 200;
  releaseRead();
  await vi.waitFor(() => {
    if (sent.filter((request) => request.method === "POST").length === 0) {
      throw new Error("the first held click was never sent");
    }
  });
  // the re-read the unreadable answer asks for is unreadable as well
  nextRead = "unreadable";
  releaseSaves();

  await waitForText(mounted, t("en", "picksHeldLost"));
  await waitForText(mounted, t("en", "picksReadStale"));
  // only the first was ever sent
  expect(sent.filter((request) => request.method === "POST").length, traffic()).toBe(1);
});

/** #334 still holds while a week kept by an earlier unreadable re-read (#218) is on screen. */
it("holds a click for a refusal's re-read even while a kept week is on screen", async () => {
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("not picked");
  });
  nextRead = "unreadable";
  changedUnderneath = true;
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksReadStale"));

  // the kept week's revision is spent, so this is refused, and its re-read is held open
  const release = holdTheRead();
  const refusedBefore = exchanges.filter((line) => line.includes("-> 409")).length;
  tileFor(mounted, "03", "Tirgul").click();
  await vi.waitFor(() => {
    if (exchanges.filter((line) => line.includes("-> 409")).length === refusedBefore) {
      throw new Error(`the click on the kept week was never refused\n${traffic()}`);
    }
  });
  await waitForText(mounted, t("en", "picksStale"));
  const postsBefore = sent.filter((request) => request.method === "POST").length;
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  expect(sent.filter((request) => request.method === "POST").length, traffic()).toBe(postsBefore);

  release();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) {
      throw new Error(`the held click never landed\n${traffic()}`);
    }
  });
});

/**
 * #326: a save that was made and whose revision the Workspace could not hand back readably. The
 * fake accepts the Pick and then refuses as the real server does, so the click landed — and the
 * sentence must not say nothing changed, the week must stay, and the page goes and re-reads it.
 */
it("says a save may have landed, keeps the week and re-reads it, when its revision is unreadable", async () => {
  const mounted = await openWeek();
  const readsBefore = timetableReads();

  unconfirmedSave = true;
  tileFor(mounted, "01").click();

  await waitForText(mounted, t("en", "saveUnconfirmed"));
  // every sentence that says nothing changed, or that the picks could not be read
  for (const claim of ["picksStale", "picksUnreadable", "picksBackupRefused", "picksHeldLost"] as const) {
    expect(mounted.textContent, `${claim} claims what this page cannot know`).not.toContain(
      t("en", claim),
    );
  }
  await vi.waitFor(() => {
    if (timetableReads() <= readsBefore) throw new Error("the week was never read again");
    if (edits === 0) throw new Error("the header was never told the revision may have moved");
    // the click landed, and the re-read is what shows it
    if (!tileFor(mounted, "01").classList.contains("is-picked")) {
      throw new Error("the re-read never drew the Pick the file holds");
    }
  });
  expect(mounted.textContent).toContain(t("en", "saveUnconfirmed"));
});

/**
 * #111, the window itself: the Catalog is served at once and the read of the State File is
 * held, so the week is on screen and clickable before the Picks are known.
 *
 * A browser and not a unit test of the reducer, because what is wrong is the join — which
 * revision a click claims, and whether a tile the page has not read reads as unpicked. Only
 * a mounted screen with two answers arriving at different times has both halves.
 */
const STILL_LOADING = t("en", "picksHeld");
const NOT_SAVED = t("en", "picksHeldLost");
const FILE_CHANGED = t("en", "picksStale");

/** Waits for a sentence to reach the screen, and says which one was missing when it does not. */
async function waitForText(mounted: HTMLElement, wanted: string): Promise<void> {
  await vi.waitFor(() => {
    if (!(mounted.textContent ?? "").includes(wanted)) {
      throw new Error(`the screen never said "${wanted}"`);
    }
  });
}

/**
 * How a tile is actually drawn, so a class nothing styles cannot pass for a state.
 *
 * `opacity` is asserted as well as the border because dimming the tile is the tempting way to
 * draw "not read yet" and it takes the 11px detail line below 3:1 with it: the state has to
 * be carried by the border, not by fading the words.
 */
const drawnAs = (tile: HTMLElement): { border: string; colour: string; opacity: number } => {
  const style = getComputedStyle(tile);
  return {
    border: style.borderTopStyle,
    colour: style.borderTopColor,
    opacity: Number(style.opacity),
  };
};

it("draws a Group as neither picked nor unpicked while the Picks are still loading", async () => {
  const release = holdTheRead();
  const mounted = await openWeek();
  const unread = tileFor(mounted, "01");

  // unknowable rather than false: no ink, no pencil, and `mixed` rather than `false` —
  // the page has not read the file and says so instead of guessing
  expect(unread.classList.contains("is-unread")).toBe(true);
  expect(unread.classList.contains("is-picked")).toBe(false);
  expect(unread.getAttribute("aria-pressed")).toBe("mixed");
  expect(unread.getAttribute("aria-busy")).toBe("true");
  // and it is *drawn* as neither, not merely classed as neither
  const asUnread = drawnAs(unread);
  expect(asUnread.border).toBe("dotted");
  expect(asUnread.opacity).toBe(1);

  release();

  // once the Picks are read, the same Group is the pencil option it turns out to be
  await vi.waitFor(() => {
    if (tileFor(mounted, "01").classList.contains("is-unread")) {
      throw new Error("the Picks arrived and the week is still unread");
    }
  });
  const pencil = tileFor(mounted, "01");
  expect(pencil.getAttribute("aria-pressed")).toBe("false");
  expect(pencil.getAttribute("aria-busy")).toBe("false");
  const asPencil = drawnAs(pencil);
  expect(asPencil.border).toBe("dashed");
  expect(asPencil.opacity).toBe(1);
  // two properties apart, as this week's states are required to be
  expect(asUnread.colour).not.toBe(asPencil.colour);
});

it("holds a click made before the Picks arrived, says so, and saves it on the revision they bring", async () => {
  const release = holdTheRead();
  const mounted = await openWeek();

  tileFor(mounted, "01").click();

  // nothing is sent on a revision nobody has read: `basedOn: undefined` is the claim that
  // there is no State File, and the guard would refuse it as a file that changed (#90)
  await waitForText(mounted, STILL_LOADING);
  expect(sent.filter((request) => request.method !== "GET")).toEqual([]);

  release();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) {
      throw new Error("the held click never reached the file");
    }
  });
  // the revision the first answer carried, not `undefined`
  const recorded = sent.filter((request) => request.method === "POST");
  expect(recorded).toHaveLength(1);
  expect(recorded[0]?.body).toMatchObject({ groupNumber: "01", basedOn: "v0" });
  // and the student was never sent looking for a change that never happened
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
  expect(mounted.textContent).not.toContain(STILL_LOADING);
  expect(mounted.textContent).toContain(t("en", "picksCountOne"));
});

/**
 * A `mixed` tile does not change state when it is clicked and nothing moves focus, so a
 * screen-reader user has no way to tell a held click from a lost one unless the notice is
 * announced. Every sentence that accounts for a click lives in one live region.
 */
it("puts the account of a click in a live region, so it is announced", async () => {
  const release = holdTheRead();
  const mounted = await openWeek();

  tileFor(mounted, "01").click();
  await waitForText(mounted, STILL_LOADING);

  const region = mounted.querySelector('[role="status"]');
  expect(region?.textContent).toContain(STILL_LOADING);
  release();
  // and the count that replaces it is announced by the same region
  await vi.waitFor(() => {
    if (!(region?.textContent ?? "").includes(t("en", "picksCountOne"))) {
      throw new Error("the region never carried what became of the click");
    }
  });
});

/**
 * The half that predates #90: a click on a Group the file already picks used to send a POST,
 * because `picks` fell back to `[]` and every tile read as unpicked. There is nothing to
 * send — the file already says what the click asked for — so nothing is sent, and the ink
 * the student wanted is what they get.
 */
it("sends nothing at all for a held click on a Group the file already picks", async () => {
  picks = [pickOf("01")];
  const release = holdTheRead();
  const mounted = await openWeek();

  tileFor(mounted, "01").click();
  await waitForText(mounted, STILL_LOADING);

  release();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) {
      throw new Error("the Pick in the file never reached the week");
    }
  });
  await vi.waitFor(() => {
    if ((mounted.textContent ?? "").includes(STILL_LOADING)) {
      throw new Error("the click is still said to be waiting");
    }
  });
  expect(sent.filter((request) => request.method !== "GET")).toEqual([]);
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
  // and the Pick was not replaced by itself: one Pick, the one that was already there
  expect(mounted.textContent).toContain(t("en", "picksCountOne"));
});

/**
 * Two clicks in the window are two Picks, in the order they were made — each on the revision
 * the one before it produced. A queue rather than a last-click-wins, because dropping the
 * first silently is the failure this ticket is about.
 */
it("saves several held clicks in order, each on the revision the one before produced", async () => {
  const release = holdTheRead();
  const mounted = await openWeek();

  tileFor(mounted, "01").click();
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, STILL_LOADING);

  release();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) {
      throw new Error("the second held click never reached the file");
    }
  });
  expect(tileFor(mounted, "01").classList.contains("is-picked")).toBe(true);
  const recorded = sent.filter((request) => request.method === "POST");
  expect(recorded.map((request) => request.body)).toMatchObject([
    { groupNumber: "01", basedOn: "v0" },
    { groupNumber: "03", basedOn: "v1" },
  ]);
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
  expect(mounted.textContent).toContain(t("en", "picksCount", { count: 2 }));
});

/**
 * And when the Picks never arrive there is no revision to save on and no week to reconcile
 * against, so the held click is dropped — but said, because a click that vanishes without a
 * word is exactly what this ticket was filed about.
 */
it("says a held click was not saved when the Picks could not be read at all", async () => {
  const release = holdTheRead();
  const mounted = await openWeek();

  tileFor(mounted, "01").click();
  await waitForText(mounted, STILL_LOADING);

  refuse = { reason: "state-file-unreadable", warnings: [] };
  release();

  await waitForText(mounted, NOT_SAVED);
  expect(sent.filter((request) => request.method !== "GET")).toEqual([]);
  // the refusal it is, and not the one about a file that changed
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
});

/**
 * A held click belongs to the week it was made on. One State File holds every Semester, so
 * its revision would accept a Pick saved into a Semester the student has left — and the Picks
 * of the week now on screen are not the ones this click has to be reconciled against either.
 * So the answer it was waiting for never comes, and it is dropped and said rather than
 * applied somewhere it was never aimed.
 */
it("drops a held click when the screen is asked about another week, and says so", async () => {
  const release = holdTheRead();
  const mounted = await openWeek();

  tileFor(mounted, "01").click();
  await waitForText(mounted, STILL_LOADING);

  // the same mounted screen, now showing the Spring Semester (#418)
  mounted.querySelector<HTMLButtonElement>('[role="tab"][data-semester="spring"]')!.click();
  release();

  await waitForText(mounted, NOT_SAVED);
  expect(sent.filter((request) => request.method !== "GET")).toEqual([]);
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
  expect(mounted.textContent).not.toContain(STILL_LOADING);
});

/**
 * `main.tsx` wraps the app in `StrictMode`, so every *mount* effect runs twice — including the
 * two that ask the API. This is the screen mounted the way the app mounts it, with the held
 * click still landing exactly once.
 *
 * It is deliberately **not** the test of the effect that sends a held click: that one is not a
 * mount effect, so `StrictMode` never double-invokes it. What guards it is the test below.
 */
it("holds and sends a click once when mounted the way the app mounts it", async () => {
  const release = holdTheRead();
  const mounted = await openWeek({ strict: true });

  tileFor(mounted, "01").click();
  await waitForText(mounted, STILL_LOADING);

  release();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) {
      throw new Error("the held click never reached the file");
    }
  });
  expect(sent.filter((request) => request.method === "POST")).toHaveLength(1);
  expect(mounted.textContent).toContain(t("en", "picksCountOne"));
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
});

/**
 * The send is guarded against being started twice, and this is the way that can happen: the
 * save moves the Workspace's change count, so the screen re-reads *while its own save is in
 * flight* (#88), and the fresh answer runs this effect again with the click still held —
 * because the click only leaves the queue when its save answers.
 *
 * Without the guard the Pick is recorded twice, on a revision the first save has replaced, so
 * the second comes back as the file having changed: #111's own notice, produced by its fix.
 */
it("starts a held click's save once even when a fresh answer arrives mid-save", async () => {
  const releaseRead = holdTheRead();
  const releaseSaves = holdTheSaves();
  const mounted = await openWeek();

  tileFor(mounted, "01").click();
  await waitForText(mounted, STILL_LOADING);
  releaseRead();

  // the held click is now in flight, and stays in flight until the saves are released
  await vi.waitFor(() => {
    if (!sent.some((request) => request.method === "POST")) {
      throw new Error("the held click was never sent");
    }
  });

  // what the watcher does to a screen whose own save moved the folder
  root?.render(
    <TimetableScreen
      language="en"
      onLanguage={() => {}}
      today={TODAY}
      workspaceChanges={1}
    />,
  );
  await vi.waitFor(() => {
    // two: the read this screen made as it mounted, and the one the moved count asked for.
    // Three was the number while every GET was counted together, and one of those three was
    // the Catalog's — which is exactly why this now counts the Timetable's own.
    if (timetableReads() < 2) {
      throw new Error("the change count moved and the screen did not re-read");
    }
  });
  // the Picks have arrived and the click is being saved, so "still loading" is no longer true
  expect(mounted.textContent).not.toContain(STILL_LOADING);

  releaseSaves();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) {
      throw new Error("the held click never reached the file");
    }
  });
  expect(sent.filter((request) => request.method === "POST")).toHaveLength(1);
  expect(mounted.textContent).toContain(t("en", "picksCountOne"));
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
});

/**
 * A stale refusal mid-drain must not doom the clicks behind it.
 *
 * The refusal leaves the week on screen alone — deliberately, so the student keeps a week they
 * can read — and triggers a re-read. Firing the next held click at the revision that was just
 * refused would send a request that cannot succeed, and lose a click the code had everything
 * it needed to save. It waits for the re-read instead.
 */
it("sends the rest of the queue on the re-read, not on the revision just refused", async () => {
  const release = holdTheRead();
  const mounted = await openWeek();

  tileFor(mounted, "01").click();
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, STILL_LOADING);

  // somebody else writes the file while the week is loading, so the first held click is refused
  changedUnderneath = true;
  release();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) {
      throw new Error("the click behind the refused one was lost too");
    }
  });
  const recorded = sent.filter((request) => request.method === "POST");
  expect(recorded.map((request) => request.body)).toMatchObject([
    // refused: the file is v1 by the time this lands
    { groupNumber: "01", basedOn: "v0" },
    // and this one goes out on the revision the re-read brought, not on v0 again
    { groupNumber: "03", basedOn: "v1" },
  ]);
  // the refused click is not re-applied (#104), and the student is told it was not saved
  expect(tileFor(mounted, "01").classList.contains("is-picked")).toBe(false);
  expect(mounted.textContent).toContain(FILE_CHANGED);
  expect(mounted.textContent).toContain(t("en", "picksCountOne"));
});

/**
 * #414: a click that landed and came back with no week is said as saved, never as unknown, and the
 * week is read again to show it; the next click goes out on the revision that re-read brought.
 */
it("says a click answered with no view was saved, and draws it from the re-read", async () => {
  const mounted = await openWeek();

  noViewSave = true;
  tileFor(mounted, "01").click();

  await waitForText(mounted, t("en", "editSavedRereading"));
  for (const claim of ["picksSaveAnswerUnreadable", "picksAnswerUnreadable", "saveUnconfirmed"] as const) {
    expect(mounted.textContent, `${claim} says what the server did not`).not.toContain(t("en", claim));
  }
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("the re-read never drew the Pick");
  });
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("the next click was not drawn");
  });
  expect(sent.filter((request) => request.method === "DELETE").map((request) => request.body)).toMatchObject([
    { basedOn: "v1" },
  ]);
});

/**
 * #440: a click made before that re-read lands. It used to go out at once on the revision the first
 * click had spent, and be refused; it is held, and sent on the revision the re-read brings.
 */
const SPENT = [
  ["no view", () => (noViewSave = true), "editSavedRereading"],
  ["a body nobody can read", () => (unreadableSave = 200), "picksSaveAnswerUnreadable"],
  ["an unreadable revision", () => (unconfirmedSave = true), "saveUnconfirmed"],
] as const;

it.each(SPENT)("holds a click made right after an answer of %s, and lands it", async (_answer, arm, sentence) => {
  const mounted = await openWeek();
  const release = holdTheRead();
  arm();
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", sentence));

  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  expect(saves().length, traffic()).toBe(1);

  release();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) {
      throw new Error(`the held click never landed\n${traffic()}`);
    }
  });
  expect(saves().map((request) => request.body)).toMatchObject([
    { groupNumber: "01", basedOn: "v0" },
    { groupNumber: "03", basedOn: "v1" },
  ]);
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
  expect(mounted.textContent).not.toContain(t("en", "picksHeldForReread"));
});

/** …and when a re-read served before the save replaced the week the first click was made on. */
it("holds a click after a no-view answer though the week was read again while it was out", async () => {
  const mounted = await openWeek();
  const releaseSaves = holdTheSaves();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (saves().length !== 1) throw new Error("the click was never sent");
  });
  // the folder's change count moved: the same revision, drawn as a new answer
  variantsInFile = [{ name: "A", primary: true }];
  renderScreen(1);
  await vi.waitFor(() => {
    if (mounted.querySelector('[role="tab"][data-variant="A"]') === null) throw new Error("the re-read was never drawn");
  });

  const release = holdTheRead();
  noViewSave = true;
  releaseSaves();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  release();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) throw new Error(`not saved\n${traffic()}`);
  });
  expect(saves().map((request) => request.body)).toMatchObject([{ basedOn: "v0" }, { basedOn: "v1" }]);
});

/** …and when such a re-read answers in the moment between the no-view answer and the next read going out. */
it("drops a re-read asked before a no-view answer, though it answers right after it", async () => {
  const mounted = await openWeek();
  const served = globalThis.fetch;
  let answerSave = (): void => {};
  const saveAnswered = new Promise<void>((resolve) => (answerSave = resolve));
  let oldRead: Response | undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await served(input, init);
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (!pathname.startsWith("/api/timetable")) return response;
    const isRead = (init?.method ?? "GET") === "GET";
    if (isRead && oldRead !== undefined) return response;
    const body = await response.text();
    // both bodies are read in one task, the save's first, so no render falls between the two
    const read = async (): Promise<string> => {
      await saveAnswered;
      for (let hop = 0; isRead && hop < 50; hop += 1) await Promise.resolve();
      return body;
    };
    const late = new Response(body, { status: response.status, headers: response.headers });
    late.text = read;
    late.json = async () => JSON.parse(await read());
    if (isRead) oldRead = late;
    return late;
  }) as typeof fetch;

  renderScreen(1);
  await vi.waitFor(() => {
    if (oldRead === undefined) throw new Error("the re-read was never answered");
  });
  noViewSave = true;
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (version !== 1) throw new Error("the click was never saved");
  });

  const release = holdTheRead();
  answerSave();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  release();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) throw new Error(`not saved\n${traffic()}`);
  });
  expect(saves().map((request) => request.body)).toMatchObject([{ basedOn: "v0" }, { basedOn: "v1" }]);
});

/** A click whose no-view answer drew nothing yet, made again: the Pick is there once the week is read. */
it("does not send a held click the re-read shows is already done", async () => {
  const mounted = await openWeek();
  const release = holdTheRead();
  noViewSave = true;
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  tileFor(mounted, "03", "Tirgul").click();

  release();
  // the click behind it still goes out, on the same revision
  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) throw new Error(`not saved\n${traffic()}`);
  });
  expect(saves().map((request) => request.body)).toMatchObject([
    { groupNumber: "01", basedOn: "v0" },
    { groupNumber: "03", basedOn: "v1" },
  ]);
  expect(mounted.textContent).not.toContain(NOT_SAVED);
});

/** A removal is sent by Lesson Type, so held over another writer's Pick it would remove that one. */
it("never sends a held removal once another Group is picked in its place", async () => {
  picks = [pickOf("01")];
  const mounted = await openWeek();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("not read");
  });
  const release = holdTheRead();
  noViewSave = true;
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));

  picks = [pickOf("02")];
  release();
  await waitForText(mounted, NOT_SAVED);
  expect(tileFor(mounted, "02").classList.contains("is-picked")).toBe(true);
  expect(saves().length, traffic()).toBe(1);
});

/** …nor, for the same reason, a held Pick, which would replace a Pick the student never saw. */
it("never sends a held Pick over another writer's Pick in its place", async () => {
  const mounted = await openWeek();
  const release = holdTheRead();
  noViewSave = true;
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));

  picks = [...picks, pickOf("02")];
  release();
  await waitForText(mounted, NOT_SAVED);
  expect(tileFor(mounted, "02").classList.contains("is-picked")).toBe(true);
  expect(saves().length, traffic()).toBe(1);
});

/** …but over the student's own, clicked a moment before and not drawn yet, it is what they asked for. */
it("sends a held Pick over the one the same student just made", async () => {
  const mounted = await openWeek();
  const release = holdTheRead();
  noViewSave = true;
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "02").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  release();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "02").classList.contains("is-picked")) throw new Error(`not saved\n${traffic()}`);
  });
});

/**
 * "Mark registered" reads a preview first, so it can be held after the re-read it would wait for was
 * drawn. Nothing else then moves the queue, and every later click would join it for good.
 */
it("sends an edit held after the re-read was already drawn", async () => {
  variantsInFile = [{ name: "A", primary: true }];
  const mounted = await openWeek();
  const mark = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLButtonElement>('button[data-variant-action="mark-registered"]:not([disabled])');
    if (found === null) throw new Error("the Variant was never drawn");
    return found;
  });
  const served = globalThis.fetch;
  let answerPreview = (): void => {};
  const previewHeld = new Promise<void>((resolve) => (answerPreview = resolve));
  let previewAsked = false;
  const marks: unknown[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes("/variants") && init?.method !== undefined && init.method !== "GET") {
      marks.push(JSON.parse(String(init.body)));
      return json({ ...answerAbout, picks, clashes: [], version: `v${version}`, warnings: [], variants: variantsInFile });
    }
    if (!url.includes("/registration")) return served(input, init);
    previewAsked = true;
    await previewHeld;
    return json({ variantName: "A", planDiffs: [], registers: [], digest: "d", version: `v${version}` });
  }) as typeof fetch;

  const release = holdTheRead();
  noViewSave = true;
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "editSavedRereading"));
  mark.click();
  await vi.waitFor(() => {
    if (!previewAsked) throw new Error("the preview was never asked for");
  });
  release();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) throw new Error("the re-read was never drawn");
  });

  answerPreview();
  await vi.waitFor(() => {
    if (marks.length !== 1) throw new Error(`the mark was never sent\n${traffic()}`);
  });
  await vi.waitFor(() => {
    if (mounted.textContent?.includes(t("en", "picksHeldForReread"))) throw new Error("still waiting");
  });
});

/** A click on its way when the student leaves is answered into a week no longer drawn. */
it("says a click refused after the student left its Semester was not saved", async () => {
  const mounted = await openWeek();
  const releaseSaves = holdTheSaves();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (saves().length !== 1) throw new Error("the click was never sent");
  });
  mounted.querySelector<HTMLButtonElement>('[role="tab"][data-semester="spring"]')!.click();
  await vi.waitFor(() => {
    if (!sent.some((request) => request.pathname.includes("/spring"))) throw new Error("never left");
  });
  expect(mounted.textContent).not.toContain(NOT_SAVED);
  changedUnderneath = true;
  releaseSaves();
  await waitForText(mounted, NOT_SAVED);
});

/** …and one held behind it, which the answer brings no week for. */
it("says a click held behind one answered with no view after the student left was not saved", async () => {
  const mounted = await openWeek();
  const release = holdTheRead();
  noViewSave = true;
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "03", "Tirgul").click();
  tileFor(mounted, "02").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  const releaseSaves = holdTheSaves();
  release();
  await vi.waitFor(() => {
    if (saves().length !== 2) throw new Error("the first held click was never sent");
  });
  mounted.querySelector<HTMLButtonElement>('[role="tab"][data-semester="spring"]')!.click();
  await vi.waitFor(() => {
    if (!sent.some((request) => request.pathname.includes("/spring"))) throw new Error("never left");
  });
  noViewSave = true;
  releaseSaves();
  await waitForText(mounted, NOT_SAVED);
  expect(saves().length, traffic()).toBe(2);
});

/** A click refused is no Pick of the student's, so it does not make another writer's of that Group theirs. */
it("never sends a held Pick over another writer's, though the student had clicked that Group and been refused", async () => {
  const mounted = await openWeek();
  const release = holdTheRead();
  changedUnderneath = true;
  tileFor(mounted, "02").click();
  await waitForText(mounted, FILE_CHANGED);
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));

  picks = [pickOf("02")];
  release();
  await waitForText(mounted, NOT_SAVED);
  expect(tileFor(mounted, "02").classList.contains("is-picked")).toBe(true);
  expect(saves().length, traffic()).toBe(1);
});

/** Of two Variants sharing a name one may have taken the other's place: by a deletion of either, or of one before. */
it.each([
  ["one of the two is gone", [{ name: "A", primary: true }, { name: "A", primary: false }], 0, [{ name: "A", primary: true }]],
  [
    "one before them is gone",
    [{ name: "X", primary: false }, { name: "A", primary: true }, { name: "A", primary: false }],
    1,
    [{ name: "A", primary: true }, { name: "A", primary: false }],
  ],
])("never sends a held click to a namesake when %s", async (_what, before, position, after) => {
  variantsInFile = before;
  answerAbout = { variantName: "A", variantPosition: position };
  const mounted = await openWeek();
  const release = holdTheRead();
  noViewSave = true;
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));

  variantsInFile = after;
  release();
  await waitForText(mounted, NOT_SAVED);
  expect(saves().length, traffic()).toBe(1);
});

/** A Variant alone in its name is the same one after another writer moved it, so its held click is sent. */
it("sends a held click to its Variant when the re-read shows it at another position", async () => {
  const mounted = await openWeek();
  const release = holdTheRead();
  noViewSave = true;
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));

  variantsInFile = [
    { name: "B", primary: false },
    { name: "A", primary: true },
  ];
  answerAbout = { variantName: "A", variantPosition: 1 };
  release();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) throw new Error(`not saved\n${traffic()}`);
  });
});

/** …behind the clicks still held from before the first read, which wait for the same re-read. */
it("sends a click held after a no-view answer behind those held before the first read", async () => {
  const releaseFirst = holdTheRead();
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, STILL_LOADING);

  noViewSave = true;
  const releaseAnswer = holdTheAnswerFor("01");
  releaseFirst();
  await vi.waitFor(() => {
    if (saves().length !== 1) throw new Error("the first held click was never sent");
  });
  const releaseReread = holdTheRead();
  releaseAnswer();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "02").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));

  // and one made while those are still going out waits behind it
  const releaseSaves = holdTheSaves();
  releaseReread();
  await vi.waitFor(() => {
    if (saves().length !== 2) throw new Error("the second held click was never sent");
  });
  tileFor(mounted, "02").click();
  releaseSaves();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "02").classList.contains("is-picked")) throw new Error(`not saved\n${traffic()}`);
  });
  expect(saves().map((request) => request.body)).toMatchObject([
    { groupNumber: "01", basedOn: "v0" },
    { groupNumber: "03", basedOn: "v1" },
    // clicked twice and sent once: the second waited, and found it done
    { groupNumber: "02", basedOn: "v2" },
  ]);
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
});

/** …and is said to be not saved, never left waiting, when that re-read brings no revision to send it on. */
it("reports a click held after a no-view answer as not sent when the week is kept, and holds no later one", async () => {
  const mounted = await openWeek();
  const release = holdTheRead();
  noViewSave = true;
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));

  nextRead = "unreadable";
  release();
  await waitForText(mounted, t("en", "picksReadStale"));
  await waitForText(mounted, NOT_SAVED);
  expect(mounted.textContent).not.toContain(t("en", "picksHeldForReread"));
  expect(saves().length, traffic()).toBe(1);

  // no re-read is on its way now, so the next click is sent rather than held for one
  tileFor(mounted, "03", "Tirgul").click();
  await vi.waitFor(() => {
    if (saves().length !== 2) throw new Error(`the click was held for nothing\n${traffic()}`);
  });
});

it.each(["B", "A"])("never sends a held click to another Variant, shown instead and named %s", async (name) => {
  variantsInFile = [
    { name: "A", primary: true },
    { name, primary: false },
  ];
  const mounted = await openWeek();
  const tab = await vi.waitFor(() => {
    const found = mounted.querySelectorAll<HTMLButtonElement>('[role="tab"][data-variant]')[1];
    if (found === undefined) throw new Error("the Variants were never drawn");
    return found;
  });
  const release = holdTheRead();
  noViewSave = true;
  tileFor(mounted, "01").click();
  await waitForText(mounted, t("en", "editSavedRereading"));
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));

  answerAbout = { variantName: name, variantPosition: 1 };
  tab.click();
  release();
  await waitForText(mounted, NOT_SAVED);
  expect(mounted.textContent).not.toContain(t("en", "picksHeldForReread"));
  expect(saves().length, traffic()).toBe(1);
});

/**
 * The undo buttons wait for that re-read too (#231), as they do after a step whose answer could
 * not be read. The click may have moved the file, so a press sent on the revision on screen
 * would come back `state-file-changed` for a staleness the page's own click caused.
 */
it("holds the undo button shut until the re-read after an unreadable click lands", async () => {
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (undoButton(mounted).disabled) throw new Error("undo never became available");
  });

  const release = holdTheRead();
  unreadableSave = 200;
  tileFor(mounted, "02").click();

  await waitForText(mounted, t("en", "picksSaveAnswerUnreadable"));
  // the history has been asked again and still offers an undo, so only the wait is holding it
  await vi.waitFor(() => {
    if (availabilityAsks() < 3) throw new Error("the undo buttons were never asked again");
  });
  expect(undoButton(mounted).disabled).toBe(true);

  release();

  await vi.waitFor(() => {
    if (undoButton(mounted).disabled) throw new Error("the re-read landed and undo stayed shut");
  });
});

/**
 * #345: when that re-read is unreadable too, the week is kept (#218) and undo stays shut with it,
 * and the screen says why.
 */
it("says why undo is off while a week kept after an unreadable click is shown", async () => {
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (undoButton(mounted).disabled) throw new Error("undo never became available");
  });
  expect(mounted.textContent).not.toContain(t("en", "undoWaitsForRead"));

  unreadableSave = 200;
  nextRead = "unreadable";
  tileFor(mounted, "02").click();

  await waitForText(mounted, t("en", "picksReadStale"));
  await waitForText(mounted, t("en", "undoWaitsForRead"));
  expect(undoButton(mounted).disabled).toBe(true);
});

/** …and after a step whose re-read is kept, where it is the shell that holds undo shut. */
it("says why undo is off while a week kept after a step is shown", async () => {
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (undoButton(mounted).disabled) throw new Error("undo never became available");
  });

  // the fake answers a step with a body that is not a step's, so it may have moved the file
  nextRead = "unreadable";
  undoButton(mounted).click();

  await waitForText(mounted, t("en", "picksReadStale"));
  await waitForText(mounted, t("en", "undoWaitsForRead"));
  expect(undoButton(mounted).disabled).toBe(true);
});

/** A week kept after a refused click is one the file has moved past, so undo is off on it, and that is said (#455). */
it("says undo is off, and that the file changed elsewhere, on a week kept after a refused click", async () => {
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (undoButton(mounted).disabled) throw new Error("undo never became available");
  });

  changedUnderneath = true;
  nextRead = "unreadable";
  tileFor(mounted, "03", "Tirgul").click();

  await waitForText(mounted, t("en", "picksReadStale"));
  await waitForText(mounted, t("en", "undoWaitsForReadElsewhere"));
  expect(undoButton(mounted).disabled).toBe(true);
  expect(mounted.textContent).not.toContain(t("en", "undoWaitsForRead"));
});

/**
 * The same wait, after an answer nobody could read (#231). A **200** that landed: the file moved
 * to v1 and the page could not tell. Firing the next held click at v0 would be refused
 * `state-file-changed`, so the student would read that their click was not saved because of a
 * file change their own first click had made. It waits for the re-read instead.
 */
it("sends the rest of the queue on the re-read after an answer it could not read", async () => {
  const release = holdTheRead();
  const mounted = await openWeek();

  tileFor(mounted, "01").click();
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, STILL_LOADING);

  unreadableSave = 200;
  release();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) {
      throw new Error("the click behind the unreadable answer was not saved");
    }
  });
  const recorded = sent.filter((request) => request.method === "POST");
  expect(recorded.map((request) => request.body)).toMatchObject([
    { groupNumber: "01", basedOn: "v0" },
    // on the revision the re-read brought, which the first click's landing had moved
    { groupNumber: "03", basedOn: "v1" },
  ]);
  // both landed, and nothing says a click was refused for a change the page itself made
  expect(tileFor(mounted, "01").classList.contains("is-picked")).toBe(true);
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
});

/**
 * …and after one answered with no view (#414, #426): it landed and moved the file, so the next held
 * click waits for the re-read rather than going out on the revision the first one spent.
 */
it("sends the rest of the queue on the re-read after an answer with no view", async () => {
  const release = holdTheRead();
  const mounted = await openWeek();

  tileFor(mounted, "01").click();
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, STILL_LOADING);

  noViewSave = true;
  release();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) {
      throw new Error(`the click behind the no-view answer was not saved\n${traffic()}`);
    }
  });
  expect(sent.filter((request) => request.method === "POST").map((request) => request.body)).toMatchObject([
    { groupNumber: "01", basedOn: "v0" },
    { groupNumber: "03", basedOn: "v1" },
  ]);
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
});

/**
 * Two saves can be in flight at once — two quick clicks — and the second is refused because the first moved the file. If the success clears
 * the refusal's notice, the refused click is dropped with no account at all: #111's own
 * failure, arriving through #111's own machinery.
 *
 * The order that used to lose it is the one this drives: the refusal is read *before* the
 * success that caused it, which needs the accepted save's answer held open.
 */
it("still says a click was refused when the save that refused it succeeds afterwards", async () => {
  const mounted = await openWeek();
  await waitForText(mounted, t("en", "picksNone"));

  // the first click is accepted and moves the file to v1, but its answer is held back
  const releaseAnswer = holdTheAnswerFor("01");
  tileFor(mounted, "01").click();
  await vi.waitFor(() => {
    if (saves().length !== 1) throw new Error("the first click was never sent");
  });

  // another on the week still showing v0, so the file has moved under it
  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, FILE_CHANGED);

  releaseAnswer();

  await vi.waitFor(() => {
    if (!tileFor(mounted, "01").classList.contains("is-picked")) {
      throw new Error("the first click never landed");
    }
  });
  // the refusal is still on screen: the click that was refused is still unaccounted for
  // otherwise, and a success is not an answer about it
  expect(mounted.textContent).toContain(FILE_CHANGED);
  expect(mounted.textContent).toContain(t("en", "picksCountOne"));
});

/** A click made while one held for the first read is being saved waits its turn, rather than be refused by it. */
it("holds a click made while a click from before the first read is being saved", async () => {
  const release = holdTheRead();
  const mounted = await openWeek();
  tileFor(mounted, "01").click();
  await waitForText(mounted, STILL_LOADING);
  const releaseAnswer = holdTheAnswerFor("01");
  release();
  await vi.waitFor(() => {
    if (saves().length !== 1) throw new Error("the held click was never sent");
  });

  tileFor(mounted, "03", "Tirgul").click();
  await waitForText(mounted, t("en", "picksHeldForReread"));
  releaseAnswer();
  await vi.waitFor(() => {
    if (!tileFor(mounted, "03", "Tirgul").classList.contains("is-picked")) throw new Error(`not saved\n${traffic()}`);
  });
  expect(saves().map((request) => request.body)).toMatchObject([{ basedOn: "v0" }, { basedOn: "v1" }]);
  expect(mounted.textContent).not.toContain(FILE_CHANGED);
});
