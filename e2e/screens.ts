import type { Locator, Page } from "playwright";
import { STRING_KEYS, t, type Language } from "../web/src/i18n/strings.ts";

/**
 * How a student finds each control, one block per screen, by what it says. A screen that changes
 * is one line changed here.
 *
 * A control is written here in English, and `speak` gives what the page says for it in Hebrew. What a
 * caller passes is what is on the screen, except where `say` is applied to it here.
 */

/** `say`: an English sentence of the app, `{placeholders}` and all, as the page says it in `language`. */
export const speak =
  (language: Language) =>
  (english: string, values?: Record<string, string | number>): string => {
    const keys = STRING_KEYS.filter((key) => t("en", key) === english);
    const [said, ...others] = new Set(keys.map((key) => t(language, key, values)));
    if (said === undefined || others.length > 0) {
      throw new Error(`the app has ${said === undefined ? "nothing" : "more than one thing"} to say in ${language} for “${english}”`);
    }
    return said;
  };

export type Screen = "Overview" | "Timetable" | "Plan" | "Progress" | "Courses" | "Workspace";

export const open = async (page: Page, screen: Screen, language: Language = "en"): Promise<void> => {
  const say = speak(language);
  // the Workspace screen is in the menu, by what it holds (#483)
  if (screen !== "Workspace") return page.getByRole("navigation").getByRole("link", { name: say(screen), exact: true }).click();
  await page.getByRole("button", { name: say("Settings"), exact: true }).click();
  await page.getByRole("link", { name: say("Files and backups"), exact: true }).click();
};

export const timetable = (page: Page, language: Language = "en") => {
  const say = speak(language);
  const tray = page.getByRole("region", { name: say("Courses"), exact: true });
  const blocked = page.getByRole("region", { name: say("Time to keep free") });
  const week = page.getByRole("tabpanel");
  const dialog = page.getByRole("dialog");
  return {
    /** Adds a Course and goes back to the list; adding opens it. */
    addCourse: async (course: string) => {
      await tray.getByRole("button", { name: say("Add a course") }).click();
      await dialog.getByRole("searchbox").fill(course);
      await dialog.getByRole("button", { name: say("Add {course}", { course }) }).click();
      await page.getByRole("button", { name: say("All courses") }).click();
    },
    /** A Course in the list, with what is picked for it and what it still needs. */
    trayEntry: (course: string) => tray.getByRole("listitem").filter({ hasText: course }),
    openCourse: (course: string) => tray.getByRole("listitem").getByRole("button", { name: course }).click(),
    allCourses: () => page.getByRole("button", { name: say("All courses") }).click(),
    /** An entry of the line under the week. */
    warning: (said: string) => page.getByRole("group", { name: say("What to look at in this week") }).getByText(said),
    /** A Group on the week: `89-110 · Lecture · 01`. Not looked for in `week`, which is one only once there is a Variant. */
    group: (said: string) => page.getByRole("button", { name: said }),
    week,
    /** The Exams, in the place of the week. */
    exams: page.getByRole("region", { name: say("Exam period") }),
    show: (view: "Week" | "Exams") => page.getByRole("button", { name: say(view), exact: true }).click(),
    variants: page.getByRole("tablist", { name: say("Variants") }).getByRole("tab"),
    duplicateVariant: async () => {
      await page.getByRole("button", { name: say("Variant actions") }).click();
      await page.getByRole("button", { name: say("Duplicate this variant") }).click();
    },
    blockTime: async (day: string, start: string, end: string, label: string) => {
      await blocked.getByRole("button", { name: say("Add") }).click();
      await dialog.getByLabel(say("What for")).fill(label);
      await dialog.getByLabel(say("Day")).selectOption(say(day));
      await dialog.getByRole("combobox", { name: say("From") }).fill(start);
      await dialog.getByRole("combobox", { name: say("Until") }).fill(end);
      await dialog.getByRole("button", { name: say("Save") }).click();
    },
    suggest: () => page.getByRole("button", { name: say("Suggest a week") }).click(),
    /** What the suggestions are to be; opens on filling in a Variant that has Picks. */
    suggestWhat: (what: "Keep what I picked and fill in the rest" | "A whole new week") =>
      dialog.getByRole("combobox", { name: say("Suggest") }).selectOption(say(what)),
    takeFirstSuggestion: () => page.getByRole("button", { name: say("Use this week") }).first().click(),
    /** Marks the Variant shown as the one registered with, and brings the Plan along. */
    register: async () => {
      await page.getByRole("button", { name: say("Variant actions") }).click();
      await page.getByRole("button", { name: say("I registered with this one") }).click();
      await dialog.getByRole("button", { name: say("Apply all and mark registered") }).click();
    },
    undo: () => page.getByRole("button", { name: say("Undo"), exact: true }).click(),
  };
};

export const overview = (page: Page, language: Language = "en") => {
  const say = speak(language);
  return {
    /** A pane by its screen's name, which is a region. */
    pane: (name: "Week" | "Exams" | "Plan" | "Progress") => page.getByRole("region", { name: new RegExp(`^${say(name)}`) }),
    chooseSemester: async (from: string, to: string) => {
      await page.getByRole("button", { name: from }).click();
      await page.getByRole("button", { name: to, exact: true }).click();
    },
  };
};

