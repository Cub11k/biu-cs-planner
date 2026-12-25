import type { Locator, Page } from "playwright";

/**
 * How a student finds each control, one block per screen, by what it says. A screen that changes
 * is one line changed here.
 */

export type Screen = "Timetable" | "Plan" | "Progress" | "Workspace";

export const open = (page: Page, screen: Screen): Promise<void> =>
  page.getByRole("navigation").getByRole("link", { name: screen, exact: true }).click();

export const timetable = (page: Page) => {
  const tray = page.getByRole("region", { name: "To schedule" });
  const blocked = page.getByRole("region", { name: "Blocked times" });
  // the inner of two: the Semester tabs control a panel as well, around the whole screen
  const week = page.getByRole("tabpanel").last();
  return {
    addCourse: (course: string) => page.getByRole("button", { name: `Add ${course} to the courses to schedule` }).click(),
    /** A Course waiting in the Tray, with what is picked for it. */
    trayEntry: (course: string) => tray.getByRole("listitem").filter({ hasText: course }),
    showGroups: (course: string) => tray.getByRole("button", { name: course }).first().click(),
    /** A Group on the week: `89-110 · Lecture · 01`. */
    group: (said: string) => week.getByRole("button", { name: said }),
    week,
    variants: page.getByRole("tablist", { name: "Variants" }).getByRole("tab"),
    duplicateVariant: () => page.getByRole("button", { name: "Duplicate", exact: true }).click(),
    blockTime: async (day: string, start: string, end: string, label: string) => {
      await blocked.getByRole("button", { name: "Add blocked time" }).click();
      await blocked.getByLabel("Day").selectOption(day);
      await blocked.getByLabel("From").fill(start);
      await blocked.getByLabel("Until").fill(end);
      await blocked.getByLabel("Label").fill(label);
      await blocked.getByRole("button", { name: "Save" }).click();
    },
    suggest: () => page.getByRole("button", { name: "Suggest timetables" }).click(),
    takeFirstSuggestion: () => page.getByRole("button", { name: "Make a variant of this" }).first().click(),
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
