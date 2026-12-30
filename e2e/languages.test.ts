import { expect, it } from "vitest";
import { see, withApp } from "./app.ts";

/** Each screen's link in both languages, and something of its own it says in each. */
const SCREENS = [
  { english: "Overview", said: "Nothing picked yet.", hebrew: "סקירה", saidHebrew: "עדיין לא נבחרה אף קבוצה." },
  { english: "Timetable", said: "Time to keep free", hebrew: "מערכת שעות", saidHebrew: "זמן להשאיר פנוי" },
  { english: "Plan", said: "Fill from the Suggested Layout", hebrew: "תוכנית", saidHebrew: "מילוי מהפריסה המומלצת" },
  { english: "Progress", said: "You have not chosen your program yet", hebrew: "התקדמות", saidHebrew: "עדיין לא בחרת" },
  { english: "Courses", said: "Invented Algebra", hebrew: "קורסים", saidHebrew: "אלגברה מומצאת" },
];

/** The one the menu opens (#483), which is named the same way. */
const FILES = { english: "Files and backups", said: "Catalogs", hebrew: "קבצים וגיבויים", saidHebrew: "קטלוגים" };

it("opens every screen in English, left to right, and in Hebrew, right to left", () =>
  withApp(async ({ page, stateFile }) => {
    const shell = page.locator("[dir]").first();
    const show = (screen: string) => page.getByRole("navigation").getByRole("link", { name: screen, exact: true }).click();

    for (const { english, said } of SCREENS) {
      await show(english);
      await see(page.getByText(said).first()).toBeVisible();
      await see(shell).toHaveAttribute("dir", "ltr");
    }

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("link", { name: FILES.english }).click();
    await see(page.getByRole("heading", { name: FILES.said })).toBeVisible();

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "עברית" }).click();
    await see(page.getByRole("button", { name: "הגדרות", exact: true })).toBeVisible();
    for (const { hebrew, saidHebrew } of SCREENS) {
      await show(hebrew);
      // opened afresh, so the language is the one saved and not the one this page still holds
      await page.reload();
      await see(page.getByText(saidHebrew).first()).toBeVisible();
      await see(shell).toHaveAttribute("dir", "rtl");
      const links = page.getByRole("navigation").getByRole("link");
      expect((await links.first().boundingBox())!.x).toBeGreaterThan((await links.last().boundingBox())!.x);
    }
    await page.getByRole("button", { name: "הגדרות", exact: true }).click();
    await page.getByRole("link", { name: FILES.hebrew }).click();
    await page.reload();
    await see(page.getByRole("heading", { name: FILES.saidHebrew })).toBeVisible();
    await see(shell).toHaveAttribute("dir", "rtl");
    expect((await stateFile()).settings.language).toBe("he");
  }));
