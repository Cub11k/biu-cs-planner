import type { Locator, Page } from "playwright";

/**
 * How a student finds each control, one block per screen, by what it says. A screen that changes
 * is one line changed here.
 */

export type Screen = "Timetable" | "Plan" | "Progress" | "Workspace";

export const open = (page: Page, screen: Screen): Promise<void> =>
  page.getByRole("navigation").getByRole("link", { name: screen, exact: true }).click();

export const timetable = (page: Page) => {
  const tray = page.getByRole("region", { name: "Courses", exact: true });
  const blocked = page.getByRole("region", { name: "Time to keep free" });
  const week = page.getByRole("tabpanel");
  const dialog = page.getByRole("dialog");
  return {
    /** Adds a Course and goes back to the list; adding opens it. */
    addCourse: async (course: string) => {
      await tray.getByRole("button", { name: "Add a course" }).click();
      await dialog.getByRole("searchbox").fill(course);
      await dialog.getByRole("button", { name: `Add ${course}` }).click();
      await page.getByRole("button", { name: "All courses" }).click();
    },
    /** A Course in the list, with what is picked for it and what it still needs. */
    trayEntry: (course: string) => tray.getByRole("listitem").filter({ hasText: course }),
    openCourse: (course: string) => tray.getByRole("listitem").getByRole("button", { name: course }).click(),
    allCourses: () => page.getByRole("button", { name: "All courses" }).click(),
    /** An entry of the line under the week. */
    warning: (said: string) => page.getByRole("group", { name: "What to look at in this week" }).getByText(said),
    /** A Group on the week: `89-110 · Lecture · 01`. */
    group: (said: string) => week.getByRole("button", { name: said }),
    week,
    variants: page.getByRole("tablist", { name: "Variants" }).getByRole("tab"),
    duplicateVariant: async () => {
      await page.getByRole("button", { name: "Variant actions" }).click();
      await page.getByRole("button", { name: "Duplicate this variant" }).click();
    },
    blockTime: async (day: string, start: string, end: string, label: string) => {
      await blocked.getByRole("button", { name: "Add" }).click();
      await dialog.getByLabel("What for").fill(label);
      await dialog.getByLabel("Day").selectOption(day);
      await dialog.getByLabel("From").fill(start);
      await dialog.getByLabel("Until").fill(end);
      await dialog.getByRole("button", { name: "Save" }).click();
    },
    suggest: () => page.getByRole("button", { name: "Suggest a week" }).click(),
    takeFirstSuggestion: () => page.getByRole("button", { name: "Use this week" }).first().click(),
    undo: () => page.getByRole("button", { name: "Undo", exact: true }).click(),
  };
};

export const progress = (page: Page) => ({
  setCohort: async (year: string, semester: string) => {
    await page.getByLabel("Academic year started").selectOption(year);
    await page.getByLabel("Semester started").selectOption(semester);
    await page.getByRole("button", { name: "Set cohort" }).click();
  },
  cohort: page.getByRole("form", { name: "Cohort" }),
  /** `program` as the list says it: the Program's name and its Requirements File. */
  chooseProgram: async (program: string) => {
    await page.getByRole("combobox", { name: "Program" }).selectOption(program);
    await page.getByRole("button", { name: "Choose", exact: true }).click();
  },
  requirement: (name: string): Locator => page.getByRole("treeitem").filter({ hasText: name }),
  showIfPlanHolds: () => page.getByRole("button", { name: "If my Plan holds" }).click(),
});

export const plan = (page: Page) => {
  const card = (course: string): Locator => page.getByRole("article", { name: course });
  return {
    fromSuggestedLayout: () => page.getByRole("button", { name: "Fill from the Suggested Layout" }).click(),
    semester: (name: string) => page.getByRole("region", { name }),
    card,
    /** Opens the editor at the card, sets the status in it, and shuts it. */
    setStatus: async (course: string, status: string) => {
      await card(course).getByRole("button", { name: course }).click();
      await card(course).getByRole("group", { name: "Status" }).getByRole("button", { name: status }).click();
      await card(course).getByRole("button", { name: "Close" }).click();
    },
  };
};

export const workspace = (page: Page) => ({
  restores: page.getByRole("button", { name: "Restore the backup from" }),
});
