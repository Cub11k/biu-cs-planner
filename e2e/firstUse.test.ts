import { expect, it } from "vitest";
import { see, withApp } from "./app.ts";
import { CRAWL, FIRST_USE_REQUIREMENTS, REQUIREMENTS_NAME } from "./data.ts";
import { open, overview, plan, progress, speak, timetable, workspace } from "./screens.ts";

/** What the crawl and the Requirements File call things in each language, which are not the app's own words. */
const LANGUAGES = [
  {
    language: "en",
    locale: "en-US",
    programming: "Invented Programming",
    algebra: "Invented Algebra",
    workshop: "Invented Workshop",
    program: "Invented Program",
    core: "Invented core",
    electives: "Invented electives",
    requirement: "Workshop requirement",
    suggested: "A (generated 1)",
  },
  {
    language: "he",
    locale: "he-IL",
    programming: "תכנות מומצא",
    algebra: "אלגברה מומצאת",
    workshop: "סדנה מומצאת",
    program: "תוכנית מומצאת",
    core: "ליבה מומצאת",
    electives: "בחירה מומצאת",
    requirement: "דרישת סדנה",
    suggested: "A (מוצעת 1)",
  },
] as const;

it.each(LANGUAGES)(
  "takes a student from an empty folder to a registered Timetable, and keeps it over a restart ($language)",
  ({ language, locale, programming, algebra, workshop, program, core, electives, requirement, suggested }) =>
    withApp(
      async ({ page, stateFile, restart, picture }) => {
        const say = speak(language);
        const files = workspace(page, language);
        const degree = progress(page, language);
        const semesters = plan(page, language);
        const week = timetable(page, language);
        const { pane } = overview(page, language);
        const group = (course: string, lessonType: string, number: string) =>
          week.group(`${course} · ${say(lessonType)} · ${number}`);
        const pinWaits = degree.pinNotSurplus(`89-110 ${programming}`, electives);

        // the folder
        await see(page.getByRole("heading", { name: say("Set up your planner") })).toBeVisible();
        await picture(`${language}-set-up`);
        await page.getByRole("link", { name: say("Set up"), exact: true }).click();
        await files.create();
        await see(page.getByText(say("The workspace folders were created."))).toBeVisible();
        await files.chooseCrawls({ "crawl.json": CRAWL });
        // the preview, which importing confirms
        await see(files.declineCatalog).toBeVisible();
        await files.importCatalog.click();
        await see(files.held("2026-27")).toBeVisible();
        await files.importRequirements(`${REQUIREMENTS_NAME}.json`, FIRST_USE_REQUIREMENTS);
        await see(files.held(program)).toBeVisible();

        // the degree
        await open(page, "Progress", language);
        await degree.setCohort("2026-27", "Semester A");
        await degree.chooseProgram(`${program} (${REQUIREMENTS_NAME})`);
        await see(degree.requirement("Still to choose", core)).toBeVisible();
        await open(page, "Plan", language);
        await semesters.fromSuggestedLayout();
        await see(semesters.card(programming)).toBeVisible();
        await see(semesters.card(workshop)).toBeVisible();

        // the core needs Programming, so the electives, which take the core's surplus, do not get it: not even Pinned
        await open(page, "Progress", language);
        await see(degree.requirement("On track if your Plan holds", core)).toContainText(programming);
        await see(degree.requirement("Still to choose", electives)).toBeVisible();
        await degree.requirement("On track if your Plan holds", core).locator("summary").click();
        await degree.pin(`89-110 ${programming}`, electives);
        await see(pinWaits).toBeVisible();
        await see(degree.requirement("On track if your Plan holds", core)).toContainText(programming);
        await see(degree.requirement("Still to choose", electives)).toBeVisible();

        // the week, from the Courses the Plan put in the Tray, and one more
        await open(page, "Timetable", language);
        await see(week.trayEntry(programming)).toBeVisible();
        await week.openCourse(workshop);
        await see(group("89-140", "Workshop", "01")).toBeVisible();
        await group("89-140", "Workshop", "02").click();
        await see(group("89-140", "Workshop", "02")).toHaveAttribute("aria-pressed", "true");
        await week.allCourses();
        await see(week.trayEntry(workshop)).toContainText(say("Ready"));
        await week.addCourse(algebra);
        await see(week.trayEntry(algebra)).toBeVisible();
        await week.suggest();
        await week.suggestWhat("A whole new week");
        await see(page.getByRole("dialog").getByText(say("Using one makes a new variant. The one you have stays."))).toBeVisible();
        await week.takeFirstSuggestion();
        await see(week.variants).toHaveCount(2);
        await see(week.variants.last()).toContainText(suggested);
        await week.register();
        await see(week.variants.last()).toContainText(say("registered"));

        /** Every screen, agreeing with the Variant registered, and a picture of each. */
        const agree = async (shot: (screen: string) => Promise<void>): Promise<void> => {
          await open(page, "Timetable", language);
          await see(week.variants.last()).toContainText(say("registered"));
          for (const course of [programming, algebra, workshop]) await see(week.trayEntry(course)).toContainText(say("Ready"));
          await see(group("89-140", "Workshop", "02")).toBeVisible();
          await shot("timetable");
          await week.show("Exams");
          await see(week.exams).toContainText(algebra);
          await shot("exams");

          await open(page, "Plan", language);
          for (const course of [programming, algebra, workshop]) {
            await see(semesters.card(course).locator("[data-status-badge]")).toHaveText(say("Registered"));
          }
          await shot("plan");

          // Algebra fills the core, so Programming is a surplus now and its Pin holds
          await open(page, "Progress", language);
          await see(degree.requirement("On track if your Plan holds", core)).toContainText(algebra);
          await see(degree.requirement("On track if your Plan holds", electives)).toContainText(programming);
          await see(degree.requirement("On track if your Plan holds", requirement)).toBeVisible();
          await see(pinWaits).toHaveCount(0);
          await shot("progress");

          await open(page, "Workspace", language);
          await see(files.held("2026-27")).toBeVisible();
          await see(files.held(program)).toBeVisible();
          await shot("files");

          await open(page, "Overview", language);
          await see(pane("Week")).toContainText(suggested);
          await see(pane("Week")).toContainText(`89-140 · ${say("Workshop")} · 02`);
          await see(pane("Exams")).toContainText(algebra);
          for (const course of [programming, algebra, workshop]) await see(pane("Plan")).toContainText(course);
          await see(pane("Progress")).toContainText(say("Nothing is left to choose."));
          await shot("overview");
        };

        await agree(async () => {});
        const saved = await stateFile();
        const attempt = (courseNumber: string) => ({
          id: expect.any(String),
          courseNumber,
          academicYear: 2027,
          semester: "fall",
          status: "registered",
        });
        expect(saved.cohort).toEqual({ academicYear: 2027, semester: "fall" });
        expect(saved.programs).toEqual([{ requirementsFile: REQUIREMENTS_NAME }]);
        expect(saved.attempts).toHaveLength(3);
        expect(saved.attempts).toEqual(expect.arrayContaining(["89-110", "89-120", "89-140"].map(attempt)));
        expect(saved.pins).toMatchObject([{ courseNumber: "89-110", requirementId: "electives", requirementsFile: REQUIREMENTS_NAME }]);
        expect(saved.timetables).toHaveLength(1);
        expect(saved.timetables[0].variants).toMatchObject([
          { primary: false, picks: [{ courseNumber: "89-140", groupNumber: "02" }] },
          { name: suggested, primary: true, registered: true },
        ]);
        const picks = saved.timetables[0].variants[1].picks as { courseNumber: string; lessonType: string; groupNumber: string }[];
        expect(picks.map((pick) => `${pick.courseNumber} ${pick.lessonType} ${pick.groupNumber}`).sort()).toEqual([
          "89-110 הרצאה 02",
          "89-110 תרגיל 01",
          "89-120 הרצאה 01",
          "89-140 סדנה 02",
        ]);

        await restart();
        await agree((screen) => picture(`${language}-${screen}`));
        expect(await stateFile()).toEqual(saved);
      },
      { emptyFolder: true, locale },
    ),
);
