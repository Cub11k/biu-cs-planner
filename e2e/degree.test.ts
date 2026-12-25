import { expect, it } from "vitest";
import { see, withApp } from "./app.ts";
import { REQUIREMENTS_NAME } from "./data.ts";
import { open, plan, progress } from "./screens.ts";

it("plans the degree: Cohort, Program, a Plan from the Suggested Layout, a Course passed, and Progress follows", () =>
  withApp(async ({ page, stateFile }) => {
    const degree = progress(page);
    const semesters = plan(page);

    await open(page, "Progress");
    await degree.setCohort("2026-27", "Semester A");
    await degree.chooseProgram(`Invented Program (${REQUIREMENTS_NAME})`);
    await see(degree.chosen).toContainText("Semester A, 2026-27");
    await see(degree.requirement("Still to choose", "First requirement")).toBeVisible();

    await open(page, "Plan");
    await semesters.fromSuggestedLayout();
    await see(semesters.semester("Semester A 2026-27").getByRole("article", { name: "Invented Programming" })).toBeVisible();
    await see(semesters.semester("Semester B 2026-27").getByRole("article", { name: "Invented Structures" })).toBeVisible();
    await semesters.setStatus("Invented Programming", "Passed");
    // the badge and not the list of statuses, which always holds the word
    await see(semesters.card("Invented Programming").locator("[data-status-badge]")).toHaveText("Passed");

    await open(page, "Progress");
    await see(degree.requirement("Done", "First requirement")).toBeVisible();
    await see(degree.requirement("On track if your Plan holds", "Second requirement")).toBeVisible();

    await page.reload();
    await see(degree.requirement("Done", "First requirement")).toBeVisible();
    await see(degree.requirement("On track if your Plan holds", "Second requirement")).toBeVisible();
    const saved = await stateFile();
    expect(saved.cohort).toEqual({ academicYear: 2027, semester: "fall" });
    expect(saved.programs).toEqual([{ requirementsFile: REQUIREMENTS_NAME }]);
    expect(saved.attempts).toEqual([
      { id: expect.any(String), courseNumber: "89-110", academicYear: 2027, semester: "fall", status: "passed" },
      { id: expect.any(String), courseNumber: "89-111", academicYear: 2027, semester: "spring", status: "planned" },
    ]);
  }));
