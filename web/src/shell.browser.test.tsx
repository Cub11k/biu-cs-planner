/// <reference types="@vitest/browser-playwright" />
/**
 * The app shell as a student meets it (#294): a navigation bar over the screens that are built,
 * the Timetable first and landed on, the open screen in the URL's path so a reload and the back
 * button return to it, and the header's controls — undo, and the menu that holds the
 * language, the scheme and the Workspace screen (#483) — on every screen. A browser, because what is under test is a click, the URL, `popstate`, a re-render and
 * a mirrored row.
 *
 * The second screen here is the test's own, handed to the shell as the registry hands it the real
 * ones. The shell knows no screen by name, so a screen of the test's own exercises exactly what
 * the Progress screen will, without the test depending on that screen's own fetches; and no
 * placeholder screen ships for it (the ticket's "it must not ship placeholder screens").
 *
 * The URL is the real one of the page the tests run in, moved with `history` and put back after
 * each test, because "the URL follows" is a claim about the real thing.
 */
import { useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "./index.css";
import { AppShell, type AppShellProps, type ScreenDefinition, type ScreenProps } from "./AppShell.tsx";
import { t, type Language } from "./i18n/strings.ts";
import { SCREENS as REAL_SCREENS } from "./screens.tsx";
import { SCHEME_ATTRIBUTE, SCHEME_STORAGE_KEY } from "./scheme.ts";
import { claimLaunchToken, TOKEN_STORAGE_KEY } from "./token.ts";
import { TIMETABLE_SCREEN } from "./timetable/TimetableScreen.tsx";
import { OVERVIEW_SCREEN } from "./overview/OverviewScreen.tsx";
import { openCourse } from "./timetable/driving.ts";

const ROOT = document.documentElement;
const TODAY = new Date(2026, 9, 15);

let host: HTMLElement | undefined;
let root: Root | undefined;
let startedAt: string;
const realFetch = globalThis.fetch;

/** What the fake server was asked, method and path, and with which body. */
let sent: Array<{ method: string; pathname: string; body: unknown }>;
let canUndo: boolean;
/** While set, a step waits for it before it is answered. */
let stepHeld: Promise<void> | undefined;
/** Whether another undo is available after one. */
let undoLeft: boolean;
/** Whether the Catalog serves one Course, so the week has a Group to click. */
let serveCatalog: boolean;
/** While set, every read of the Timetable waits for it. */
let readHeld: Promise<void> | undefined;

const OFFERING = {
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
  ],
  exams: { known: false, sittings: [] },
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  startedAt = location.pathname + location.search + location.hash;
  sent = [];
  canUndo = false;
  stepHeld = undefined;
  undoLeft = false;
  serveCatalog = false;
  readHeld = undefined;
  ROOT.lang = "en";
  ROOT.dir = "ltr";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const { pathname } = new URL(url, location.href);
    if (!pathname.startsWith("/api/")) return realFetch(input as RequestInfo, init);
    const method = (input instanceof Request ? input.method : init?.method) ?? "GET";
    const text = input instanceof Request ? await input.clone().text() : init?.body;
    sent.push({ method, pathname, body: typeof text === "string" && text !== "" ? JSON.parse(text) : undefined });

    if (pathname === "/api/history") return json({ canUndo, canRedo: false });
    if (pathname === "/api/history/undo") {
      await stepHeld;
      canUndo = undoLeft;
      return json({ label: "set-programs", at: 1, version: "v2", canUndo: undoLeft, canRedo: true, warnings: [] });
    }
    // every click is refused as stale: the case whose notice a press of undo has to retire
    if (pathname.endsWith("/picks") && method === "POST") {
      return json({ reason: "state-file-changed", warnings: [] }, 409);
    }
    if (pathname.startsWith("/api/catalog") && serveCatalog) return json({ offerings: [OFFERING], warnings: [] });
    if (pathname.startsWith("/api/timetable")) {
      await readHeld;
      return json({
        variantName: "A",
        variants: [],
        picks: [],
        clashes: [],
        variantWarnings: [],
        tray: [],
        blockedTimes: [],
        blockedTimeWarnings: [],
        version: "v1",
        warnings: [],
      });
    }
    return json({ warnings: [{ kind: "no-catalog-for-year", academicYear: 2027 }] }, 404);
  }) as typeof fetch;
});

