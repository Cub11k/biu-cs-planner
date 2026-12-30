import { expect, it } from "vitest";
import { see, withApp } from "./app.ts";
import { open, timetable, workspace } from "./screens.ts";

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
