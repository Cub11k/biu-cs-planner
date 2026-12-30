/// <reference types="@vitest/browser-playwright" />
/**
 * Plan Diffs on the Timetable (#296, #484): the short list under the Courses, each one with a one-click
 * apply or none, the screen following the answer, nothing at all without a Plan, a stale apply said in
 * a sentence, and the Plan Diffs following the Variant tab.
 *
 * A browser, because what is under test is a press, a request and a re-render. The API is the fake
 * in `./fakeTimetableApi.ts`, which serves the Plan Diffs a test gives it — `core` computes them
 * and is tested there — and keeps the revision guard the real server keeps.
 *
 * Every wait is on something the screen shows, never on time (docs/agents/orchestration.md).
 *
 * Fixture data is invented: 89-110, 89-210, 89-230 and 89-999 are real BIU course number shapes,
 * the names are not, and no crawled data is committed to this repo (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { userEvent } from "vitest/browser";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../index.css";
import { t, type Language } from "../i18n/strings.ts";
import type { Offering } from "./catalog.ts";
import { chooseSemester, shownSemester } from "./driving.ts";
import { installFakeApi, type FakeApi, type FakePlanDiffs, type FakeVariant } from "./fakeTimetableApi.ts";
import type { PlanDiff } from "./picks.ts";
import { TimetableScreen } from "./TimetableScreen.tsx";

const TODAY = new Date(2026, 9, 15);

const offering = (courseNumber: string, nameEnglish: string): Offering => ({
  courseNumber,
  nameHebrew: nameEnglish,
  nameEnglish,
  credits: { known: true, total: 5 },
  semesters: ["fall"],
  groups: [{ number: "01", lessonType: "הרצאה", lecturers: [], meetings: [] }],
  exams: { known: false, sittings: [] },
});

const OFFERINGS = [offering("89-110", "Intro"), offering("89-210", "Data Structures")];

const at = { academicYear: 2027, semester: "fall" } as const;
const ADD: PlanDiff = { kind: "add", courseNumber: "89-210", ...at, semesters: ["fall"] };
const DROP: PlanDiff = { kind: "drop", courseNumber: "89-110", ...at, attemptIds: ["a1"] };
const MOVE: PlanDiff = { kind: "move", courseNumber: "89-230", ...at, to: "spring", attemptIds: ["a2"] };
const NOT_OFFERED: PlanDiff = { kind: "not-offered", courseNumber: "89-999", ...at, attemptIds: ["a3"] };

const A: FakeVariant = { name: "A", primary: true, picks: [], tray: ["89-210"] };
const B: FakeVariant = { name: "B", primary: false, picks: [], tray: ["89-110"] };

let fake: FakeApi | undefined;
let host: HTMLElement | undefined;
let root: Root | undefined;

/** The page's URL as a test found it: the screen keeps the open tab there (#325), and a tab one
 * test opened must not be the tab the next one opens on. */
let startedAt = "";
beforeEach(() => {
  startedAt = `${location.pathname}${location.search}${location.hash}`;
});

afterEach(() => {
  history.replaceState(null, "", startedAt);
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  fake?.restore();
  fake = undefined;
});

/** The week, with these Plan Diffs served and the Plan's Fall Courses in the Tray. */
async function openWeek(
  planDiffs: FakePlanDiffs,
  options: { language?: Language; planned?: string[]; variants?: FakeVariant[] } = {},
): Promise<HTMLElement> {
  fake = installFakeApi({
    offerings: OFFERINGS,
    variants: options.variants ?? [A, B],
    planDiffs,
    planned: options.planned ?? ["89-110", "89-230", "89-999"],
  });
  const mounted = document.createElement("div");
  host = mounted;
  document.body.append(mounted);
  root = createRoot(mounted);
  root.render(
    <TimetableScreen language={options.language ?? "en"} onLanguage={() => {}} today={TODAY} workspaceChanges={0} />,
  );
  await vi.waitFor(() => {
    if (mounted.querySelector(".tray-entry") === null) throw new Error("the Tray is not there yet");
  });
  return mounted;
}

const until = (check: () => void) => vi.waitFor(check);

const entry = (mounted: HTMLElement, courseNumber: string): HTMLElement =>
  mounted.querySelector<HTMLElement>(`.tray-entry[data-course="${courseNumber}"]`)!;

const panel = (mounted: HTMLElement): HTMLElement | null => mounted.querySelector<HTMLElement>("[data-plan-diffs]");