afterEach(async () => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  ROOT.lang = "en";
  ROOT.dir = "ltr";
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(SCHEME_STORAGE_KEY);
  ROOT.removeAttribute(SCHEME_ATTRIBUTE);
  history.replaceState(null, "", startedAt);
  globalThis.fetch = realFetch;
  await page.viewport(1920, 900);
});

/** How many times the second screen has been asked to re-read by a step, as it last rendered. */
let otherRereads = 0;

/**
 * A screen of the test's own: it says which screen it is, reports a revision so the shell can
 * step from it, and shows the shell's notices in its own live region, as a real screen does.
 */
function OtherScreen({ language, onRevision, stepRereads, notices }: ScreenProps): React.JSX.Element {
  otherRereads = stepRereads;
  // a new answer per re-read, as a real screen's re-read hands it a new one
  useEffect(() => {
    onRevision({ version: `v${stepRereads + 1}`, answer: { stepRereads } });
  }, [onRevision, stepRereads]);
  return (
    <main data-other-screen={language}>
      <p>other screen</p>
      <p role="status">{notices}</p>
    </main>
  );
}

const OTHER: ScreenDefinition = {
  path: "/other",
  label: "navScreens",
  render: (props) => <OtherScreen {...props} />,
};

const SCREENS: readonly ScreenDefinition[] = [TIMETABLE_SCREEN, OTHER];

async function mount(
  options: {
    language?: Language;
    onLanguage?: (language: Language) => void;
    screens?: readonly ScreenDefinition[];
    workspaceStatus?: AppShellProps["workspaceStatus"];
  } = {},
): Promise<HTMLElement> {
  if (host === undefined) {
    host = document.createElement("div");
    document.body.append(host);
  }
  root?.unmount();
  root = createRoot(host);
  root.render(
    <AppShell
      screens={options.screens ?? SCREENS}
      language={options.language ?? "en"}
      onLanguage={options.onLanguage ?? (() => {})}
      today={TODAY}
      workspaceStatus={options.workspaceStatus}
    />,
  );
  const mounted = host;
  // `render` schedules the mount rather than performing it, so wait for the header it draws
  await vi.waitFor(() => {
    if (mounted.querySelector(`header[data-language-of="${options.language ?? "en"}"]`) === null) {
      throw new Error("the shell has not rendered");
    }
  });
  return mounted;
}

const nav = (mounted: HTMLElement): HTMLElement => {
  const found = mounted.querySelector<HTMLElement>("nav");
  if (found === null) throw new Error("the shell has no navigation");
  return found;
};

const link = (mounted: HTMLElement, path: string): HTMLAnchorElement => {
  const found = mounted.querySelector<HTMLAnchorElement>(`nav a[data-screen="${path}"]`);
  if (found === null) throw new Error(`the navigation has no link to ${path}`);
  return found;
};

const onTimetable = (mounted: HTMLElement): boolean =>
  mounted.querySelector("[data-week-grid], .week-grid, aside") !== null;
const onOther = (mounted: HTMLElement): boolean => mounted.querySelector("[data-other-screen]") !== null;

/** How long the text of an element is, without its padding. */
const widthOf = (element: Element): number => {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect().width;
};

it("lands on the Timetable, and marks it open in the navigation", async () => {
  history.replaceState(null, "", "/");
  const mounted = await mount();

  await vi.waitFor(() => {
    if (!onTimetable(mounted)) throw new Error("the Timetable is not on screen");
  });
  expect(onOther(mounted)).toBe(false);
  expect(link(mounted, "/").getAttribute("aria-current")).toBe("page");
  expect(link(mounted, "/other").hasAttribute("aria-current")).toBe(false);
});

it("lands on the Timetable from a path no screen has, and leaves the URL alone", async () => {
  history.replaceState(null, "", "/no-such-screen");
  const mounted = await mount();

  await vi.waitFor(() => {
    if (!onTimetable(mounted)) throw new Error("the Timetable is not on screen");
  });
  expect(location.pathname).toBe("/no-such-screen");
});

