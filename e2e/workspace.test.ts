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
