import { expect, it } from "vitest";
import { SCREENS } from "./screens.tsx";

/**
 * The screens the app opens with (#294): what is built and nothing else, the Overview first
 * since #488, the Timetable — the landing screen — the Plan screen since #292, in `docs/design.md`'s order, and the Progress
 * screen since #288, and the Workspace screen since #238, and the Courses screen since #564.
 */
it("lists the built screens, the Overview first and the Timetable at the root", () => {
  expect(SCREENS.map((screen) => [screen.path, screen.label, screen.inMenu])).toEqual([
    ["/overview", "overview", undefined],
    ["/", "timetable", undefined],
    ["/plan", "plan", undefined],
    ["/progress", "progress", undefined],
    ["/courses", "courses", undefined],
    // opened from the menu, and not from the navigation (#483)
    ["/workspace", "workspace", true],
  ]);
});
