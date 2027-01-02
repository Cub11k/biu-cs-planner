/// <reference types="@vitest/browser-playwright" />
/**
 * Blocked Times on the Timetable screen (#282): drawn hatched with their label, a pencil option
 * overlapping one hatched, a Pick overlapping one in red pen and in the line under the week, the
 * editor's add, edit, remove and copy reaching the API, and Friday appearing.
 *
 * A browser, because hatching and a Day column are what a student sees. The API is the fake in
 * `./fakeTimetableApi.ts`, which keeps the revision guard and the wrap rule as far as a page can
 * see them.
 *
 * Fixture data is invented: 89-110 is a real BIU course number, the times are not (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { page, userEvent } from "vitest/browser";
import { afterEach, expect, it, vi } from "vitest";
import "../index.css";
import { t, type Language } from "../i18n/strings.ts";
import type { Offering } from "./catalog.ts";
import { openCourse, openMenu } from "./driving.ts";
import {
  installFakeApi,
  type FakeApi,
  type FakeBlockedTime,
  type FakeVariant,
} from "./fakeTimetableApi.ts";
import { TimetableScreen } from "./TimetableScreen.tsx";

const TODAY = new Date(2026, 9, 15);

const OFFERING: Offering = {
  courseNumber: "89-110",
  nameHebrew: "מבוא למדעי המחשב",
  nameEnglish: "Introduction to Computer Science",
  credits: { known: true, total: 5 },
  semesters: ["fall"],
  groups: [
    {
      number: "01",
      lessonType: "הרצאה",
      lecturers: [],
      meetings: [{ semester: "fall", day: "tuesday", start: "15:00", end: "18:00" }],
    },
    {
      number: "02",
      lessonType: "הרצאה",
      lecturers: [],
      meetings: [{ semester: "fall", day: "sunday", start: "10:00", end: "12:00" }],
    },
  ],
  exams: { known: false, sittings: [] },
};

const WORK: FakeBlockedTime = {
  semester: "fall",
  day: "tuesday",
  start: "13:00",
  end: "17:00",
  label: "work",
};

let fake: FakeApi;
let host: HTMLElement | undefined;
let root: Root | undefined;

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  fake.restore();
});

const render = (language: Language, workspaceChanges: number) =>
  root!.render(
    <TimetableScreen language={language} onLanguage={() => {}} today={TODAY} workspaceChanges={workspaceChanges} />,
  );

async function openWeek(
  setUp: { blockedTimes?: FakeBlockedTime[]; variants?: FakeVariant[] } = {},
  language: Language = "en",
): Promise<HTMLElement> {
  fake = installFakeApi({ offerings: [OFFERING], ...setUp });
  const mounted = document.createElement("div");
  host = mounted;
  document.body.append(mounted);
  root = createRoot(mounted);
  render(language, 0);
  await vi.waitFor(() => {
    if (mounted.querySelector('button[data-blocked-action="new"]:not([disabled])') === null) {
      throw new Error("the Blocked Time editor is not ready");
    }
  });
  return mounted;
}

const until = (check: () => void) => vi.waitFor(check);

const blocks = (mounted: HTMLElement): HTMLElement[] => [
  ...mounted.querySelectorAll<HTMLElement>(".blocked-block"),
];

const rows = (mounted: HTMLElement): string[] =>
  [...mounted.querySelectorAll<HTMLElement>('[data-blocked-row] [data-blocked-action="edit"]')].map((row) =>
    (row.textContent ?? "").trim(),
  );

const dayHeads = (mounted: HTMLElement): string[] =>
  [...mounted.querySelectorAll<HTMLElement>(".week-head")].map((head) => head.textContent ?? "");

const tile = (mounted: HTMLElement, groupNumber: string): HTMLElement => {
  const found = [...mounted.querySelectorAll<HTMLElement>(".day-column .tile")].find((candidate) =>
    candidate.textContent?.includes(`89-110 · Lecture · ${groupNumber}`),
  );
  if (found === undefined) throw new Error(`no tile for ${groupNumber}`);
  return found;
};

const chooseCourse = async (mounted: HTMLElement): Promise<void> => {
  await openCourse(mounted, "89-110");
  await until(() => tile(mounted, "01"));
};

const blockedAction = (mounted: HTMLElement, which: string, row?: number): HTMLButtonElement => {
  const scope = row === undefined ? mounted : mounted.querySelector(`[data-blocked-row="${row}"]`)!;
  return scope.querySelector<HTMLButtonElement>(`button[data-blocked-action="${which}"]`)!;
};

const field = (mounted: HTMLElement, label: string): Promise<HTMLInputElement | HTMLSelectElement> =>
  vi.waitFor(() => {
    const labelled = [...mounted.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label));
    const found = labelled?.control ?? null;
    if (found === null) throw new Error(`no field labelled ${label}`);
    return found as HTMLInputElement | HTMLSelectElement;
  });

it("draws each Blocked Time hatched on its Day, with its label", async () => {
  const mounted = await openWeek({ blockedTimes: [WORK] });

  await until(() => expect(blocks(mounted)).toHaveLength(1));
  const block = blocks(mounted)[0]!;
  expect(block.textContent).toContain("work");
  expect(block.textContent).toContain("13:00–17:00");
  expect(getComputedStyle(block).backgroundImage).toContain("repeating-linear-gradient");
  // in Tuesday's column, the third of the week
  const columns = [...mounted.querySelectorAll(".day-column")];
  expect(columns.findIndex((column) => column.contains(block))).toBe(2);
});

it("hatches a pencil option that overlaps a Blocked Time, and only that one", async () => {
  const mounted = await openWeek({ blockedTimes: [WORK] });
  await chooseCourse(mounted);

  await until(() => expect(tile(mounted, "01").classList.contains("is-hatched")).toBe(true));
  expect(tile(mounted, "02").classList.contains("is-hatched")).toBe(false);
  expect(getComputedStyle(tile(mounted, "01")).backgroundImage).toContain("repeating-linear-gradient");
});

it("draws a Pick over a Blocked Time in red pen and names the Blocked Time in the line under the week", async () => {
  const mounted = await openWeek({ blockedTimes: [WORK] });
  await chooseCourse(mounted);

  tile(mounted, "01").click();

  await until(() => expect(tile(mounted, "01").classList.contains("is-clashing")).toBe(true));
  // never hatched as well: that is for an option, and red pen for a Clash that is real
  expect(tile(mounted, "01").classList.contains("is-hatched")).toBe(false);
  // recorded all the same: a Clash is a Warning and never stops a Pick
  expect(tile(mounted, "01").classList.contains("is-picked")).toBe(true);
  expect(mounted.querySelector("[data-clash]")?.textContent).toBe(
    t("en", "clashWithBlocked", {
      group: "Introduction to Computer Science Lecture 01",
      label: "work",
    }),
  );
});

it("adds a Blocked Time from the form, and a night shift comes back as two rows", async () => {
  const mounted = await openWeek();
  expect(mounted.textContent).toContain(t("en", "blockedNone"));

  blockedAction(mounted, "new").click();
  await userEvent.selectOptions(await field(mounted, t("en", "blockedDay")), "monday");
  await userEvent.fill(await field(mounted, t("en", "blockedStart")), "23:00");
  await userEvent.fill(await field(mounted, t("en", "blockedEnd")), "01:00");
  await userEvent.fill(await field(mounted, t("en", "blockedLabel")), "shift");
  blockedAction(mounted, "save").click();

  await until(() => expect(rows(mounted)).toHaveLength(2));
  expect(fake.sent.find((request) => request.method === "POST")).toMatchObject({
    pathname: "/api/timetable/2027/fall/blocked-times",
    body: { day: "monday", start: "23:00", end: "01:00", label: "shift", basedOn: "v0" },
  });
  expect(rows(mounted)[0]).toContain("Monday");
  expect(rows(mounted)[1]).toContain("Tuesday");
});

it("edits a Blocked Time, starting from what it says, and sends its position", async () => {
  const mounted = await openWeek({ blockedTimes: [WORK, { ...WORK, day: "sunday", label: "gym" }] });
  await until(() => expect(rows(mounted)).toHaveLength(2));

  blockedAction(mounted, "edit", 1).click();
  const label = await field(mounted, t("en", "blockedLabel"));
  expect(label.value).toBe("gym");
  await userEvent.fill(label, "pool");
  blockedAction(mounted, "save").click();

  await until(() => expect(rows(mounted)[1]).toContain("pool"));
  expect(fake.sent.find((request) => request.method === "PUT")?.body).toMatchObject({
    index: 1,
    day: "sunday",
    label: "pool",
  });
});

it("gives the focus back to the row edited, though the edit moved it to another hour", async () => {
  const mounted = await openWeek({ blockedTimes: [WORK] });
  await until(() => expect(rows(mounted)).toHaveLength(1));
  blockedAction(mounted, "edit", 0).focus();
  await userEvent.keyboard("{Enter}");
  await userEvent.fill(await field(mounted, t("en", "blockedStart")), "09:00");
  blockedAction(mounted, "save").click();

  await until(() => expect(rows(mounted)[0]).toContain("09:00"));
  await until(() => expect(mounted.querySelector("form.blocked-form")).toBeNull());
  expect(document.activeElement).toBe(blockedAction(mounted, "edit", 0));
});

it("removes a Blocked Time, and its hatching leaves the week", async () => {
  const mounted = await openWeek({ blockedTimes: [WORK] });
  await until(() => expect(blocks(mounted)).toHaveLength(1));

  blockedAction(mounted, "remove", 0).click();

  await until(() => expect(blocks(mounted)).toHaveLength(0));
  expect(fake.labels).toEqual(["remove-blocked-time"]);
});

/** #493: the button pressed leaves with its row, and the focus must not be left nowhere. */
it("gives the focus to the next Blocked Time after one is removed by keyboard, and to Add after the last", async () => {
  const mounted = await openWeek({
    blockedTimes: [WORK, { ...WORK, day: "monday", label: "Commute" }, { ...WORK, day: "thursday", label: "Choir" }],
  });
  const press = async (row: number, left: number): Promise<void> => {
    blockedAction(mounted, "remove", row).focus();
    await userEvent.keyboard("{Enter}");
    await until(() => expect(rows(mounted)).toHaveLength(left));
  };

  await press(1, 2);
  await until(() => expect(document.activeElement).toBe(blockedAction(mounted, "edit", 1)));
  expect(document.activeElement!.textContent).toContain("Choir");
  // the last of the list: the one before it is what is left
  await press(1, 1);
  await until(() => expect(document.activeElement).toBe(blockedAction(mounted, "edit", 0)));
  await press(0, 0);
  await until(() => expect(document.activeElement).toBe(blockedAction(mounted, "new")));
});

