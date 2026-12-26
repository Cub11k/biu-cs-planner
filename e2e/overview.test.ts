import { expect, it } from "vitest";
import { see, withApp } from "./app.ts";
import { REQUIREMENTS_NAME } from "./data.ts";
import { open, overview, plan, progress, timetable } from "./screens.ts";

it("shows a Pick, the Plan and Progress at once, opens each screen from its pane, and saves nothing of its own", () =>
  withApp(async ({ page, stateFile }) => {
    const screen = timetable(page);
    const { pane, chooseSemester } = overview(page);

    await screen.addCourse("Invented Programming");
    await screen.openCourse("Invented Programming");
    await screen.group("89-110 · Lecture · 01").click();
    await see(screen.group("89-110 · Lecture · 01")).toHaveAttribute("aria-pressed", "true");

    await open(page, "Progress");
    await progress(page).setCohort("2026-27", "Semester A");
    await progress(page).chooseProgram(`Invented Program (${REQUIREMENTS_NAME})`);
    await see(progress(page).chosen).toBeVisible();
    await open(page, "Plan");
    await plan(page).fromSuggestedLayout();
    await see(plan(page).card("Invented Structures")).toBeVisible();

    await open(page, "Overview");
    await see(pane("Week")).toContainText("89-110 · Lecture · 01");
    await see(pane("Exams")).toContainText("No published exam yet: Invented Programming");
    await see(pane("Plan")).toContainText("Invented Structures");
    await see(pane("Progress")).toContainText("Nothing is left to choose.");
    const before = await stateFile();

    await chooseSemester("Semester A, 2026-27", "Semester B");
    await see(pane("Week")).toContainText("Nothing picked yet.");
    await page.reload();
    await see(pane("Week")).toContainText("Nothing picked yet.");
    await chooseSemester("Semester B, 2026-27", "Semester A");
    await see(pane("Week")).toContainText("89-110 · Lecture · 01");

    // anywhere on the pane, and not on its name alone
    await pane("Exams").click();
    await see(screen.exams).toBeVisible();
    await page.goBack();
    await pane("Plan").click();
    await see(plan(page).semester("Semester B 2026-27")).toBeVisible();
    await page.goBack();
    await see(pane("Progress")).toBeVisible();
    expect(await stateFile()).toEqual(before);
  }));