it("switches screens from the navigation, and the URL follows", async () => {
  history.replaceState(null, "", "/");
  const mounted = await mount();

  link(mounted, "/other").click();

  await vi.waitFor(() => {
    if (!onOther(mounted)) throw new Error("the other screen never opened");
  });
  expect(onTimetable(mounted)).toBe(false);
  expect(location.pathname).toBe("/other");
  expect(link(mounted, "/other").getAttribute("aria-current")).toBe("page");
  expect(link(mounted, "/").hasAttribute("aria-current")).toBe(false);
});

it("returns to the screen it was on after a reload", async () => {
  history.replaceState(null, "", "/");
  let mounted = await mount();
  link(mounted, "/other").click();
  await vi.waitFor(() => {
    if (!onOther(mounted)) throw new Error("the other screen never opened");
  });

  // a reload is the page mounting again on the URL it was left on
  mounted = await mount();

  await vi.waitFor(() => {
    if (!onOther(mounted)) throw new Error("the reload did not return to the other screen");
  });
});

it("moves between screens with the browser's back and forward buttons", async () => {
  history.replaceState(null, "", "/");
  const mounted = await mount();
  link(mounted, "/other").click();
  await vi.waitFor(() => {
    if (!onOther(mounted)) throw new Error("the other screen never opened");
  });

  history.back();
  await vi.waitFor(() => {
    if (!onTimetable(mounted) || location.pathname !== "/") throw new Error("back did not return");
  });

  history.forward();
  await vi.waitFor(() => {
    if (!onOther(mounted) || location.pathname !== "/other") throw new Error("forward did not return");
  });
});

it("adds no history entry for a click on the screen already open", async () => {
  history.replaceState(null, "", "/");
  const mounted = await mount();
  const before = history.length;

  link(mounted, "/").click();

  expect(history.length).toBe(before);
  expect(location.pathname).toBe("/");
});

it.each([
  ["the Timetable", "/", "year=2027&semester=spring&variant=A"],
  ["the Overview", "/overview", "year=2027&semester=spring"],
])("keeps the Semester and the Variant of %s when its own link is pressed (#568)", async (_name, path, query) => {
  history.replaceState(null, "", `${path}?${query}`);
  const mounted = await mount({ screens: [TIMETABLE_SCREEN, OVERVIEW_SCREEN] });
  const said = (): string | null | undefined => mounted.querySelector("[data-semester-shown]")?.textContent;
  await vi.waitFor(() => expect(said()).toContain(t("en", "semesterSpring")));
  const entries = history.length;

  link(mounted, path).click();
  for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);

  expect(history.length).toBe(entries);
  expect(location.pathname + location.search).toBe(`${path}?${query}`);
  expect(said()).toContain(t("en", "semesterSpring"));
});

/**
 * ADR-0004: the Launch Token arrives in the fragment of the URL the launcher prints, and is taken
 * out of it before anything renders (`main.tsx`). With the screen in the path, the claim and the
 * route never touch the same part of the URL: the token is read, the fragment is cleaned, and the
 * screen the path names is the one that opens.
 */
it("still consumes the Launch Token's fragment, and opens the screen the path names", async () => {
  history.replaceState(null, "", "/other#t=Zm9vYmFyLXRoaXMtaXMtd2hhdC1hLXJlYWwtdG9rZW4tbG9va3MtbGlrZQ");

  const claimed = claimLaunchToken(window);
  const mounted = await mount();

  expect(claimed).toBe("Zm9vYmFyLXRoaXMtaXMtd2hhdC1hLXJlYWwtdG9rZW4tbG9va3MtbGlrZQ");
  expect(location.hash).toBe("");
  expect(location.pathname).toBe("/other");
  await vi.waitFor(() => {
    if (!onOther(mounted)) throw new Error("the path's screen did not open after the claim");
  });
});