/** Each Plan Diff listed, as `kind:course` and what is said of it beside its Course's name. */
const said = (mounted: HTMLElement): Record<string, string> =>
  Object.fromEntries(
    [...(panel(mounted)?.querySelectorAll<HTMLElement>("li") ?? [])].map((li) => {
      const [name, ...words] = [...(li.querySelector("span")?.childNodes ?? [])].map((node) => node.textContent);
      return [li.dataset.planDiffEntry ?? "", `${name}: ${words.join("")}`];
    }),
  );

const applyButton = (mounted: HTMLElement, key: string): HTMLButtonElement | null =>
  panel(mounted)!.querySelector<HTMLButtonElement>(`[data-plan-diff-entry="${key}"] button`);

const panelEntries = (mounted: HTMLElement): string[] =>
  [...(panel(mounted)?.querySelectorAll<HTMLElement>("li") ?? [])].map((li) => li.dataset.planDiffEntry ?? "");

const applies = () => fake!.sent.filter((request) => request.pathname.endsWith("/plan-diffs/apply"));

it("says each kind of Plan Diff in a few words beside its Course, and one with nothing to apply without a button", async () => {
  const mounted = await openWeek({ A: [DROP, MOVE, NOT_OFFERED, ADD] });

  await until(() =>
    expect(said(mounted)).toEqual({
      "drop:89-110": "Intro: Only in your Plan",
      "move:89-230": "89-230: Offered in Semester B",
      "not-offered:89-999": "89-999: Not in this year's catalog",
      "add:89-210": "Data Structures: Only in this timetable",
    }),
  );
  expect(applyButton(mounted, "drop:89-110")!.textContent).toBe("Drop from Plan");
  expect(applyButton(mounted, "move:89-230")!.textContent).toBe("Move to Semester B in Plan");
  expect(applyButton(mounted, "not-offered:89-999")).toBeNull();
  // which Course a button is about is said with it
  const add = applyButton(mounted, "add:89-210")!;
  expect(document.getElementById(add.getAttribute("aria-describedby")!)?.textContent).toContain("Data Structures");
});

it("applies the one pressed, and only it, and lists what is left", async () => {
  const mounted = await openWeek({ A: [ADD, DROP] });
  await until(() => expect(panelEntries(mounted)).toEqual(["add:89-210", "drop:89-110"]));
  // the list asks for nothing: an apply is the student's explicit act (ADR-0008)
  expect(applies()).toEqual([]);

  applyButton(mounted, "add:89-210")!.click();

  await until(() => expect(applies()).toHaveLength(1));
  expect(applies()[0]).toMatchObject({
    method: "POST",
    pathname: "/api/timetable/2027/fall/plan-diffs/apply",
    body: { variant: "A", position: 0, kind: "add", courseNumber: "89-210", basedOn: "v0" },
  });
  await until(() => expect(panelEntries(mounted)).toEqual(["drop:89-110"]));
  expect(fake!.labels).toEqual(["apply-plan-diff-add"]);
});

/** #493: the button pressed leaves with its Plan Diff, and the focus must not be left nowhere. */
it("gives the focus to what follows after a Plan Diff is applied by keyboard", async () => {
  const mounted = await openWeek({ A: [ADD, DROP, NOT_OFFERED] });
  await until(() => expect(panelEntries(mounted)).toHaveLength(3));
  const press = async (key: string, left: number): Promise<void> => {
    applyButton(mounted, key)!.focus();
    await userEvent.keyboard("{Enter}");
    await until(() => expect(panelEntries(mounted)).toHaveLength(left));
  };

  await press("add:89-210", 2);
  await until(() => expect(document.activeElement).toBe(applyButton(mounted, "drop:89-110")));
  // what is left has nothing to apply, so no button: the list's heading
  await press("drop:89-110", 1);
  await until(() => expect(document.activeElement).toBe(panel(mounted)!.querySelector("h2")));
});

it("gives the focus to \"Add a course\" once the last Plan Diff is applied", async () => {
  const mounted = await openWeek({ A: [ADD] });
  await until(() => expect(panelEntries(mounted)).toHaveLength(1));
  applyButton(mounted, "add:89-210")!.focus();
  await userEvent.keyboard("{Enter}");

  await until(() => expect(panel(mounted)).toBeNull());
  await until(() => expect(document.activeElement).toBe(mounted.querySelector("[data-add-course]")));
});

it("sends a move as one, naming its Course", async () => {
  const mounted = await openWeek({ A: [DROP, MOVE] });
  await until(() => expect(panelEntries(mounted)).toEqual(["drop:89-110", "move:89-230"]));

  applyButton(mounted, "move:89-230")!.click();

  await until(() => expect(panelEntries(mounted)).toEqual(["drop:89-110"]));
  expect(applies()[0]?.body).toMatchObject({ kind: "move", courseNumber: "89-230" });
});

