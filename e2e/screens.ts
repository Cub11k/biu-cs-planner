import type { Locator, Page } from "playwright";

/**
 * How a student finds each control, one block per screen, by what it says. A screen that changes
 * is one line changed here.
 */

export type Screen = "Overview" | "Timetable" | "Plan" | "Progress" | "Workspace";

export const open = async (page: Page, screen: Screen): Promise<void> => {
  // the Workspace screen is in the menu, by what it holds (#483)
  if (screen !== "Workspace") return page.getByRole("navigation").getByRole("link", { name: screen, exact: true }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("link", { name: "Files and backups", exact: true }).click();
};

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
    /** The Exam Timeline, in the place of the week. */
    exams: page.getByRole("region", { name: "Exam period" }),
    show: (view: "Week" | "Exams") => page.getByRole("button", { name: view, exact: true }).click(),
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

export const overview = (page: Page) => ({
  /** A pane by its screen's name, which is a region. */
  pane: (name: "Week" | "Exams" | "Plan" | "Progress") => page.getByRole("region", { name: new RegExp(`^${name}`) }),
  chooseSemester: async (from: string, to: string) => {
    await page.getByRole("button", { name: from }).click();
    await page.getByRole("button", { name: to, exact: true }).click();
  },
});

export const progress = (page: Page) => ({
  setCohort: async (year: string, semester: string) => {
    await page.getByLabel("Year started").selectOption(year);
    await page.getByLabel("Semester started").selectOption(semester);
  },
  /** The line that says what Progress is for, which "Change" opens from. */
  chosen: page.getByText("Started: "),
  /** `program` as the list says it: the Program's name and its Requirements File. */
  chooseProgram: async (program: string) => {
    await page.getByRole("combobox", { name: "Program" }).selectOption(program);
    await page.getByRole("button", { name: "Choose", exact: true }).click();
  },
  /** A top-level Requirement, in the section that says where it stands. */
  requirement: (standing: "Still to choose" | "On track if your Plan holds" | "Done", name: string): Locator =>
    page
      .locator("section[data-section]")
      .filter({ has: page.getByRole("heading", { name: standing, exact: true }) })
      .locator("details")
      .filter({ hasText: name }),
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
  chooseCrawls: (crawls: Record<string, unknown>) =>
    page.getByLabel("Choose crawl files…").setInputFiles(
      Object.entries(crawls).map(([name, crawl]) => ({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(crawl)) })),
    ),
  importCatalog: page.getByRole("button", { name: "Import the catalog" }),
  declineCatalog: page.getByRole("button", { name: "Don't import" }),
});