it("undoes from the shell on whichever screen is open, based on that screen's revision", async () => {
  canUndo = true;
  history.replaceState(null, "", "/other");
  const mounted = await mount();

  const undo = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLButtonElement>('button[data-history="undo"]');
    if (found === null || found.disabled) throw new Error("undo was never offered");
    return found;
  });
  undo.click();

  await vi.waitFor(() => {
    if (!sent.some((request) => request.pathname === "/api/history/undo")) {
      throw new Error("the undo never reached the API");
    }
  });
  expect(sent.find((request) => request.pathname === "/api/history/undo")?.body).toEqual({
    basedOn: "v1",
  });
  // the screen is asked to re-read, and the shell's account of the step is in its live region
  await vi.waitFor(() => {
    if (otherRereads !== 1) throw new Error("the screen was not asked to re-read");
  });
  await vi.waitFor(() => {
    const said = mounted.querySelector('[role="status"]')?.textContent ?? "";
    if (!said.includes(t("en", "undoneEdit", { edit: t("en", "editSetPrograms") }))) {
      throw new Error(`the step was not said on the open screen: ${said}`);
    }
  });
});

it("offers the language switch and the scheme control on every screen", async () => {
  history.replaceState(null, "", "/other");
  const chosen: Language[] = [];
  const mounted = await mount({ onLanguage: (language) => chosen.push(language) });

  await openMenu(mounted);
  mounted.querySelector<HTMLButtonElement>('button[data-language="he"]')!.click();
  expect(chosen).toEqual(["he"]);
  // the one in use is pressed, and pressing it again asks for nothing
  expect(mounted.querySelector('button[data-language="en"]')!.getAttribute("aria-pressed")).toBe("true");
  mounted.querySelector<HTMLButtonElement>('button[data-language="en"]')!.click();
  expect(chosen).toEqual(["he"]);

  mounted.querySelector<HTMLButtonElement>('button[data-scheme="dark"]')!.click();
  await vi.waitFor(() => {
    if (ROOT.getAttribute(SCHEME_ATTRIBUTE) !== "dark") throw new Error("the scheme did not apply");
  });
});

const menuButton = (mounted: HTMLElement): HTMLButtonElement => mounted.querySelector<HTMLButtonElement>("button[data-menu]")!;
const menuPanel = (mounted: HTMLElement): HTMLElement | null => mounted.querySelector<HTMLElement>("[data-menu-panel]");

async function openMenu(mounted: HTMLElement): Promise<HTMLElement> {
  menuButton(mounted).click();
  return vi.waitFor(() => {
    const panel = menuPanel(mounted);
    if (panel === null) throw new Error("the menu did not open");
    return panel;
  });
}

const closed = (mounted: HTMLElement): Promise<void> => vi.waitFor(() => expect(menuPanel(mounted)).toBeNull());

/** A screen the navigation leaves out and the menu holds (#483), as the Workspace screen is. */
const FILES: ScreenDefinition = {
  path: "/files",
  label: "workspace",
  inMenu: true,
  render: () => <main data-files-screen>files</main>,
};

it("opens a screen the navigation leaves out from the menu, and says there that it is open", async () => {
  history.replaceState(null, "", "/");
  const mounted = await mount({ screens: [...SCREENS, FILES] });
  expect([...nav(mounted).querySelectorAll("a")].map((one) => one.getAttribute("href"))).toEqual(["/", "/other"]);
  // undo and redo stay beside the menu, never in it
  const panel = await openMenu(mounted);
  expect(panel.querySelector("[data-history]")).toBeNull();
  const files = panel.querySelector<HTMLAnchorElement>('a[data-screen="/files"]')!;
  expect(files.textContent).toBe(t("en", "workspace"));
  expect(files.hasAttribute("aria-current")).toBe(false);

  files.click();

  await vi.waitFor(() => expect(mounted.querySelector("[data-files-screen]")).not.toBeNull());
  expect(location.pathname).toBe("/files");
  await closed(mounted);
  expect(document.activeElement).toBe(menuButton(mounted));
  expect(nav(mounted).querySelector("[aria-current]")).toBeNull();
  expect((await openMenu(mounted)).querySelector('a[data-screen="/files"]')!.getAttribute("aria-current")).toBe("page");
});

