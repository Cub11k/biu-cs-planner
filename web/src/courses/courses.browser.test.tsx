/// <reference types="@vitest/browser-playwright" />
/**
 * The Courses screen as a student meets it (#564): finding a Course by a search and by filters, in both
 * languages and by keyboard, what it says when there is nothing to list, and that a reload of its URL
 * finds it as it was. Which Courses match is `search.test.ts`'s. Fixture data is invented (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../index.css";
import { AppShell } from "../AppShell.tsx";
import { t, type Language } from "../i18n/strings.ts";
import { SCREENS } from "../screens.tsx";
import type { Offering } from "../timetable/catalog.ts";
import { group, installFakeCoursesApi, json, meeting, offering, type FakeCoursesApi } from "./fakeCoursesApi.ts";

const TODAY = new Date(2026, 9, 15);
const LECTURE = "הרצאה";
const TIRGUL = "תרגיל";
const FALL_2027: Offering[] = [
  offering("88-101", "Invented Algebra", [group("01", LECTURE, [meeting("sunday", "10:00", "12:00")])]),
  offering("89-110", "Invented Intro", [
    group("01", LECTURE, [meeting("monday", "10:00", "12:00")]),
    group("01", TIRGUL, [meeting("sunday", "16:00", "18:00")]),
  ]),
  offering("89-140", undefined, [group("01", LECTURE, [meeting("tuesday", "08:00", "10:00"), meeting("tuesday", "08:00", "10:00", "spring")])], {
    semesters: ["fall", "spring"],
  }),
];

let fake: FakeCoursesApi;
let host: HTMLElement | undefined;
let root: Root | undefined;
let startedAt: string;

beforeEach(() => {
  startedAt = location.pathname + location.search + location.hash;
  fake = installFakeCoursesApi({ 2027: FALL_2027 });
});
const unmount = (): void => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
};
afterEach(() => {
  unmount();
  fake.restore();
  history.replaceState(null, "", startedAt);
  document.documentElement.dir = "ltr";
});

async function mount(options: { language?: Language; at?: string; width?: number } = {}): Promise<HTMLElement> {
  unmount();
  await page.viewport(options.width ?? 1440, 900);
  if (options.at !== undefined) history.replaceState(null, "", options.at);
  document.documentElement.dir = options.language === "he" ? "rtl" : "ltr";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  root.render(<AppShell screens={SCREENS} language={options.language ?? "en"} onLanguage={() => undefined} today={TODAY} />);
  return host;
}

const field = <T extends HTMLElement = HTMLInputElement>(name: string): T => host!.querySelector<T>(`[data-filter="${name}"]`)!;
const semesterField = (): HTMLSelectElement => host!.querySelector<HTMLSelectElement>("[data-courses-semester]")!;
const listed = (): string[] => [...host!.querySelectorAll<HTMLElement>("a[data-course]")].map((row) => row.dataset.course!);
const lists = (...courses: string[]): Promise<void> => vi.waitFor(() => expect(listed()).toEqual(courses));
const count = (): HTMLElement => host!.querySelector<HTMLElement>("[data-courses-count]")!;

it.each(["en", "he"] as const)("finds a Course by the search and the filters, and clears them, in %s", async (language) => {
  await mount({ language, at: "/courses" });
  await lists("88-101", "89-110", "89-140");
  expect(count().textContent).toBe(t(language, "progressCoursesMany", { count: 3 }));
  expect(count().getAttribute("role")).toBe("status");
  expect(semesterField().value).toBe("2027/fall");
  const row = (course: string): string => host!.querySelector(`a[data-course="${course}"]`)!.textContent!;
  expect(row("89-110")).toContain(language === "en" ? "Invented Intro" : "קורס 89-110");
  expect(row("89-110")).toContain(t(language, "groupsCount", { count: 2 }));
  expect(row("89-140")).toContain(t(language, "trayYearLong"));
  expect(row("89-110")).not.toContain(t(language, "trayYearLong"));

  // every field by the name it has on screen
  await userEvent.selectOptions(page.getByRole("combobox", { name: t(language, "blockedDay"), exact: true }), t(language, "sunday"));
  await lists("88-101", "89-110");
  expect(row("89-110")).toContain(t(language, "coursesGroupsMatching", { count: 1, total: 2 }));
  await userEvent.selectOptions(page.getByRole("combobox", { name: t(language, "coursesLessonType"), exact: true }), t(language, "lessonTirgul"));
  await lists("89-110");
  expect(count().textContent).toBe(t(language, "progressCoursesOne"));
  await userEvent.selectOptions(page.getByRole("combobox", { name: t(language, "coursesDepartment"), exact: true }), "88");
  await lists();
  expect(count().textContent).toBe(t(language, "catalogEmpty"));

  await page.getByRole("button", { name: t(language, "coursesClear") }).click();
  await lists("88-101", "89-110", "89-140");
  expect(document.activeElement).toBe(field("search"));
  expect(location.search).toBe("?year=2027&semester=fall");
  await page.getByLabelText(t(language, "catalogSearch")).fill("88-1");
  await lists("88-101");
  await page.getByLabelText(t(language, "catalogSearch")).fill("");
  await page.getByRole("combobox", { name: t(language, "blockedStart"), exact: true }).fill("10:00");
  await page.getByRole("combobox", { name: t(language, "blockedEnd"), exact: true }).fill("12:00");
  await lists("88-101", "89-110");
  expect(fake.written).toEqual([]);
});

it.each(["en", "he"] as const)("lists another Semester, of the years there is a Catalog for, and opens a reload of its URL as it was, in %s", async (language) => {
  fake.catalogs[2026] = [offering("89-900", "Invented Old", [group("01", LECTURE)], { semesters: ["spring"] })];
  await mount({ language, at: "/courses" });
  await lists("88-101", "89-110", "89-140");
  expect([...semesterField().options].map(({ value }) => value)).toEqual(["2027/fall", "2027/spring", "2027/summer", "2026/fall", "2026/spring", "2026/summer"]);

  await userEvent.selectOptions(semesterField(), "2027/spring");
  await lists("89-140");
  await userEvent.selectOptions(semesterField(), "2026/spring");
  await lists("89-900");
  const entries = history.length;
  await page.getByLabelText(t(language, "catalogSearch")).fill("old");
  await vi.waitFor(() => expect(location.search).toBe("?year=2026&semester=spring&search=old"));
  // typing is no step for back to undo
  expect(history.length).toBe(entries);

  await mount({ language });
  await lists("89-900");
  expect(field("search").value).toBe("old");
  expect(semesterField().value).toBe("2026/spring");
});

it("comes back with the search and the filters by the back button, from another screen", async () => {
  await mount({ at: "/courses?year=2027&semester=fall&department=89&day=sunday" });
  await lists("89-110");
  host!.querySelector<HTMLElement>('[data-screen="/progress"]')!.click();
  await vi.waitFor(() => expect(host!.querySelector("[data-courses-count]")).toBeNull());
  history.back();
  await lists("89-110");
  expect(field<HTMLSelectElement>("department").value).toBe("89");
});

it("ignores a value of the URL it does not know", async () => {
  await mount({ at: "/courses?year=1999&semester=fall&department=77&lessonType=nothing&day=someday&from=noon" });
  await lists("88-101", "89-110", "89-140");
  expect(field<HTMLSelectElement>("department").value).toBe("");
  expect(field<HTMLSelectElement>("lessonType").value).toBe("");
  expect(host!.querySelector("[data-courses-clear]")).toBeNull();
});

it("opens on the newest Catalog when there is none for today's year", async () => {
  fake.catalogs = { 2025: [], 2026: [offering("89-900", "Invented Old", [])] };
  await mount({ at: "/courses" });
  await lists("89-900");
  expect(semesterField().value).toBe("2026/fall");
});

it.each(["en", "he"] as const)("says what is wrong when there is nothing to list, with the way to put it right, in %s", async (language) => {
  const says = (...texts: string[]): Promise<void> =>
    vi.waitFor(() => {
      for (const text of texts) expect(host!.querySelector("main")!.textContent).toContain(text);
      expect(host!.querySelector("main [data-workspace-link]")).not.toBeNull();
      expect(count().textContent).toBe("");
    });
  const year = t(language, "academicYear", { first: "2026", second: "27" });

  fake.catalogs = {};
  await mount({ language, at: "/courses" });
  await says(t(language, "catalogMissing", { year }));

  fake.catalogs = { 2027: [] };
  fake.instead = { "/api/catalog/": () => json({ warnings: [{ kind: "file-unreadable" }] }, 404) };
  await mount({ language, at: "/courses" });
  await says(t(language, "catalogUnreadable", { year }), t(language, "warningFileUnreadable"));

  fake.instead = { "/api/catalog/": () => json({ kind: "refused", reason: "unreadable", sentence: "no" }, 409) };
  await mount({ language, at: "/courses" });
  await says(t(language, "catalogUnreadable", { year }), t(language, "catalogRefusedByWorkspace"));

  // a Catalog that was read and has nothing in the Semester is none of these
  fake.instead = {};
  await mount({ language, at: "/courses" });
  await vi.waitFor(() => expect(count().textContent).toBe(t(language, "coursesNone", { semester: `${t(language, "semesterFall")}, ${year}` })));
  expect(host!.querySelector("main [data-workspace-link]")).toBeNull();
});

it.each(["en", "he"] as const)("sends the student to set the Workspace up when the folder is not one, in %s", async (language) => {
  await mount({ language, at: "/courses" });
  root!.render(
    <AppShell
      screens={SCREENS}
      language={language}
      onLanguage={() => undefined}
      today={TODAY}
      workspaceStatus={{ ready: false, missing: ["catalogs", "requirements", "backups"] }}
    />,
  );
  await expect.element(page.getByRole("link", { name: t(language, "setUp"), exact: true })).toBeInTheDocument();
});

it("does not show the Semester before under the name of the one just chosen", async () => {
  await mount({ at: "/courses" });
  await lists("88-101", "89-110", "89-140");
  let answer = (_: Response): void => {};
  fake.instead = { "/api/catalog/": () => new Promise<Response>((resolve) => (answer = resolve)) };
  await userEvent.selectOptions(semesterField(), "2027/spring");
  await vi.waitFor(() => expect(host!.querySelector("[data-catalog-account]")!.textContent).toBe(t("en", "catalogLoading")));
  expect(listed()).toEqual([]);
  answer(json({ offerings: [FALL_2027[2]], warnings: [] }));
  await lists("89-140");
});

it("is worked by the keyboard alone, from the Semester to a Course", async () => {
  await mount({ at: "/courses" });
  await lists("88-101", "89-110", "89-140");
  semesterField().focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(field("search"));
  await userEvent.keyboard("89-");
  await lists("89-110", "89-140");
  for (const name of ["department", "lessonType", "day"]) {
    await userEvent.tab();
    expect(document.activeElement).toBe(field(name));
  }
  // one stop each, its list none, and nothing typed in passing
  for (const name of ["from", "until"]) {
    await userEvent.tab();
    expect(document.activeElement).toBe(field(name));
  }
  await userEvent.tab();
  expect(document.activeElement!.textContent).toBe(t("en", "coursesClear"));
  await userEvent.tab();
  expect((document.activeElement as HTMLElement).dataset.course).toBe("89-110");
});

it.each(["en", "he"] as const)("filters by a time once it is typed or chosen, and by none that is refused or emptied, in %s (#579)", async (language) => {
  await mount({ language, at: "/courses?year=2027&semester=fall" });
  await lists("88-101", "89-110", "89-140");
  const from = field("from");
  const refusal = (): string => host!.querySelector(`[id="${from.getAttribute("aria-describedby")}"]`)?.textContent ?? "";
  from.focus();
  await userEvent.keyboard("10");
  expect(location.search).not.toContain("from");
  await userEvent.keyboard("{Enter}");
  await lists("88-101", "89-110");
  expect(from.value).toBe("10:00");
  expect(location.search).toContain("from=10%3A00");

  // what is not a time filters nothing, and says so
  await userEvent.fill(from, "25");
  await userEvent.tab();
  await lists("88-101", "89-110", "89-140");
  expect(from.value).toBe("25");
  expect(refusal()).toBe(t(language, "timeNotRead"));
  expect(location.search).not.toContain("from");

  await userEvent.fill(from, "1000");
  await userEvent.tab();
  await lists("88-101", "89-110");
  expect(refusal()).toBe("");
  await userEvent.fill(from, "");
  await userEvent.tab();
  await lists("88-101", "89-110", "89-140");
  expect(from.hasAttribute("aria-invalid")).toBe(false);

  await userEvent.click(field("until"));
  // an empty one opens at the hour the first classes start
  const eight = page.getByRole("option", { name: "08:00" }).element().getBoundingClientRect();
  const list = document.querySelector('[role="listbox"]:popover-open')!.getBoundingClientRect();
  expect([eight.top > list.top, eight.bottom < list.bottom]).toEqual([true, true]);
  await userEvent.click(page.getByRole("option", { name: "10:00" }));
  await lists("89-140");
  // clearing takes a refused time along
  await userEvent.fill(from, "noon");
  await userEvent.click(page.getByRole("button", { name: t(language, "coursesClear") }));
  await lists("88-101", "89-110", "89-140");
  expect([field("from").value, field("until").value]).toEqual(["", ""]);
  expect(field("from").hasAttribute("aria-invalid")).toBe(false);
});

/** A press as a hand makes it: the button goes down, and up a while later where it went down. */
const press = (target: Element): Promise<void> => userEvent.click(target, { delay: 60 });
const openList = (): HTMLElement | null => document.querySelector<HTMLElement>('[role="listbox"]:popover-open');

