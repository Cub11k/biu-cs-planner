import { expect, it } from "vitest";
import { see, withApp } from "./app.ts";
import { REQUIREMENTS_NAME } from "./data.ts";
import { open, overview, plan, progress } from "./screens.ts";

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

it("lays the Plan out by study year for a Spring start, on the Plan and the Overview, and by Academic Year again for a Fall one (#553)", () =>
  withApp(async ({ page, picture }) => {
    const semesters = plan(page);
    const headings = page.getByRole("main").getByRole("heading", { level: 2 });

    await open(page, "Progress");
    await progress(page).setCohort("2026-27", "Semester B");
    await progress(page).chooseProgram(`Invented Program (${REQUIREMENTS_NAME})`);
    await see(progress(page).chosen).toContainText("Semester B, 2026-27");
    await open(page, "Plan");
    await see(headings).toHaveText(["Year 1", "Year 2", "Year 3"]);
    await see(semesters.year("Year 1").getByRole("heading", { level: 3 })).toHaveText(["Semester B 2026-27", "Semester A 2027-28"]);

    // year 1's Courses, the Spring one first, because that is when this student starts
    await semesters.fromSuggestedLayout();
    await see(semesters.year("Year 1").getByRole("article")).toHaveCount(2);
    await see(semesters.semester("Semester B 2026-27").getByRole("article", { name: "Invented Structures" })).toBeVisible();
    await see(semesters.semester("Semester A 2027-28").getByRole("article", { name: "Invented Programming" })).toBeVisible();
    await picture("plan-spring");

    await open(page, "Overview");
    await see(overview(page).pane("Plan").getByRole("region", { name: "Year 1" }).getByRole("article")).toHaveCount(2);

    await open(page, "Progress");
    await page.getByRole("button", { name: "Change", exact: true }).click();
    await progress(page).setCohort("2026-27", "Semester A");
    await see(progress(page).chosen).toContainText("Semester A, 2026-27");
    await open(page, "Plan");
    await see(headings).toHaveText(["2026-27", "2027-28", "2028-29"]);
  }));
