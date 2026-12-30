import { expect, it } from "vitest";
import { calendarInUrl, examsInUrl, keepVariantInUrl, keepViewInUrl, semesterInUrl, timetableUrl, variantInUrl, type VariantUrlBrowser } from "./variantUrl.ts";

/** A browser that is only a URL, written through `replaceState` as the real one is. */
function browser(search: string): VariantUrlBrowser {
  const location = { pathname: "/", search, hash: "" };
  return {
    location,
    history: {
      replaceState: (_data: unknown, _unused: string, next?: string | URL | null) => {
        location.search = new URL(String(next), "http://localhost").search;
      },
    },
  };
}

const FALL = { academicYear: 2027, semester: "fall" } as const;
const SPRING = { academicYear: 2027, semester: "spring" } as const;

it("honours a Variant only for the Semester the URL stored it with (#345's item 3)", () => {
  const url = browser("?year=2027&semester=fall&variant=B&position=1");

  expect(variantInUrl(url, FALL, SPRING)).toEqual({ name: "B", position: 1 });
  expect(variantInUrl(url, SPRING, SPRING)).toBeUndefined();
  expect(variantInUrl(url, { academicYear: 2028, semester: "fall" }, FALL)).toBeUndefined();
});

it("reads a URL that names no Semester as naming today's, so an old bookmark keeps its Variant (#428)", () => {
  const old = browser("?variant=B&position=1");

  expect(variantInUrl(old, FALL, FALL)).toEqual({ name: "B", position: 1 });
  expect(variantInUrl(old, SPRING, FALL)).toBeUndefined();
});

it("reads the Semester the URL names, and nothing from one it cannot read", () => {
  expect(semesterInUrl(browser("?year=2028&semester=summer"))).toEqual({ academicYear: 2028, semester: "summer" });
  expect(semesterInUrl(browser("?year=2028&semester=winter"))).toBeUndefined();
  expect(semesterInUrl(browser("?year=twenty&semester=fall"))).toBeUndefined();
  expect(semesterInUrl(browser("?semester=fall"))).toBeUndefined();
});

it("writes the Semester with the Variant, and drops the Variant when none is shown", () => {
  const url = browser("?variant=B&position=1&other=kept");

  keepVariantInUrl(url, SPRING, undefined);
  expect(Object.fromEntries(new URLSearchParams(url.location.search))).toEqual({
    other: "kept",
    year: "2027",
    semester: "spring",
  });

  keepVariantInUrl(url, SPRING, { name: "Plan", position: 0 });
  expect(variantInUrl(url, SPRING, FALL)).toEqual({ name: "Plan", position: 0 });
});

it("asks for the Exams of a Semester beside its Variant, until they are dropped (#488)", () => {
  expect(examsInUrl(browser(new URL(timetableUrl(SPRING, "week"), "http://localhost").search))).toBe(false);
  const url = browser(new URL(timetableUrl(SPRING, "exams"), "http://localhost").search);
  expect(semesterInUrl(url)).toEqual(SPRING);
  // no Variant is named, so the primary one opens
  expect(variantInUrl(url, SPRING, FALL)).toBeUndefined();

  keepVariantInUrl(url, SPRING, { name: "B", position: 1 });
  expect(examsInUrl(url)).toBe(true);
  keepViewInUrl(url, "week", false);
  expect(examsInUrl(url)).toBe(false);
  expect(variantInUrl(url, SPRING, FALL)).toEqual({ name: "B", position: 1 });
});

it("keeps the Exam Calendar beside the Exams, and while the week is shown (#573)", () => {
  const url = browser(new URL(timetableUrl(SPRING, "exams"), "http://localhost").search);
  expect(calendarInUrl(url)).toBe(false);

  keepViewInUrl(url, "exams", true);
  expect([examsInUrl(url), calendarInUrl(url)]).toEqual([true, true]);
  keepViewInUrl(url, "week", true);
  expect([examsInUrl(url), calendarInUrl(url)]).toEqual([false, true]);
  keepViewInUrl(url, "exams", false);
  expect([examsInUrl(url), calendarInUrl(url)]).toEqual([true, false]);
  expect(semesterInUrl(url)).toEqual(SPRING);
});