// 14:00 leaves the last Course out, and what is refused moves the list down: each is under the press
describe.each([["a taken time", "14", "from=14%3A00"], ["a refused one", "noon", undefined]])("after %s (#588)", (_, typed, taken) => {
  it("opens the Course pressed by the first press, and keeps the filter for the way back", async () => {
    await mount({ at: "/courses?year=2027&semester=fall" });
    await lists("88-101", "89-110", "89-140");
    await userEvent.fill(field("from"), typed);
    await press(host!.querySelector('a[data-course="89-140"]')!);
    await vi.waitFor(() => expect(location.search).toContain("course=89-140"));
    await vi.waitFor(() => expect(host!.querySelector("[data-course-back]")).not.toBeNull());
    if (taken === undefined) expect(location.search).not.toContain("from");
    else expect(location.search).toContain(taken);

    const back = async (): Promise<void> => {
      await lists(...(taken === undefined ? ["88-101", "89-110", "89-140"] : ["89-110"]));
      expect([field("from").value, field("from").hasAttribute("aria-invalid")]).toEqual([taken === undefined ? "" : "14:00", false]);
    };
    // by the page's own link, and by the browser's
    await userEvent.click(host!.querySelector("[data-course-back]")!);
    await back();
    history.go(-2);
    await vi.waitFor(() => expect(location.search).not.toContain("course="));
    await back();
  });

  it("opens the other time field by the first press, with its list", async () => {
    await mount({ at: "/courses?year=2027&semester=fall", width: 390 });
    await lists("88-101", "89-110", "89-140");
    await userEvent.fill(field("from"), typed);
    await press(field("until"));
    await vi.waitFor(() => expect(field("from").hasAttribute("aria-invalid")).toBe(taken === undefined));
    await lists(...(taken === undefined ? ["88-101", "89-110", "89-140"] : ["89-110"]));
    expect(document.activeElement).toBe(field("until"));
    expect(openList()?.id).toBe(field("until").getAttribute("aria-controls"));
  });

  it("clears everything by the first press", async () => {
    await mount({ at: "/courses?year=2027&semester=fall&day=sunday" });
    await lists("88-101", "89-110");
    await userEvent.fill(field("from"), typed);
    await press(host!.querySelector("[data-courses-clear]")!);
    await lists("88-101", "89-110", "89-140");
    expect([field("from").value, field("from").hasAttribute("aria-invalid"), location.search]).toEqual(["", false, "?year=2027&semester=fall"]);
  });

  it("is taken by a press that is no click, and by one on a list of the browser's own", async () => {
    await mount({ at: "/courses?year=2027&semester=fall" });
    await lists("88-101", "89-110", "89-140");
    const settled = (): Promise<void> =>
      vi.waitFor(() => {
        expect(field("from").hasAttribute("aria-invalid")).toBe(taken === undefined);
        expect(field("from").value).toBe(taken === undefined ? "noon" : "14:00");
      });
    await userEvent.fill(field("from"), typed);
    // the other button: a press with no click
    await userEvent.click(count(), { button: "right" });
    await settled();
    await userEvent.fill(field("from"), "");
    await userEvent.fill(field("from"), typed);
    field<HTMLSelectElement>("day").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    field("day").focus();
    await settled();
  });
});

