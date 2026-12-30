/// <reference types="@vitest/browser-playwright" />
/**
 * What the Timetable says while the student's Picks are not read (#184): **never an affirmative
 * statement about their data from an answer that carries none.** The Course list says once, above
 * itself, that the Picks are unread rather than drawing every row as a Course with nothing picked
 * (#119); and the week draws no Group as a Pick from such an answer, which is the invariant that
 * makes the Clashes' `[]` fallback harmless (#120).
 *
 * A browser, because what is under test is a read that has not landed, one that was refused, and
 * the screen drawn over each. The API is a fake `fetch` whose Timetable read a test holds open or
 * refuses. Fixture data is invented: 89-110 is BIU-shaped, the name and times are not (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../index.css";
import { t } from "../i18n/strings.ts";
import type { Offering } from "./catalog.ts";
import { catalogRow, openCourse } from "./driving.ts";
import type { GroupPick } from "./picks.ts";
import { TimetableScreen } from "./TimetableScreen.tsx";

/** October 2026: the Fall Semester of Academic Year 2027, which is what the fixture is. */
const TODAY = new Date(2026, 9, 15);

const OFFERING: Offering = {
  courseNumber: "89-110",
  nameHebrew: "מבוא",
  nameEnglish: "Introduction",
  credits: { known: true, total: 5 },
  semesters: ["fall"],
  groups: [
    {
      number: "01",
      lessonType: "הרצאה",
      lecturers: [],
      meetings: [{ semester: "fall", day: "tuesday", start: "10:00", end: "12:00" }],
    },
    {
      number: "02",
      lessonType: "הרצאה",
      lecturers: [],
      meetings: [{ semester: "fall", day: "tuesday", start: "11:00", end: "13:00" }],
    },
  ],
  exams: { known: false, sittings: [] },
};

const PICK: GroupPick = {
  courseNumber: OFFERING.courseNumber,
  lessonType: "הרצאה",
  groupNumber: "01",
  meetings: [...OFFERING.groups[0]!.meetings],
};

const realFetch = globalThis.fetch;
let host: HTMLElement | undefined;
let root: Root | undefined;
/** While set, every Timetable read waits for it: the Picks not read yet. */
let readHeld: Promise<void> | undefined;
/** The reason every Timetable read is refused with, while set. */
let refuse: string | undefined;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function hold(): [Promise<void>, () => void] {
  let release = (): void => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return [promise, release];
}

beforeEach(() => {
  readHeld = undefined;
  refuse = undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const { pathname } = new URL(url, location.href);
    if (!pathname.startsWith("/api/")) return realFetch(input as RequestInfo, init);
    if (pathname === "/api/workspace/changes") return json({ changeCount: 0 });
    if (pathname === "/api/history") return json({ canUndo: false, canRedo: false });
    if (!pathname.startsWith("/api/timetable")) return json({ offerings: [OFFERING] });
    if (readHeld !== undefined) await readHeld;
    if (refuse !== undefined) return json({ reason: refuse, warnings: [] }, 409);
    // two Picks that Clash, so a served week has red pen to draw
    const second = { ...PICK, lessonType: "תרגיל", groupNumber: "02", meetings: [...OFFERING.groups[1]!.meetings] };
    return json({
      variantName: "A",
      picks: [PICK],
      clashes: [
        {
          kind: "meeting-meeting",
          overlap: { semester: "fall", day: "tuesday", start: "11:00", end: "12:00" },
          first: { group: { courseNumber: "89-110", lessonType: "הרצאה", number: "01" }, meeting: PICK.meetings[0] },
          second: { group: { courseNumber: "89-110", lessonType: "תרגיל", number: "02" }, meeting: second.meetings[0] },
        },
      ],
      version: "v1",
      warnings: [],
    });
  }) as typeof fetch;
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  globalThis.fetch = realFetch;
});

function mount(): HTMLElement {
  const mounted = document.createElement("div");
  host = mounted;
  document.body.append(mounted);
  root = createRoot(mounted);
  root.render(<TimetableScreen language="en" onLanguage={() => {}} today={TODAY} />);
  return mounted;
}

/** The Course's row in the list, once the Catalog has served it. */
const courseRow = (mounted: HTMLElement): Promise<HTMLElement> => catalogRow(mounted, OFFERING.courseNumber);

const unreadLine = (mounted: HTMLElement): string | null | undefined =>
  (mounted.querySelector("dialog") ?? mounted).querySelector("[data-picks-unread]")?.textContent;