it("shows no Plan Diffs section without a Plan", async () => {
  const mounted = await openWeek({}, { planned: [] });
  await until(() => expect(entry(mounted, "89-210")).not.toBeNull());

  expect(panel(mounted)).toBeNull();
});

it("says a stale apply was refused because the Plan changed, and shows what is left", async () => {
  const mounted = await openWeek({ A: [ADD, DROP] });
  await until(() => expect(panelEntries(mounted)).toEqual(["add:89-210", "drop:89-110"]));
  // another tab, or a new Catalog, settled the drop since this page read it
  fake!.planDiffs.A = [ADD];

  applyButton(mounted, "drop:89-110")!.click();

  await until(() => expect(mounted.textContent).toContain(t("en", "planDiffStale")));
  await until(() => expect(panelEntries(mounted)).toEqual(["add:89-210"]));
  expect(fake!.labels).toEqual([]);
});

it("follows the Variant tab, so each alternative shows its own Plan Diffs", async () => {
  const mounted = await openWeek({ A: [ADD], B: [DROP] }, { planned: ["89-110"] });
  await until(() => expect(panelEntries(mounted)).toEqual(["add:89-210"]));

  mounted.querySelector<HTMLButtonElement>('[role="tab"][data-variant="B"]')!.click();

  await until(() => expect(panelEntries(mounted)).toEqual(["drop:89-110"]));
});

it("translates the list, right to left, in Hebrew", async () => {
  const mounted = await openWeek({ A: [MOVE] }, { language: "he" });

  await until(() =>
    expect(said(mounted)["move:89-230"]).toBe(
      `89-230: ${t("he", "planDiffBadgeMove", { semester: t("he", "semesterSpring") })}`,
    ),
  );
  expect(panel(mounted)!.querySelector("h2")?.textContent).toBe(t("he", "planDiffsHeading"));
  // the side pane is on the start side, which is the right in Hebrew
  const week = mounted.querySelector(".week-panel")!.getBoundingClientRect();
  expect(panel(mounted)!.getBoundingClientRect().left).toBeGreaterThanOrEqual(week.right);
});

it("offers to move a Course planned in another Semester here, and says a held move with nothing to apply (#355)", async () => {
  const moveHere: PlanDiff = { kind: "move-here", courseNumber: "89-210", ...at, from: "spring", attemptIds: ["a4"] };
  const held: PlanDiff = { ...MOVE, targetHolds: true } as PlanDiff;
  const mounted = await openWeek({ A: [held, moveHere] });

  await until(() =>
    expect(said(mounted)).toEqual({
      "move:89-230": "89-230: Offered in Semester B, where your Plan already has it",
      "move-here:89-210": "Data Structures: In your Plan in Semester B",
    }),
  );
  // the held move has nothing to press, as a not-offered one has not
  expect(applyButton(mounted, "move:89-230")).toBeNull();
  expect(applyButton(mounted, "move-here:89-210")!.textContent).toBe("Move to this semester in Plan");

  applyButton(mounted, "move-here:89-210")!.click();

  await until(() => expect(panelEntries(mounted)).toEqual(["move:89-230"]));
  expect(applies()[0]?.body).toMatchObject({ kind: "move-here", courseNumber: "89-210" });
  expect(fake!.labels).toEqual(["apply-plan-diff-move-here"]);
});

it("says a Course another Semester is scheduling is being scheduled there, with no drop to press (#363)", async () => {
  const scheduled: PlanDiff = { ...DROP, scheduledIn: "spring" } as PlanDiff;
  const mounted = await openWeek({ A: [scheduled, ADD] });

  await until(() => expect(said(mounted)["drop:89-110"]).toBe("Intro: Being scheduled in Semester B"));
  expect(applyButton(mounted, "drop:89-110")).toBeNull();
  expect(applyButton(mounted, "add:89-210")).not.toBeNull();
});

/** #455: an apply refused as stale after the student left the week is said where they went. */
it("says a stale apply was not saved to a student who left for another Semester", async () => {
  const mounted = await openWeek({ A: [ADD, DROP] });
  await until(() => expect(panelEntries(mounted)).toEqual(["add:89-210", "drop:89-110"]));
  fake!.planDiffs.A = [ADD];
  let release = (): void => {};
  fake!.saveGate = new Promise((resolve) => (release = resolve));
  applyButton(mounted, "drop:89-110")!.click();
  await until(() => expect(applies()).toHaveLength(1));

  await chooseSemester(mounted, "spring");
  await until(() => expect(shownSemester(mounted)).toBe("spring"));
  expect(mounted.textContent).not.toContain(t("en", "picksHeldLost"));
  release();

  await until(() => expect(mounted.textContent).toContain(t("en", "picksHeldLost")));
});