it("closes the menu on Escape, with the focus back on its button, and on a press or a focus elsewhere", async () => {
  history.replaceState(null, "", "/");
  const mounted = await mount();
  const button = menuButton(mounted);
  expect(button.getAttribute("aria-label")).toBe(t("en", "menu"));
  expect(button.getAttribute("aria-expanded")).toBe("false");

  button.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(button.getAttribute("aria-expanded")).toBe("true"));
  await userEvent.tab();
  expect(document.activeElement).toBe(mounted.querySelector('button[data-language="en"]'));
  await userEvent.keyboard("{Escape}");
  await closed(mounted);
  expect(document.activeElement).toBe(button);

  // with the focus on nothing, as a language being saved leaves it
  const languages = await openMenu(mounted);
  languages.querySelector("button")!.focus();
  languages.querySelector("button")!.blur();
  await userEvent.keyboard("{Escape}");
  await closed(mounted);
  expect(document.activeElement).toBe(button);

  await openMenu(mounted);
  nav(mounted).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  await closed(mounted);

  const panel = await openMenu(mounted);
  panel.querySelector<HTMLButtonElement>("button")!.focus();
  link(mounted, "/other").focus();
  await closed(mounted);
});

it.each(["en", "he"] as const)("opens the menu inside the page, at its end side, in %s", async (language) => {
  history.replaceState(null, "", "/");
  const mounted = await mount({ language });
  const panel = (await openMenu(mounted)).getBoundingClientRect();
  const button = menuButton(mounted).getBoundingClientRect();
  expect(panel.top).toBeGreaterThanOrEqual(button.bottom);
  expect(panel.left).toBeGreaterThanOrEqual(0);
  expect(panel.right).toBeLessThanOrEqual(document.documentElement.clientWidth);
  if (language === "en") expect(panel.right).toBeCloseTo(button.right, 0);
  else expect(panel.left).toBeCloseTo(button.left, 0);
});

/** #483: a folder that is not a Workspace yet is said on every screen, with the way to set it up. */
const unready = (...missing: ("catalogs" | "requirements" | "backups")[]) => ({ ready: false, missing, notAFolder: [] });

it.each(["en", "he"] as const)("fits the top bar on a phone whatever the font's width, on every screen, in %s", async (language) => {
  await page.viewport(390, 844);
  history.replaceState(null, "", "/");
  const mounted = await mount({ screens: REAL_SCREENS, language });
  const header = mounted.querySelector("header")!;
  const links = [...header.querySelectorAll<HTMLAnchorElement>("nav a")];
  const lengths = (): number => links.reduce((sum, link) => sum + widthOf(link), 0);
  const natural = lengths();

  // stands for a wider font: the names at least 20% longer, which is over 10% more than CI's font on any machine (#507),
  // and then so long that they need a second row of their own
  for (const wider of [1.25, 1.8]) {
    header.style.letterSpacing = `${(natural * (wider - 1)) / links.reduce((sum, link) => sum + link.textContent.length, 0)}px`;
    expect(lengths()).toBeGreaterThan(natural * (wider - 0.05));
    // the buttons go under the links first, and the links part only when they fill the window alone
    const rows = new Set(links.map((link) => link.getBoundingClientRect().top)).size;
    expect(rows).toBe(wider < 1.5 ? 1 : 2);
    for (const { path } of REAL_SCREENS) {
      history.pushState(null, "", path);
      dispatchEvent(new PopStateEvent("popstate"));
      // the one the menu opens is in no link of the bar
      const inBar = links.find((one) => one.dataset["screen"] === path) ?? null;
      await vi.waitFor(() => expect(header.querySelector('nav [aria-current="page"]')).toBe(inBar));
      expect(document.documentElement.scrollWidth, path).toBeLessThanOrEqual(390);
      for (const control of header.querySelectorAll<HTMLElement>("nav a, button")) {
        const { left, right, top, bottom } = control.getBoundingClientRect();
        expect(left, path).toBeGreaterThanOrEqual(0);
        expect(right, path).toBeLessThanOrEqual(390);
        // read in full, tall enough to press, and what a press in its middle reaches
        expect(control.scrollWidth).toBeLessThanOrEqual(control.clientWidth);
        if (control.matches("a")) expect(bottom - top).toBeGreaterThanOrEqual(40);
        if (!control.matches(":disabled")) expect(control.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))).toBe(true);
      }
    }
  }
});