it("keeps the time a press took when the search is typed in before that is drawn (#588)", async () => {
  await mount({ at: "/courses?year=2027&semester=fall" });
  await lists("88-101", "89-110", "89-140");
  await userEvent.fill(field("from"), "14");
  const search = field("search");
  search.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  search.focus();
  search.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "89");
  search.dispatchEvent(new InputEvent("input", { bubbles: true }));
  await lists("89-110");
  expect([field("from").value, search.value]).toEqual(["14:00", "89"]);
  expect(location.search).toBe("?year=2027&semester=fall&search=89&from=14%3A00");
});

it("clears by the first press when the time refused was the last filter, which takes the button away (#588)", async () => {
  await mount({ at: "/courses?year=2027&semester=fall&from=14%3A00" });
  await lists("89-110");
  await userEvent.fill(field("from"), "noon");
  await press(host!.querySelector("[data-courses-clear]")!);
  await lists("88-101", "89-110", "89-140");
  await vi.waitFor(() => expect([field("from").value, field("from").hasAttribute("aria-invalid")]).toEqual(["", false]));
  expect(document.activeElement).toBe(field("search"));
});

it("shows the time of the address, over one it refused, when back leads to another (#588)", async () => {
  await mount({ at: "/courses?year=2027&semester=fall&from=14%3A00" });
  await lists("89-110");
  await userEvent.click(host!.querySelector('[data-screen="/courses"]')!);
  await lists("88-101", "89-110", "89-140");
  const shows = (from: string): Promise<void> =>
    vi.waitFor(() => expect([field("from").value, field("from").hasAttribute("aria-invalid")]).toEqual([from, false]));
  const refuse = async (): Promise<void> => {
    await userEvent.fill(field("from"), "25");
    await userEvent.tab();
    await vi.waitFor(() => expect(field("from").hasAttribute("aria-invalid")).toBe(true));
  };
  await shows("");

  await refuse();
  history.back();
  await shows("14:00");
  await lists("89-110");

  // and to an address with no time, over a field that took none
  await refuse();
  history.forward();
  await shows("");
});

