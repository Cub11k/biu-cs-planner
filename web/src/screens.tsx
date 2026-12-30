import type { ScreenDefinition } from "./AppShell.tsx";
import { COURSES_SCREEN } from "./courses/CoursesScreen.tsx";
import { OVERVIEW_SCREEN } from "./overview/OverviewScreen.tsx";
import { PLAN_SCREEN } from "./plan/PlanScreen.tsx";
import { PROGRESS_SCREEN } from "./progress/ProgressScreen.tsx";
import { TIMETABLE_SCREEN } from "./timetable/TimetableScreen.tsx";
import { WORKSPACE_SCREEN } from "./workspace/WorkspaceScreen.tsx";

/**
 * The screens that are built, in the order the navigation lists them (#294), then the one the menu does. The Overview
 * stands first (#488), the Timetable after it is the landing screen, at `/`, and the rest follow `docs/design.md`'s order ("Screens"):
 * the Plan (#292), then Progress, then the Courses (#564), then the Workspace (#238), which opens from the menu (#483).
 *
 * **Only what is built.** A screen is added here by the ticket that builds it, never as a
 * placeholder: a screen in the navigation that shows nothing is a dead end, and the shell leaves a
 * screen that is not here out of the navigation altogether.
 */
export const SCREENS: readonly ScreenDefinition[] = [
  OVERVIEW_SCREEN,
  TIMETABLE_SCREEN,
  PLAN_SCREEN,
  PROGRESS_SCREEN,
  COURSES_SCREEN,
  WORKSPACE_SCREEN,
];
