/** What a student presses to reach the Timetable's controls (#484), for the browser tests that need one. */
import { vi } from "vitest";

const found = <T extends Element>(mounted: HTMLElement, selector: string, what: string): Promise<T> =>
  vi.waitFor(() => {
    const element = mounted.querySelector<T>(selector);
    if (element === null) throw new Error(what);
    return element;
  });

/** Presses "All courses" when a Course is open, so the list is what the side pane shows. */
export function showCourses(mounted: HTMLElement): Promise<HTMLButtonElement> {
  mounted.querySelector<HTMLButtonElement>("[data-course-back]")?.click();
  return found(mounted, "[data-add-course]", "the side pane shows no list of Courses");
}

/** Opens "Add a course" and waits for the Catalog's row for one, whose first button opens the Course. */
export async function catalogRow(mounted: HTMLElement, courseNumber: string): Promise<HTMLElement> {
  if (mounted.querySelector("[data-add-dialog]") === null) (await showCourses(mounted)).click();
  return found(mounted, `[data-catalog-course="${courseNumber}"]`, "the Catalog served no Course to choose");
}

/** Opens a Course from the Catalog to look at, which puts its Groups on the week and saves nothing. */
export async function openCourse(mounted: HTMLElement, courseNumber: string): Promise<HTMLElement> {
  if (mounted.querySelector(`[data-course-panel="${courseNumber}"]`) === null) {
    (await catalogRow(mounted, courseNumber)).querySelector("button")!.click();
  }
  return found(mounted, `[data-course-panel="${courseNumber}"]`, "pressing the Course did not open it");
}

/** Adds a Course from the Catalog, which opens it. */
export async function addCourse(mounted: HTMLElement, courseNumber: string): Promise<void> {
  const row = await catalogRow(mounted, courseNumber);
  const add = row.querySelector<HTMLButtonElement>("[data-tray-add]")!;
  await vi.waitFor(() => {
    if (add.disabled) throw new Error("the Course cannot be added yet");
  });
  add.click();
}

/** Opens a menu, unless it is open, and gives what it holds: a press on what is not shown is no press. */
export async function openMenu(mounted: HTMLElement, name: "semester" | "variant" | "copy-blocked"): Promise<HTMLElement> {
  const button = await found<HTMLButtonElement>(mounted, `[data-menu="${name}"]`, `there is no ${name} menu`);
  const panel = button.nextElementSibling as HTMLElement;
  if (!panel.matches(":popover-open")) button.click();
  return panel;
}

/** Chooses a Semester from its menu. */
export async function chooseSemester(mounted: HTMLElement, semester: "fall" | "spring" | "summer"): Promise<void> {
  (await openMenu(mounted, "semester")).querySelector<HTMLButtonElement>(`[data-semester="${semester}"]`)!.click();
}

/** The Semester shown, as its menu marks it. */
export const shownSemester = (mounted: HTMLElement): string | undefined =>
  mounted.querySelector<HTMLElement>('[data-semester][aria-current="true"]')?.dataset.semester;

/** One item of the Variant menu, with the menu open. */
export async function variantAction(mounted: HTMLElement, which: string): Promise<HTMLButtonElement> {
  const item = (await openMenu(mounted, "variant")).querySelector<HTMLButtonElement>(`[data-variant-action="${which}"]`);
  if (item === null) throw new Error(`the Variant menu has no ${which}`);
  return item;
}

/** Chooses the Exam Timeline in place of the week. */
export async function showExams(mounted: HTMLElement): Promise<void> {
  (await found<HTMLButtonElement>(mounted, '[data-view="exams"]', "there is no choice of the exams")).click();
}
