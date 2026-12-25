import { expect, it } from "vitest";
import { see, withApp } from "./app.ts";
import { timetable } from "./screens.ts";

it("builds a Timetable: Picks, a Clash, a Blocked Time, a second Variant, and a suggestion taken and undone", () =>
  withApp(async ({ page, stateFile }) => {
    const screen = timetable(page);

    await screen.addCourse("Invented Programming");
    await see(screen.trayEntry("Invented Programming")).toContainText("Pick a group: lecture");
    await screen.addCourse("Invented Algebra");
    await see(screen.trayEntry("Invented Algebra")).toContainText("Pick a group: lecture");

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