it("leaves the focus where the student took it while a Blocked Time was being removed", async () => {
  const mounted = await openWeek({ blockedTimes: [WORK, { ...WORK, day: "monday" }] });
  let answer: () => void = () => {};
  fake.saveGate = new Promise((resolve) => (answer = resolve));
  blockedAction(mounted, "remove", 0).focus();
  await userEvent.keyboard("{Enter}");
  mounted.querySelector<HTMLElement>("[data-add-course]")!.focus();
  answer();

  await until(() => expect(rows(mounted)).toHaveLength(1));
  expect(document.activeElement).toBe(mounted.querySelector("[data-add-course]"));
});

it("copies every Blocked Time to the Semester chosen", async () => {
  const mounted = await openWeek({ blockedTimes: [WORK] });
  await until(() => expect(rows(mounted)).toHaveLength(1));

  const menu = await openMenu(mounted, "copy-blocked");
  // the two others, and not the one they are in
  expect([...menu.querySelectorAll<HTMLElement>("[data-copy-to]")].map((to) => to.dataset.copyTo)).toEqual(["spring", "summer"]);
  menu.querySelector<HTMLButtonElement>('[data-copy-to="summer"]')!.click();

  await until(() => expect(fake.copied.get("2027/summer")).toEqual([{ ...WORK, semester: "summer" }]));
});