/** Progress keeps a name whole inside a sentence of the other direction, with characters of its own. */
const isolated = (name: string): string => `\u2068${name}\u2069`;

export const progress = (page: Page, language: Language = "en") => {
  const say = speak(language);
  return {
    setCohort: async (year: string, semester: string) => {
      await page.getByLabel(say("Year started")).selectOption(year);
      await page.getByLabel(say("Semester started")).selectOption(say(semester));
    },
    /** The line that says what Progress is for, which "Change" opens from. Found in English only. */
    chosen: page.getByText("Started: "),
    /** `program` as the list says it: the Program's name and its Requirements File. */
    chooseProgram: async (program: string) => {
      await page.getByRole("combobox", { name: say("Program") }).selectOption(program);
      await page.getByRole("button", { name: say("Choose"), exact: true }).click();
    },
    /** Pins a Course, by its number and name, to a Requirement, where the Course is listed: in a row that has to be open. */
    pin: (course: string, requirement: string) =>
      page.getByRole("combobox", { name: `${say("Counts toward")}: ${isolated(course)}` }).selectOption(isolated(requirement)),
    /** The Warning that such a Pin counts nothing yet, both of them named and not told by id (#457). */
    pinNotSurplus: (course: string, requirement: string) =>
      page.getByText(
        say(
          "{course} is pinned to {requirement}, which takes only courses beyond another requirement's quota. It counts there once that quota is met without it.",
          { course: isolated(course), requirement: isolated(requirement) },
        ),
      ),
    /** A top-level Requirement, in the section that says where it stands. */
    requirement: (standing: "Still to choose" | "On track if your Plan holds" | "Done", name: string): Locator =>
      page
        .locator("section[data-section]")
        .filter({ has: page.getByRole("heading", { name: say(standing), exact: true }) })
        .locator("details")
        // by its own row, because what it opens to can offer the names of others to Pin to
        .filter({ has: page.locator("summary", { hasText: name }) }),
  };
};

export const courses = (page: Page, language: Language = "en") => {
  const say = speak(language);
  return {
    search: page.getByRole("searchbox", { name: say("Search by name or number") }),
    day: page.getByRole("combobox", { name: say("Day"), exact: true }),
    /** The Courses listed, each a link by its name. */
    listed: page.getByRole("main").getByRole("listitem").getByRole("link"),
    allCourses: () => page.getByRole("link", { name: say("All courses") }).click(),
    /** A part of a Course's page, by its heading. */
    part: (name: "Groups" | "Exams" | "Prerequisites" | "Counts toward") => page.getByRole("region", { name: say(name), exact: true }),
  };
};

export const plan = (page: Page, language: Language = "en") => {
  const say = speak(language);
  const card = (course: string): Locator => page.getByRole("article", { name: course });
  return {
    fromSuggestedLayout: () => page.getByRole("button", { name: say("Fill from the Suggested Layout") }).click(),
    semester: (name: string) => page.getByRole("region", { name }),
    /** A group of columns by its heading: an Academic Year, or a study year. */
    year: (name: string) => page.getByRole("region", { name, exact: true }),
    card,
    /** Opens the editor at the card, sets the status in it, and shuts it. */
    setStatus: async (course: string, status: string) => {
      await card(course).getByRole("button", { name: course }).click();
      await card(course).getByRole("group", { name: say("Status") }).getByRole("button", { name: say(status) }).click();
      await card(course).getByRole("button", { name: say("Close") }).click();
    },
  };
};

const jsonFile = (name: string, content: unknown) => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(content)),
});

export const workspace = (page: Page, language: Language = "en") => {
  const say = speak(language);
  return {
    create: () => page.getByRole("button", { name: say("Create the workspace folders") }).click(),
    /** A Catalog by its year, or a Requirements File by its Program, that the Workspace holds. */
    held: (name: string) => page.getByRole("listitem").filter({ hasText: name }),
    importRequirements: async (name: string, file: unknown) => {
      await page.getByLabel(say("Choose a Requirements File…")).setInputFiles(jsonFile(name, file));
      await page.getByRole("button", { name: say("Import the Requirements File") }).click();
    },
    /** Types a number in one of the settings and leaves it, which saves it. */
    setNumber: async (label: "Exam spacing, in days" | "Credit load limit for a semester", number: string) => {
      const field = page.getByRole("textbox", { name: say(label), exact: true });
      await field.fill(number);
      await field.blur();
    },
    /** Found in English only. */
    restores: page.getByRole("button", { name: "Restore the backup from" }),
    chooseCrawls: (crawls: Record<string, unknown>) =>
      page.getByLabel(say("Choose crawl files or a catalog…")).setInputFiles(
        Object.entries(crawls).map(([name, crawl]) => jsonFile(name, crawl)),
      ),
    importCatalog: page.getByRole("button", { name: say("Import the catalog") }),
    declineCatalog: page.getByRole("button", { name: say("Don't import") }),
  };
};
