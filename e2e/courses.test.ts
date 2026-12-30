import { expect, it } from "vitest";
import { see, withApp } from "./app.ts";
import { REQUIREMENTS_NAME } from "./data.ts";
import { courses, open, progress } from "./screens.ts";

it("finds a Course by a filter, opens it, goes on to its Prerequisite, and comes back to the list as it was (#566)", () =>
  withApp(async ({ page }) => {
    const catalog = courses(page);
    const name = page.getByRole("heading", { level: 1 });
    await open(page, "Progress");
    await progress(page).chooseProgram(`Invented Program (${REQUIREMENTS_NAME})`);
    await see(progress(page).chosen).toBeVisible();

    await page.goto(new URL("/courses?year=2027&semester=fall", page.url()).href);
    await see(catalog.listed).toHaveCount(2);
    await catalog.day.selectOption("Thursday");
    await see(catalog.listed).toHaveCount(1);
    await catalog.search.fill("algebra");
    await see(page.getByRole("status").filter({ hasText: "1 course" })).toBeVisible();
    const list = page.url();

    await catalog.listed.click();
    await see(name).toHaveText("Invented Algebra");
    await see(catalog.part("Groups").getByRole("listitem")).toHaveCount(2);
    await see(catalog.part("Exams")).toContainText("No exam dates are published yet.");
    await see(catalog.part("Counts toward")).toContainText("None of its requirements takes this course.");
    await see(catalog.part("Prerequisites")).toContainText("with a grade of at least 70");

    await catalog.part("Prerequisites").getByRole("link", { name: "Invented Programming" }).click();
    await see(name).toHaveText("Invented Programming");
    await see(catalog.part("Counts toward")).toContainText("First requirement");
    await see(catalog.part("Prerequisites")).toContainText("The Requirements File gives none for this course.");

    await catalog.allCourses();
    await see(catalog.search).toHaveValue("algebra");
    await see(catalog.day).toHaveValue("thursday");
    await see(catalog.listed).toBeFocused();
    expect(page.url()).toBe(list);
  }));