it("shows Friday when time is blocked on Friday, though no Group meets then", async () => {
  const mounted = await openWeek({ blockedTimes: [{ ...WORK, day: "friday" }] });

  await until(() => expect(dayHeads(mounted)).toContain(t("en", "friday")));
});

it("keeps Blocked Times on screen whichever Variant is shown", async () => {
  const mounted = await openWeek({
    blockedTimes: [WORK],
    variants: [
      { name: "A", primary: true, picks: [], tray: [] },
      { name: "B", primary: false, picks: [], tray: [] },
    ],
  });
  await until(() => expect(blocks(mounted)).toHaveLength(1));

  mounted.querySelector<HTMLButtonElement>('[role="tab"][data-variant="B"]')!.click();

  await until(() =>
    expect(mounted.querySelector('[role="tab"][data-variant][aria-selected="true"]')?.getAttribute("data-variant")).toBe("B"),
  );
  expect(blocks(mounted)).toHaveLength(1);
});

it("says a Blocked Time that keeps no time free does so, beside its row", async () => {
  const mounted = await openWeek({ blockedTimes: [{ ...WORK, end: "13:00" }] });

  await until(() => expect(rows(mounted)[0]).toContain(t("en", "blockedDoesNotAdvance")));
  // and draws no sliver for it
  expect(blocks(mounted)).toHaveLength(0);
});

