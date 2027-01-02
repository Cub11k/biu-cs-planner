import { expect, it } from "vitest";
import { see, withApp } from "./app.ts";
import { open, timetable, workspace } from "./screens.ts";

it("builds a Timetable: Picks, a Clash, a Blocked Time, a second Variant, and a suggestion taken and undone", () =>
  withApp(async ({ page, stateFile }) => {
    const screen = timetable(page);

    await screen.addCourse("Invented Programming");
    await see(screen.trayEntry("Invented Programming")).toContainText("Pick: lecture");
    await screen.addCourse("Invented Algebra");
    await see(screen.trayEntry("Invented Algebra")).toContainText("Pick: lecture");

    await screen.openCourse("Invented Programming");
    await screen.group("89-110 · Lecture · 01").click();
    await see(screen.group("89-110 · Lecture · 01")).toHaveAttribute("aria-pressed", "true");
    await screen.group("89-110 · Tirgul · 01").click();
    await see(screen.group("89-110 · Tirgul · 01")).toHaveAttribute("aria-pressed", "true");
    await screen.allCourses();
    await see(screen.trayEntry("Invented Programming")).toContainText("Lecture 01, Tirgul 01");
    await see(screen.trayEntry("Invented Programming")).toContainText("Ready");

    await screen.openCourse("Invented Algebra");
    await screen.group("89-120 · Lecture · 01").click();
    await screen.allCourses();
    await see(screen.trayEntry("Invented Algebra")).toContainText("Lecture 01");
    await see(screen.warning("clashes with Invented")).toBeVisible();

    await screen.show("Exams");
    await see(screen.exams).toContainText("No published exam yet: Invented Programming and Invented Algebra.");
    await screen.show("Week");

    await screen.blockTime("Wednesday", "08:00", "10:00", "Work");
    await see(screen.week.getByText("Work")).toBeVisible();

    await screen.duplicateVariant();
    await see(screen.variants).toHaveCount(2);

    await screen.suggest();
    await screen.takeFirstSuggestion();
    await see(screen.variants).toHaveCount(3);
    await see(screen.warning("clashes with Invented")).toBeHidden();
    // which Groups are best is the Generator's own tests' to say; here, every Lesson Type got one
    const suggested = (await stateFile()).timetables[0].variants[2].picks as { courseNumber: string; lessonType: string }[];
    expect(suggested.map((pick) => `${pick.courseNumber} ${pick.lessonType}`).sort()).toEqual([
      "89-110 הרצאה",
      "89-110 תרגיל",
      "89-120 הרצאה",
    ]);
    await screen.undo();
    await see(page.getByText("Undid making a suggested variant.")).toBeVisible();
    await see(screen.variants).toHaveCount(2);

    await page.reload();
    await see(screen.variants).toHaveCount(2);
    await see(screen.trayEntry("Invented Programming")).toContainText("Tirgul 01");
    await see(screen.warning("clashes with Invented")).toBeVisible();
    await see(screen.week.getByText("Work")).toBeVisible();

    const picks = [
      { courseNumber: "89-110", lessonType: "הרצאה", groupNumber: "01" },
      { courseNumber: "89-110", lessonType: "תרגיל", groupNumber: "01" },
      { courseNumber: "89-120", lessonType: "הרצאה", groupNumber: "01" },
    ];
    expect((await stateFile()).timetables).toMatchObject([
      {
        academicYear: 2027,
        semester: "fall",
        variants: [
          { name: "A", primary: true, tray: ["89-110", "89-120"], picks },
          { name: "B", primary: false, tray: ["89-110", "89-120"], picks },
        ],
        blockedTimes: [{ semester: "fall", day: "wednesday", start: "08:00", end: "10:00", label: "Work" }],
      },
    ]);
  }));

it("marks the Picks an import moved or dropped, and takes the new times in one step that Undo takes back (#586)", () =>
  withApp(async ({ page, stateFile }) => {
    const screen = timetable(page);
    await screen.addCourse("Invented Programming");
    await screen.openCourse("Invented Programming");
    for (const group of ["89-110 · Lecture · 01", "89-110 · Tirgul · 01"]) {
      await screen.group(group).click();
      await see(screen.group(group)).toHaveAttribute("aria-pressed", "true");
    }
    const picked = (await stateFile()).timetables;

    // a crawl with the lecture on another day, and no tirgul
    const files = workspace(page);
    await open(page, "Workspace");
    const row = { code: "89110", name: "תכנות מומצא", group: "01", teachers: "", kind: "הרצאה", semester: "סמסטר א'", day: "ד'", hours: "14:00 - 16:00" };
    await files.chooseCrawls({ "crawl.json": { meta: { label: "2027-programming" }, rows: [row] } });
    await see(files.declineCatalog).toBeVisible();
    await files.importCatalog.click();
    await see(page.getByText("In these variants, groups you picked differ from the catalog as it is now:")).toBeVisible();
    expect((await stateFile()).timetables).toEqual(picked);

    await page.getByRole("link", { name: /^Semester A, variant .*A/ }).click();
    await see(screen.variants).toContainText(["new times"]);
    await see(screen.variants).toContainText(["group gone"]);
    await see(screen.trayEntry("Invented Programming")).toContainText("Lecture 01: changed since you picked it");
    await see(screen.trayEntry("Invented Programming")).toContainText("Tirgul 01: no longer offered");

    await screen.warning("Lecture 01 changed since you picked it").click();
    await see(page.getByText(/When picked: Sunday .*10:00–12:00.*Now: Wednesday .*14:00–16:00/)).toBeVisible();
    await page.getByRole("button", { name: "Use the new times" }).click();
    await see(page.getByText("Changed since you picked it")).toHaveCount(0);
    await see(screen.warning("Lecture 01 changed since you picked it")).toHaveCount(0);
    const lecture = async () => (await stateFile()).timetables[0].variants[0].picks[0].meetings;
    expect(await lecture()).toEqual([{ semester: "fall", day: "wednesday", start: "14:00", end: "16:00" }]);

    await screen.undo();
    await see(page.getByText("Undid using new times.")).toBeVisible();
    await see(page.getByText("Changed since you picked it", { exact: true })).toBeVisible();
    expect((await stateFile()).timetables).toEqual(picked);
  }));