it("says once above the Course list that the Picks are unread while the read is in flight, and not after", async () => {
  const [held, release] = hold();
  readHeld = held;
  const mounted = mount();

  const row = await courseRow(mounted);
  expect(unreadLine(mounted)).toBe(t("en", "catalogPicksUnread"));
  // and no row claims a Pick it was never told about
  expect(row.textContent).not.toContain(t("en", "pickedLabel"));

  release();
  await vi.waitFor(() => {
    if (!(row.textContent ?? "").includes(t("en", "pickedLabel"))) throw new Error("the Pick never reached the list");
  });
  expect(unreadLine(mounted)).toBeUndefined();
});

it("keeps saying the Picks are unread when the read was refused, which does not go away on its own", async () => {
  refuse = "state-file-unreadable";
  const mounted = mount();

  await vi.waitFor(() => {
    if (!(mounted.textContent ?? "").includes(t("en", "picksUnreadable"))) throw new Error("the refusal was never said");
  });
  // in place of the Courses, and again above the search that would say what is picked of each
  expect(unreadLine(mounted)).toBe(t("en", "catalogPicksUnread"));
  await courseRow(mounted);
  expect(mounted.querySelector("dialog [data-picks-unread]")).not.toBeNull();
  // and the reason stands where the week would have been drawn
  expect(mounted.querySelector("[data-week-unread]")?.textContent).toContain(t("en", "picksUnreadable"));
  expect(mounted.querySelector("[data-week-unread] [data-workspace-link]")).not.toBeNull();
});

/**
 * **The invariant behind `clashes`' `[]` (#120).** A Clash is drawn on a Pick and nowhere else, so
 * the fallback hides no red pen only while no Group is drawn as a Pick from an answer that is not
 * served. A click made before the answer lands is held, and a refusal drops it: if either were ever
 * drawn as ink, this fails, and `clashes` has to become `Clash[] | undefined` first.
 */
it("draws no Group as a Pick from an answer that is not served, so the Clashes' [] hides nothing", async () => {
  const [held, release] = hold();
  readHeld = held;
  refuse = "state-file-unreadable";
  const mounted = mount();

  await openCourse(mounted, OFFERING.courseNumber);
  const tiles = await vi.waitFor(() => {
    const found = [...mounted.querySelectorAll<HTMLElement>(".day-column .tile")];
    if (found.length === 0) throw new Error("choosing the Course put no Group on the week");
    return found;
  });
  // a click before the answer, which the screen holds — and draws as nothing known while it waits
  tiles[0]!.click();
  await new Promise((resolve) => setTimeout(resolve, 50));
  for (const tile of mounted.querySelectorAll<HTMLElement>(".day-column .tile")) {
    expect(tile.classList.contains("is-picked"), "a held click drawn as ink").toBe(false);
    expect(tile.classList.contains("is-clashing"), "a held click drawn with red pen").toBe(false);
  }
  release();
  await vi.waitFor(() => {
    if (!(mounted.textContent ?? "").includes(t("en", "picksUnreadable"))) throw new Error("the refusal was never said");
  });

  const drawn = [...mounted.querySelectorAll<HTMLElement>(".day-column .tile")];
  expect(drawn.length).toBeGreaterThan(0);
  for (const tile of drawn) {
    expect(tile.classList.contains("is-picked"), tile.textContent ?? "").toBe(false);
    expect(tile.classList.contains("is-unread"), tile.textContent ?? "").toBe(true);
    expect(tile.classList.contains("is-clashing"), tile.textContent ?? "").toBe(false);
  }
});

it("draws the red pen once the answer is served, so the test above can tell the two apart", async () => {
  const mounted = mount();

  await vi.waitFor(() => {
    if (mounted.querySelector(".day-column .tile.is-picked.is-clashing") === null) {
      throw new Error("a served Clash was never drawn");
    }
  });
});

/**
 * **`workspace-refused` is raised for a failed write as well as a failed read (#262)**, so the
 * Timetable's sentence for it names both and claims neither, and says nothing of what the week
 * shows — which a refused read and a refused save leave differently.
 */
it("says a refused folder as a file that could not be read or written", async () => {
  refuse = "workspace-refused";
  const mounted = mount();

  await vi.waitFor(() => {
    if (!(mounted.textContent ?? "").includes(t("en", "picksRefused"))) throw new Error("the refusal was never said");
  });
  expect(mounted.textContent).not.toContain(t("en", "picksUnreadable"));
});
