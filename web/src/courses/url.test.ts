import { expect, it } from "vitest";
import { semesterShown } from "./CoursesScreen.tsx";
import { NO_FILTERS } from "./search.ts";
import { coursesUrl, placeInUrl } from "./url.ts";

const at = (url: string) => {
  const { pathname, search, hash } = new URL(url, "http://localhost");
  return placeInUrl({ location: { pathname, search, hash }, history: { replaceState: () => undefined } });
};

it("keeps the Semester, the search, every filter and the Course through the URL (#564)", () => {
  const place = {
    at: { academicYear: 2027, semester: "spring" as const },
    filters: { search: "מבוא & more", department: "89", lessonType: "הרצאה", day: "sunday" as const, from: "10:00", until: "12:30" },
    course: "89-110",
  };
  expect(at(coursesUrl(place))).toEqual(place);
  expect(coursesUrl({ at: undefined, filters: NO_FILTERS, course: undefined })).toBe("/courses");
});

it("ignores what it cannot read", () => {
  expect(at("/courses?year=20x7&semester=winter&day=someday&from=9&until=25:00&course=algebra&other=1")).toEqual({
    at: undefined,
    filters: NO_FILTERS,
    course: undefined,
  });
  expect(placeInUrl(undefined)).toEqual({ at: undefined, filters: NO_FILTERS, course: undefined });
});

it("opens the Semester asked for, else today's, else the newest Catalog's (#564)", () => {
  const now = { academicYear: 2027, semester: "fall" as const };
  const asked = { academicYear: 2026, semester: "summer" as const };
  expect(semesterShown(asked, now, [2026, 2027])).toEqual(asked);
  expect(semesterShown(asked, now, [2025, 2027])).toEqual(now);
  expect(semesterShown(undefined, now, [2024, 2026, 2025])).toEqual({ academicYear: 2026, semester: "fall" });
  // with no Catalog, and with no answer that says which there are
  expect(semesterShown(asked, now, [])).toEqual(now);
  expect(semesterShown(asked, now, undefined)).toEqual(asked);
});