it.each(["en", "he"] as const)("fits a phone's width in %s", async (language) => {
  fake.catalogs[2027]!.push(offering("89-999", `Invented${"verylongname".repeat(6)}`, [group("01", "שיעור מומצא עם שם ארוך מאוד שאינו נכנס")]));
  await mount({ language, at: "/courses?year=2027&semester=fall&day=sunday&search=8", width: 390 });
  await lists("88-101", "89-110");
  expect(document.documentElement.scrollWidth).toBe(390);
  await mount({ language, at: "/courses", width: 390 });
  await lists("88-101", "89-110", "89-140", "89-999");
  expect(document.documentElement.scrollWidth).toBe(390);
  for (const control of host!.querySelectorAll("main :is(input, select)")) {
    const { left, right } = control.getBoundingClientRect();
    expect(Math.min(left, 390 - right)).toBeGreaterThanOrEqual(0);
  }
});

it("shows what is typed before it draws a department's list again", async () => {
  fake.catalogs[2027] = Array.from({ length: 600 }, (_, index) =>
    offering(`89-${1000 + index}`, `Invented Course ${index}`, [1, 2, 3, 4].map((number) => group(`0${number}`, LECTURE, [meeting("sunday", "10:00", "12:00")]))),
  );
  await mount({ at: "/courses" });
  await vi.waitFor(() => expect(listed()).toHaveLength(600));

  const box = field("search");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, "89-1000");
  box.dispatchEvent(new Event("input", { bubbles: true }));
  // React has answered the letter by the end of the task's microtasks
  await Promise.resolve();
  expect(location.search).toContain("search=89-1000");
  expect(box.value).toBe("89-1000");
  expect(listed()).toHaveLength(600);
  await lists("89-1000");
});
