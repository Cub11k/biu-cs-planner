import { expect, it } from "vitest";
import { see, withApp } from "./app.ts";
import { CRAWL, FIRST_USE_REQUIREMENTS, REQUIREMENTS_NAME } from "./data.ts";
import { open, plan, progress, timetable, workspace } from "./screens.ts";

it("restores a backup: the Timetable goes back to what it held before the last edit", () =>
  withApp(async ({ page, stateFile }) => {
    const { addCourse, trayEntry } = timetable(page);
    await addCourse("Invented Programming");
    await see(trayEntry("Invented Programming")).toBeVisible();
    await addCourse("Invented Algebra");
    await see(trayEntry("Invented Algebra")).toBeVisible();

    await open(page, "Workspace");
    // the first save replaced nothing, so only the second left a backup
    await see(workspace(page).restores).toHaveCount(1);
    // the browser is an American one, and the backup is listed in no locale's form (#580)
    await see(page.getByRole("listitem").filter({ has: workspace(page).restores })).toContainText(/\d{4}-\d\d-\d\d\s[\d:]+\u2069/);
    await workspace(page).restores.click();
    await see(page.getByText("Restored the backup from")).toBeVisible();

    await open(page, "Timetable");
    await see(trayEntry("Invented Programming")).toBeVisible();
    await see(trayEntry("Invented Algebra")).toHaveCount(0);

    await page.reload();
    await see(trayEntry("Invented Programming")).toBeVisible();
    await see(trayEntry("Invented Algebra")).toHaveCount(0);
    expect((await stateFile()).timetables).toMatchObject([{ variants: [{ tray: ["89-110"] }] }]);
  }));

it("shows what crawls would leave in the Catalog and change in it, writes them only once confirmed", () =>
  withApp(async ({ page }) => {
    const row = { code: "89130", name: "גרפים מומצאים", group: "01", teachers: "", kind: "הרצאה", semester: "סמסטר א'", day: "ד'", hours: "10:00 - 12:00" };
    const crawl = { meta: { label: "2027-invented" }, rows: [row] };
    const { chooseCrawls, importCatalog, declineCatalog } = workspace(page);
    await open(page, "Workspace");

    await chooseCrawls({ "crawl.json": crawl });
    await see(page.getByText("the catalog for 2026-27 would hold 4 offerings and 7 groups")).toBeVisible();
    await declineCatalog.click();
    await see(page.getByText("would hold")).toHaveCount(0);

    // the same counts again, so declining stored nothing
    await chooseCrawls({ "crawl.json": { ...crawl, rows: [{ ...row, code: "89131" }] } });
    await see(page.getByText("would hold 4 offerings and 7 groups")).toBeVisible();

    // two at once: one with a row that cannot be read, one that gives a Course in another Semester
    await chooseCrawls({
      "graphs.json": { ...crawl, rows: [{ ...row, hours: "1000 - 1200" }] },
      "programming.json": { meta: { label: "2027-programming" }, rows: [{ ...row, code: "89110", semester: "סמסטר ב'" }, { ...row, code: "89132" }] },
    });
    await see(page.getByText(/graphs\.json.*89-130.*could not be read, so it is missing/)).toBeVisible();
    await see(page.getByText("No longer offered as a course of Semester A.")).toBeVisible();

    // two at once, one of which moves a Group and leaves two out
    const moved = { ...row, code: "89110", name: "תכנות מומצא" };
    await chooseCrawls({ "graphs.json": crawl, "programming.json": { meta: { label: "2027-programming" }, rows: [moved] } });
    await see(page.getByText("Groups added: 1. Removed: 2. Moved to other times: 1.")).toBeVisible();
    await see(page.getByText("Moved: group 01 (Lecture; Semester A)")).toBeVisible();
    await importCatalog.click();
    await see(page.getByText("The catalog for 2026-27 now holds 4 offerings and 5 groups.")).toBeVisible();
  }));

it("changes the Warnings of the Exams and of the Plan with the two settings that they go by", () =>
  withApp(
    async ({ page, stateFile }) => {
      const files = workspace(page);
      const week = timetable(page);
      const overLimit = page.getByText("10 credits, above your limit of 3.");
      const tooClose = week.warning("1 exam gap under 10 days");

      await page.getByRole("link", { name: "Set up", exact: true }).click();
      await files.create();
      // the exams of the crawl's two Courses are 9 days apart, and the Plan is of two Courses of 5 credits
      await files.chooseCrawls({ "crawl.json": CRAWL });
      await files.importCatalog.click();
      await see(files.held("2026-27")).toBeVisible();
      await files.importRequirements(`${REQUIREMENTS_NAME}.json`, FIRST_USE_REQUIREMENTS);
      await see(files.held("Invented Program")).toBeVisible();
      await open(page, "Progress");
      await progress(page).setCohort("2026-27", "Semester A");
      await progress(page).chooseProgram(`Invented Program (${REQUIREMENTS_NAME})`);
      // the layout is the saved Program's, and leaving before that is saved finds none
      await see(progress(page).requirement("Still to choose", "Invented core")).toBeVisible();
      await open(page, "Plan");
      await plan(page).fromSuggestedLayout();
      await see(plan(page).card("Invented Workshop")).toBeVisible();
      await see(page.getByText("above your limit")).toHaveCount(0);

      await open(page, "Timetable");
      await week.addCourse("Invented Algebra");
      await week.openCourse("Invented Algebra");
      await week.group("89-120 · Lecture · 01").click();
      await week.allCourses();
      await week.openCourse("Invented Programming");
      await week.group("89-110 · Lecture · 02").click();
      await week.allCourses();
      await week.show("Exams");
      await see(week.exams).toContainText("Invented Algebra");
      await see(week.exams).toContainText("Invented Programming");
      await see(week.warning("exam gap")).toHaveCount(0);

      await open(page, "Workspace");
      await files.setNumber("Exam spacing, in days", "10");
      await files.setNumber("Credit load limit for a semester", "3");
      await expect.poll(async () => (await stateFile()).settings).toMatchObject({ examSpacingDays: 10, creditLoadLimit: 3 });

      await open(page, "Plan");
      await see(overLimit).toBeVisible();
      await open(page, "Timetable");
      await week.show("Exams");
      await see(tooClose).toBeVisible();

      await open(page, "Workspace");
      await files.setNumber("Exam spacing, in days", "0");
      await expect.poll(async () => (await stateFile()).settings.examSpacingDays).toBe(0);
      await open(page, "Timetable");
      await week.show("Exams");
      await see(week.exams).toContainText("Invented Algebra");
      await see(week.warning("exam gap")).toHaveCount(0);
    },
    { emptyFolder: true },
  ));