it.each(["en", "he"] as const)("asks for the folder to be set up in place of a screen, when nothing of a Workspace is there, in %s", async (language) => {
  history.replaceState(null, "", "/other");
  const mounted = await mount({
    language,
    screens: [...SCREENS, FILES],
    workspaceStatus: unready("catalogs", "requirements", "backups"),
  });
  const setUp = mounted.querySelector<HTMLElement>("[data-set-up]")!;
  expect(setUp.textContent).toContain(t(language, "setUpNote"));
  expect(onOther(mounted)).toBe(false);

  setUp.querySelector("a")!.click();

  await vi.waitFor(() => expect(mounted.querySelector("[data-files-screen]")).not.toBeNull());
  // the screen it is set up on says so itself
  expect(mounted.querySelector("[data-set-up], [data-not-ready]")).toBeNull();
});

it("keeps the screen, under a line that links to the set up, when part of a Workspace is there", async () => {
  history.replaceState(null, "", "/other");
  const mounted = await mount({ screens: [...SCREENS, FILES], workspaceStatus: unready("backups") });
  expect(onOther(mounted)).toBe(true);
  const line = mounted.querySelector<HTMLElement>("[data-not-ready]")!;
  expect(line.textContent).toContain(t("en", "workspaceNotReady"));

  line.querySelector("a")!.click();

  await vi.waitFor(() => expect(location.pathname).toBe("/files"));
  expect(mounted.querySelector("[data-not-ready]")).toBeNull();
});

it("is a navigation landmark named in the student's language", async () => {
  history.replaceState(null, "", "/");
  const english = await mount();
  expect(nav(english).getAttribute("aria-label")).toBe(t("en", "navScreens"));

  const hebrew = await mount({ language: "he" });
  expect(nav(hebrew).getAttribute("aria-label")).toBe(t("he", "navScreens"));
  expect(link(hebrew, "/").textContent).toBe(t("he", "timetable"));
});

it("mirrors the navigation right to left in Hebrew", async () => {
  history.replaceState(null, "", "/");
  const mounted = await mount({ language: "he" });

  const first = link(mounted, "/").getBoundingClientRect();
  const second = link(mounted, "/other").getBoundingClientRect();
  const header = mounted.querySelector("header")!.getBoundingClientRect();

  // the first screen sits at the start, which is the right in Hebrew
  expect(first.left).toBeGreaterThan(second.left);
  expect(header.right - first.right).toBeLessThan(first.left - header.left);
});

it("leaves the navigation out when there is only one screen to go to", async () => {
  history.replaceState(null, "", "/");
  const mounted = await mount({ screens: [TIMETABLE_SCREEN] });

  expect(mounted.querySelector("nav")).toBeNull();
  expect(mounted.querySelector("h1")?.textContent).toBe(t("en", "timetable"));
});

/** A screen that never says what it is showing, as one still loading never does. */
const SILENT: ScreenDefinition = {
  path: "/silent",
  label: "navScreens",
  render: () => <main data-silent-screen>still loading</main>,
};

it("bases no press on the screen that was open before", async () => {
  canUndo = true;
  history.replaceState(null, "", "/");
  const mounted = await mount({ screens: [TIMETABLE_SCREEN, SILENT] });
  const undo = (): HTMLButtonElement =>
    mounted.querySelector<HTMLButtonElement>('button[data-history="undo"]')!;
  // the Timetable says which revision it shows, and the press is offered on it
  await vi.waitFor(() => {
    if (undo().disabled) throw new Error("undo was never offered on the Timetable");
  });

  link(mounted, "/silent").click();
  await vi.waitFor(() => {
    if (mounted.querySelector("[data-silent-screen]") === null) throw new Error("no switch");
  });

  // nothing on screen is showing the Timetable's revision any more
  expect(undo().disabled).toBe(true);
});

