import { expect, it } from "vitest";
import { see, withApp } from "./app.ts";

/** Each screen's link in both languages, and something of its own it says in each. */
const SCREENS = [
  { english: "Timetable", said: "Courses in the catalog", hebrew: "מערכת שעות", saidHebrew: "קורסים בקטלוג" },
  { english: "Plan", said: "New Plan from Suggested Layout", hebrew: "תוכנית", saidHebrew: "תוכנית חדשה מהפריסה המומלצת" },
  { english: "Progress", said: "You have not chosen your program yet", hebrew: "התקדמות", saidHebrew: "עדיין לא בחרת" },
  { english: "Workspace", said: "Backups", hebrew: "סביבת עבודה", saidHebrew: "גיבויים" },
];

it("opens every screen in English, left to right, and in Hebrew, right to left", () =>
  withApp(async ({ page, stateFile }) => {
    const shell = page.locator("[dir]").first();
    const show = (screen: string) => page.getByRole("navigation").getByRole("link", { name: screen, exact: true }).click();

    for (const { english, said } of SCREENS) {
      await show(english);
      await see(page.getByText(said).first()).toBeVisible();
      await see(shell).toHaveAttribute("dir", "ltr");
    }

    await page.getByRole("button", { name: "עברית" }).click();
    await see(page.getByRole("button", { name: "English" })).toBeVisible();
    for (const { hebrew, saidHebrew } of SCREENS) {
      await show(hebrew);
      // opened afresh, so the language is the one saved and not the one this page still holds
      await page.reload();
      await see(page.getByText(saidHebrew).first()).toBeVisible();
      await see(shell).toHaveAttribute("dir", "rtl");
      const links = page.getByRole("navigation").getByRole("link");
      expect((await links.first().boundingBox())!.x).toBeGreaterThan((await links.last().boundingBox())!.x);
    }
    expect((await stateFile()).settings.language).toBe("he");
  }));