it("says beside a Group what it would Clash with, in Hebrew, and offers no copy of nothing", async () => {
  const mounted = await openWeek({}, "he");
  expect(mounted.textContent).toContain(t("he", "blockedHeading"));
  expect(mounted.querySelector('[data-menu="copy-blocked"]')).toBeNull();

  fake.blockedTimes = [WORK];
  fake.version += 1;
  render("he", 1);
  await until(() => expect(rows(mounted)).toHaveLength(1));
  const panel = await openCourse(mounted, "89-110");
  const beside = (number: string) =>
    [...panel.querySelectorAll<HTMLElement>("[data-group]")].find((group) => group.dataset.group?.endsWith(`|${number}`))
      ?.querySelector("[data-clashes-with]")?.textContent;
  expect(beside("01")).toBe(t("he", "groupClashes", { what: "work" }));
  expect(beside("02")).toBeUndefined();
});

it("names an unlabelled Blocked Time on the week as the editor does", async () => {
  const mounted = await openWeek({ blockedTimes: [{ ...WORK, label: "" }] });

  await until(() => expect(blocks(mounted)[0]?.textContent).toContain(t("en", "blockedUnlabelled")));
  expect(rows(mounted)[0]).toContain(t("en", "blockedUnlabelled"));
});

/**
 * #324: a refused save leaves the form open with what was typed, and says why beside it. The form
 * used to close as the request left, so a stale revision — the ordinary refusal — lost the input.
 * The second press goes out on the revision the re-read brought, lands, and closes the form.
 */
it("keeps the form open with its input when the save is refused, and closes it once one lands", async () => {
  const mounted = await openWeek();

  blockedAction(mounted, "new").click();
  await userEvent.fill(await field(mounted, t("en", "blockedLabel")), "night class");
  fake.changeUnderneath = true;
  blockedAction(mounted, "save").click();

  await until(() => {
    expect(mounted.querySelector("[data-blocked-not-saved]")?.textContent).toContain(
      t("en", "blockedNotSaved"),
    );
  });
  expect(mounted.querySelector("[data-blocked-not-saved]")?.textContent).toContain(t("en", "picksStale"));
  // its own token (#345)
  const note = mounted.querySelector<HTMLElement>("[data-blocked-not-saved]")!;
  const probe = document.createElement("span");
  probe.style.color = "var(--not-saved)";
  mounted.append(probe);
  expect(getComputedStyle(probe).color, "the token is defined").not.toBe(getComputedStyle(mounted).color);
  expect(getComputedStyle(note).color).toBe(getComputedStyle(probe).color);
  probe.remove();
  expect((await field(mounted, t("en", "blockedLabel"))).value).toBe("night class");
  expect(rows(mounted)).toHaveLength(0);

  // pressed at once: if the re-read the refusal asked for is still on its way, the save waits
  // for it and goes out on the revision it brings (#334)
  const before = fake.version;
  blockedAction(mounted, "save").click();

  await until(() => expect(rows(mounted)).toHaveLength(1));
  expect(fake.version).toBe(before + 1);
  expect(rows(mounted)[0]).toContain("night class");
  expect(mounted.querySelector("form.blocked-form")).toBeNull();
});