it("retires the Timetable's account of a refused click when undo is pressed", async () => {
  canUndo = true;
  serveCatalog = true;
  history.replaceState(null, "", "/");
  const mounted = await mount({ screens: [TIMETABLE_SCREEN] });
  await openCourse(mounted, "89-110");
  const tile = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLElement>(".day-column .tile");
    if (found === null) throw new Error("choosing the Course put no Meeting on the week");
    return found;
  });
  tile.click();
  const stale = t("en", "picksStale");
  await vi.waitFor(() => {
    if (!(mounted.textContent ?? "").includes(stale)) throw new Error("the refusal was not said");
  });

  const undo = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLButtonElement>('button[data-history="undo"]');
    if (found === null || found.disabled) throw new Error("undo was never offered");
    return found;
  });
  undo.click();

  await vi.waitFor(() => {
    if ((mounted.textContent ?? "").includes(stale)) throw new Error("the click's account outlived the press");
  });
});

/**
 * #440: a click held for a re-read is never sent once the student leaves the week it was made on, so
 * wherever they went says so — another screen or another Semester — until they act again.
 */
it.each([
  ["another screen", (mounted: HTMLElement) => link(mounted, "/other").click(), onOther],
  [
    "another Semester",
    (mounted: HTMLElement) => mounted.querySelector<HTMLButtonElement>('[data-semester="spring"]')!.click(),
    (mounted: HTMLElement) =>
      mounted.querySelector('[data-semester="spring"]')?.getAttribute("aria-current") === "true",
  ],
] as const)("says a held click was not saved when it is left for %s", async (_where, leave, arrived) => {
  serveCatalog = true;
  history.replaceState(null, "", "/");
  const mounted = await mount();
  await openCourse(mounted, "89-110");
  const tile = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLElement>(".day-column .tile:not(.is-unread)");
    if (found === null) throw new Error("the week was never read");
    return found;
  });

  let release = (): void => {};
  readHeld = new Promise((resolve) => (release = resolve));
  tile.click();
  await vi.waitFor(() => {
    if (!mounted.textContent?.includes(t("en", "picksStale"))) throw new Error("the click was never refused");
  });
  expect(mounted.textContent).not.toContain(t("en", "picksHeldLost"));
  mounted.querySelector<HTMLElement>(".day-column .tile")!.click();
  await vi.waitFor(() => {
    if (!mounted.textContent?.includes(t("en", "picksHeldForReread"))) throw new Error("the click was never held");
  });

  leave(mounted);
  await vi.waitFor(() => {
    if (!arrived(mounted)) throw new Error("never left");
    if (!mounted.querySelector('[role="status"]')?.textContent?.includes(t("en", "picksHeldLost"))) {
      throw new Error("the click was dropped without a word");
    }
  });
  release();
  readHeld = undefined;
  // time for a click sent on the read just released, which would come after it
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(sent.filter((request) => request.method === "POST").length).toBe(1);
});

/** #455: the wait is on what is shown when the step is answered, not on what was shown at the press. */
it("keeps undo off when an older read was drawn while the step was out, until the step's re-read", async () => {
  canUndo = true;
  undoLeft = true;
  let readLands = (_answer: object): void => {};
  const Rereading = ({ onRevision, stepRereads }: ScreenProps): React.JSX.Element => {
    readLands = (answer) => onRevision({ version: "v1", answer });
    useEffect(() => onRevision({ version: "v1", answer: {} }), [onRevision]);
    return <main data-step-rereads={stepRereads} />;
  };
  const mounted = await mount({ screens: [{ path: "/", label: "timetable", render: (props) => <Rereading {...props} /> }] });
  const undo = () => mounted.querySelector<HTMLButtonElement>('button[data-history="undo"]')!;
  await vi.waitFor(() => expect(undo().disabled).toBe(false));
  let release = (): void => {};
  stepHeld = new Promise((resolve) => (release = resolve));
  undo().click();
  await vi.waitFor(() => expect(undo().disabled).toBe(true));
  readLands({ asked: "before the step" });

  release();

  await vi.waitFor(() => expect(mounted.querySelector("[data-step-rereads='1']")).not.toBeNull());
  for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  expect(undo().disabled).toBe(true);
  readLands({ asked: "after it" });
  await vi.waitFor(() => expect(undo().disabled).toBe(false));
});