/**
 * A save answered with no view landed (#414, #426): the form closes as for a served answer, says
 * nothing about it not being saved, and the re-read draws the new row.
 */
it("closes the form when its save is answered with no view", async () => {
  const mounted = await openWeek();
  const served = globalThis.fetch;
  // the fake accepts the save, and its answer is replaced by the no-view body the server sends
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const answer = await served(input, init);
    return init?.method === "POST" && answer.ok
      ? new Response(JSON.stringify({ noView: true, version: `v${fake.version}`, warnings: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      : answer;
  }) as typeof fetch;

  blockedAction(mounted, "new").click();
  await userEvent.fill(await field(mounted, t("en", "blockedLabel")), "night class");
  blockedAction(mounted, "save").click();

  await until(() => expect(mounted.querySelector("form.blocked-form")).toBeNull());
  expect(mounted.querySelector("[data-blocked-not-saved]")).toBeNull();
  await until(() => expect(rows(mounted)[0]).toContain("night class"));
});

/** #436: a refusal the route named no reason for says nothing about a file, read or written. */
it("claims no unreadable file beside the form when its save is refused with no reason", async () => {
  const mounted = await openWeek();
  const served = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    init?.method === "POST"
      ? new Response(JSON.stringify({ error: "not-a-blocked-time" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        })
      : served(input, init)) as typeof fetch;

  blockedAction(mounted, "new").click();
  await userEvent.fill(await field(mounted, t("en", "blockedLabel")), "night class");
  blockedAction(mounted, "save").click();

  await until(() => {
    const note = mounted.querySelector("[data-blocked-not-saved]")?.textContent?.trim();
    expect(note).toBe(t("en", "blockedNotSaved"));
  });
  // nor does the line above the week, which stays as it was read
  expect(mounted.textContent).toContain(t("en", "picksHeldLost"));
  expect(mounted.textContent).toContain(t("en", "picksNone"));
  for (const claim of ["picksUnreadable", "picksRefused"] as const) {
    expect(mounted.textContent).not.toContain(t("en", claim));
  }
});

/**
 * #440: a Blocked Time is named by its index alone, so an edit held for a re-read is sent only while
 * the same one is still at that index. Otherwise it would remove or replace one nobody clicked.
 */
it.each(["remove", "replace"] as const)("never sends a held %s to the Blocked Time now at its index", async (what) => {
  const GYM: FakeBlockedTime = { ...WORK, day: "monday", label: "gym" };
  const mounted = await openWeek({ blockedTimes: [WORK, GYM] });
  const served = globalThis.fetch;
  let release = (): void => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  // the first removal lands and is answered with no view, and its re-read is held open
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if ((init?.method ?? "GET") === "GET" && url.includes("/api/timetable")) await held;
    const answer = await served(input, init);
    return init?.method === "DELETE"
      ? new Response(JSON.stringify({ noView: true, version: `v${fake.version}`, warnings: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      : answer;
  }) as typeof fetch;
  const edits = () => fake.sent.filter((request) => request.method === "DELETE" || request.method === "PUT").length;

  blockedAction(mounted, "remove", 0).click();
  await until(() => expect(mounted.textContent).toContain(t("en", "editSavedRereading")));
  // the row just removed is still drawn, and by the time this is sent its index is the other one's
  if (what === "remove") blockedAction(mounted, "remove", 0).click();
  else {
    blockedAction(mounted, "edit", 0).click();
    await field(mounted, t("en", "blockedLabel"));
    blockedAction(mounted, "save").click();
    // said in the form too, which covers the strip that says it
    await until(() =>
      expect(mounted.querySelector("[data-blocked-waiting]")?.textContent).toBe(t("en", "picksHeldForReread")),
    );
  }
  await until(() => expect(mounted.textContent).toContain(t("en", "picksHeldForReread")));

  release();
  await until(() => expect(mounted.textContent).toContain(t("en", "picksHeldLost")));
  expect(edits()).toBe(1);
  expect(fake.blockedTimes).toEqual([GYM]);
});

/**
 * #453: a form left open while another writer changes the list. Its position is then another Blocked
 * Time's, and the second save goes out on a fresh revision, so only what the form was opened on tells.
 */
it.each(["en", "he"] as const)("never saves an open form over another Blocked Time, and says so (%s)", async (language) => {
  const GYM: FakeBlockedTime = { ...WORK, day: "monday", label: "gym" };
  const mounted = await openWeek({ blockedTimes: [WORK, GYM] }, language);
  blockedAction(mounted, "edit", 0).click();
  await userEvent.fill(await field(mounted, t(language, "blockedLabel")), "night class");

  // another tab removes the one being edited, so its place is the other's
  fake.blockedTimes = [GYM];
  fake.version += 1;
  blockedAction(mounted, "save").click();
  await until(() => expect(rows(mounted)).toHaveLength(1));
  await until(() => expect(blockedAction(mounted, "save").disabled).toBe(false));
  blockedAction(mounted, "save").click();

  await until(() =>
    expect(mounted.querySelector("[data-blocked-not-saved]")?.textContent).toContain(t(language, "blockedChanged")),
  );
  expect(fake.blockedTimes).toEqual([GYM]);
  expect(fake.sent.filter((request) => request.method === "PUT")).toHaveLength(1);
  expect((await field(mounted, t(language, "blockedLabel"))).value).toBe("night class");
});

/** #453's other half: a row's Remove is drawn from the list it names a place in, so it has no such gap. */
it("removes nothing else when a Remove is refused and pressed again", async () => {
  const GYM: FakeBlockedTime = { ...WORK, day: "monday", label: "gym" };
  const mounted = await openWeek({ blockedTimes: [WORK, GYM] });
  fake.blockedTimes = [GYM];
  fake.version += 1;
  const button = blockedAction(mounted, "remove", 0);
  button.click();
  await until(() => expect(mounted.textContent).toContain(t("en", "picksStale")));
  // the button pressed, again: it went with its row, or it is still held for the re-read
  button.click();
  await until(() => expect(rows(mounted)).toHaveLength(1));
  await until(() => expect(mounted.textContent).not.toContain(t("en", "picksHeldForReread")));
  expect(fake.blockedTimes).toEqual([GYM]);
});

/** The time field in the dialog (#579). What it reads as a time is `when.test.ts`'s. */
const clock = (mounted: HTMLElement, name: "start" | "end"): HTMLInputElement =>
  mounted.querySelector<HTMLInputElement>(`[data-blocked-field="${name}"]`)!;
const openList = (): HTMLElement | null => document.querySelector<HTMLElement>('[role="listbox"]:popover-open');
const sends = (method: string) => fake.sent.filter((request) => request.method === method);

async function openForm(language: Language = "en"): Promise<HTMLElement> {
  const mounted = await openWeek({}, language);
  await userEvent.click(blockedAction(mounted, "new"));
  return mounted;
}

it("takes a time in short, once the field is left or Enter is pressed, and shows it whole", async () => {
  const mounted = await openForm();
  await userEvent.fill(clock(mounted, "start"), "9");
  await userEvent.tab();
  expect(clock(mounted, "start").value).toBe("09:00");
  await userEvent.fill(clock(mounted, "end"), "1345");
  await userEvent.keyboard("{Enter}");

  // the Enter that took it is the one that saves
  await until(() => expect(sends("POST")).toHaveLength(1));
  expect(sends("POST")[0]!.body).toMatchObject({ start: "09:00", end: "13:45" });
});

it("still takes midnight as an end, and an end before the start", async () => {
  const mounted = await openForm();
  await userEvent.fill(clock(mounted, "start"), "2200");
  await userEvent.fill(clock(mounted, "end"), "0");
  await userEvent.click(blockedAction(mounted, "save"));
  await until(() => expect(rows(mounted)).toHaveLength(1));
  expect(rows(mounted)[0]).toContain("22:00–00:00");

  await userEvent.click(blockedAction(mounted, "new"));
  await userEvent.fill(clock(mounted, "start"), "23");
  await userEvent.fill(clock(mounted, "end"), "6");
  await userEvent.click(blockedAction(mounted, "save"));
  await until(() => expect(rows(mounted)).toHaveLength(3));
  expect(sends("POST")[1]!.body).toMatchObject({ start: "23:00", end: "06:00" });
});

it.each(["en", "he"] as const)("says beside the field what is not a time, and sends nothing until it is one, in %s", async (language) => {
  const mounted = await openForm(language);
  const end = clock(mounted, "end");
  for (const wrong of ["25:00", ""]) {
    await userEvent.fill(end, wrong);
    await userEvent.keyboard("{Enter}");
    const said = mounted.querySelector<HTMLElement>(`[id="${end.getAttribute("aria-describedby")}"]`)!;
    expect(said.textContent).toBe(t(language, "timeNotRead"));
    expect(said.getBoundingClientRect().top).toBeGreaterThanOrEqual(end.getBoundingClientRect().bottom);
    expect(end.value).toBe(wrong);
    expect(end.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(end);
  }
  // nor from another field, or by a press that moves no focus
  await userEvent.click(await field(mounted, t(language, "blockedLabel")));
  await userEvent.keyboard("{Enter}");
  expect(document.activeElement).toBe(end);
  await userEvent.fill(end, "noon");
  blockedAction(mounted, "save").click();
  await until(() => expect(end.getAttribute("aria-invalid")).toBe("true"));
  expect(sends("POST")).toHaveLength(0);

  await userEvent.fill(end, "11");
  await userEvent.click(blockedAction(mounted, "save"));
  await until(() => expect(sends("POST")).toHaveLength(1));
  expect(sends("POST")[0]!.body).toMatchObject({ start: "08:00", end: "11:00" });
});

it.each(["en", "he"] as const)("offers the half hours to the pointer, whole and under the field, in %s", async (language) => {
  document.documentElement.dir = language === "he" ? "rtl" : "ltr";
  await page.viewport(390, 700);
  try {
    const mounted = await openForm(language);
    const start = clock(mounted, "start");
    const box = start.closest(".field")!;
    await userEvent.click(start);
    const list = openList()!;
    expect([...list.children].map((option) => option.textContent)).toHaveLength(48);
    expect(list.querySelector('[aria-selected="true"]')!.textContent).toBe("08:00");

    // over the dialog and past its edge, on the field, and scrolled to the value
    const [at, under] = [list.getBoundingClientRect(), box.getBoundingClientRect()];
    expect(Math.abs(at.left - under.left)).toBeLessThan(1);
    expect(Math.min(at.left, 390 - at.right)).toBeGreaterThanOrEqual(0);
    expect(at.top).toBeGreaterThanOrEqual(under.bottom);
    const chosen = list.querySelector('[aria-selected="true"]')!.getBoundingClientRect();
    expect(chosen.top).toBeGreaterThan(at.top);
    expect(chosen.bottom).toBeLessThan(at.bottom);
    expect(at.bottom).toBeGreaterThan(mounted.querySelector("dialog")!.getBoundingClientRect().bottom);
    const bottom = document.elementFromPoint(at.left + at.width / 2, at.bottom - 8);
    expect(list.contains(bottom)).toBe(true);
    // the text starts where the page's text does
    expect(getComputedStyle(start).direction).toBe("ltr");
    expect(getComputedStyle(start).textAlign).toBe(language === "he" ? "end" : "start");

    await userEvent.click(page.getByRole("option", { name: "08:30" }));
    expect(start.value).toBe("08:30");
    expect(openList()).toBeNull();
    expect(document.activeElement).toBe(start);
    expect(mounted.querySelector("form.blocked-form")).not.toBeNull();
  } finally {
    document.documentElement.dir = "ltr";
    await page.viewport(1920, 900);
  }
});

it("works its list by the keyboard, and Escape closes the list and not the dialog", async () => {
  const mounted = await openForm();
  const start = clock(mounted, "start");
  const active = (): string | undefined => document.getElementById(start.getAttribute("aria-activedescendant") ?? "")?.textContent ?? undefined;
  start.focus();
  expect([start.getAttribute("role"), start.getAttribute("aria-expanded")]).toEqual(["combobox", "false"]);
  await userEvent.keyboard("{ArrowDown}");
  await until(() => expect(start.getAttribute("aria-expanded")).toBe("true"));
  expect(document.getElementById(start.getAttribute("aria-controls")!)).toBe(openList());
  expect(active()).toBe("08:00");
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}");
  expect(active()).toBe("08:30");
  // the list goes along with them
  await userEvent.keyboard("{ArrowDown}".repeat(10));
  const [at, within] = [document.getElementById(start.getAttribute("aria-activedescendant")!)!, openList()!].map((each) => each.getBoundingClientRect());
  expect(at!.top).toBeGreaterThan(within!.top);
  expect(at!.bottom).toBeLessThan(within!.bottom);

  // given up: the value is as it was
  await userEvent.keyboard("{Escape}");
  await until(() => expect(start.getAttribute("aria-expanded")).toBe("false"));
  expect(start.value).toBe("08:00");
  expect(mounted.querySelector("dialog[open]")).not.toBeNull();

  await userEvent.keyboard("{ArrowUp}{ArrowUp}{Enter}");
  expect(start.value).toBe("07:30");
  expect(openList()).toBeNull();
  // that Enter was the list's and not the form's
  expect(sends("POST")).toHaveLength(0);

  // from a minute the list does not have, to the one before it; and round from the first to the last
  await userEvent.fill(start, "0010");
  await userEvent.keyboard("{ArrowDown}{ArrowUp}{Enter}");
  expect(start.value).toBe("23:30");
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
  expect(start.value).toBe("00:00");

  // leaving the field closes the list too, and a second Escape is the dialog's
  await userEvent.keyboard("{ArrowDown}");
  await userEvent.tab();
  expect(openList()).toBeNull();
  expect(document.activeElement).toBe(clock(mounted, "end"));
  await userEvent.keyboard("{Escape}");
  await until(() => expect(mounted.querySelector("dialog")).toBeNull());
});

it("opens the other time by one press, though the one just typed is then refused (#588)", async () => {
  const mounted = await openForm();
  await userEvent.fill(clock(mounted, "start"), "noon");
  await userEvent.click(clock(mounted, "end"), { delay: 60 });
  await until(() => expect(clock(mounted, "start").getAttribute("aria-invalid")).toBe("true"));
  expect(document.activeElement).toBe(clock(mounted, "end"));
  expect(openList()?.id).toBe(clock(mounted, "end").getAttribute("aria-controls"));
});

it("keeps a time taken by a press and the label typed right after it, and waits for no press once it is closed (#588)", async () => {
  const mounted = await openForm();
  const label = mounted.querySelector<HTMLInputElement>('[data-blocked-field="label"]')!;
  await userEvent.fill(clock(mounted, "start"), "9");
  // in one task, before anything is drawn
  const type = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  label.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  label.focus();
  label.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  type.call(label, "Gym");
  label.dispatchEvent(new InputEvent("input", { bubbles: true }));
  await until(() => expect([clock(mounted, "start").value, label.value]).toEqual(["09:00", "Gym"]));

  const errors: string[] = [];
  const onError = (event: ErrorEvent): void => void errors.push(event.message);
  window.addEventListener("error", onError);
  await userEvent.fill(clock(mounted, "end"), "noon");
  label.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  label.focus();
  await userEvent.keyboard("{Escape}");
  await until(() => expect(mounted.querySelector("dialog")).toBeNull());
  window.dispatchEvent(new MouseEvent("click"));
  window.removeEventListener("error", onError);
  expect(errors).toEqual([]);
});

it("closes by one press of Cancel, though a time just typed is then refused", async () => {
  const mounted = await openForm();
  await userEvent.fill(clock(mounted, "end"), "noon");
  await userEvent.click(page.getByRole("button", { name: t("en", "blockedCancel") }), { delay: 60 });
  await until(() => expect(mounted.querySelector("dialog")).toBeNull());
  expect(sends("POST")).toHaveLength(0);
});
