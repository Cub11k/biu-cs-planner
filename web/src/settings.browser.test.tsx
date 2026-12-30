/// <reference types="@vitest/browser-playwright" />
/**
 * The student's language as they meet it (#115): chosen once, kept in the State File, and there
 * again on the next reload — which is the bug this ticket is named for.
 *
 * A browser, and `<App />` rather than the screen, because every part of the claim is outside what
 * `renderToStaticMarkup` can answer: an effect asks the API, an effect puts `lang` and `dir` on
 * `<html>`, and a reload is a second mount against the same fake server. The whole point is the
 * document, and jsdom has no cascade and no real mount (issue #45).
 *
 * **The baseline is asserted before every flip.** A test of a language switch is exactly the kind
 * that passes because the document already said `lang="en"` — so each one below starts by putting
 * the root back to `en`/`ltr` and saying so, and only then looks for Hebrew.
 *
 * The API is stood in for by a fake `fetch` that **keeps the preference**: a PATCH changes what the
 * next GET answers and moves the revision, exactly as the real routes do over a file. A fake that
 * answered the change and forgot it could not say anything about a reload, which is the criterion.
 *
 * Fixture data is invented: 89-110 is a real BIU course number, the name and the times are not,
 * and no crawled data is committed to this repo (ADR-0006).
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "./index.css";
import { App } from "./App.tsx";
import { Settings, type SettingsProps } from "./workspace/Settings.tsx";
import { t, type Language } from "./i18n/strings.ts";
import type { Offering } from "./timetable/catalog.ts";
import { openCourse } from "./timetable/driving.ts";

const ROOT = document.documentElement;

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
  ],
  exams: { known: false, sittings: [] },
};

let host: HTMLElement | undefined;
let root: Root | undefined;
const realFetch = globalThis.fetch;

/** The fake server's State File: the preferences, and the revision they are. */
let language: string | null;
let examSpacingDays: number;
let creditLoadLimit: number;
let version: number;
/** Whether there is a State File at all; `undefined` is what a first save is based on. */
let hasFile: boolean;
/** Warnings the settings are read with, as `core` would raise them. */
let warnings: { kind: string; field?: string }[];
/** The Picks the fake's State File holds, so a click on a Group is a real write. */
let picks: unknown[];
/** Makes the next change refuse with this reason, the way a 409 arrives. */
let refuseChange: { reason?: string; status?: number } | undefined;
/** Makes every read refuse: the State File is there and this build cannot read it. */
let refuseRead: string | undefined;
/**
 * Makes the next change answer with a body that is **not JSON**, at this status. Vite's proxy
 * answers an HTML 500 page for a server that is not running and hono answers a plain-text 404 for
 * a path only a newer bundle asks for, so this is the shape of both (#207).
 *
 * The State File is left exactly as it was, which is the honest fake: whether the change landed
 * is the thing nobody can establish, so no test may assert it either way.
 */
let unreadableChange: { status: number } | undefined;
/** The next change is made, and then answered `save-revision-unreadable` (#326, #344). */
let unconfirmedChange: boolean;
/** The same for every read, which is the other place the folded sentence was shown. */
let unreadableRead: { status: number } | undefined;
/** Holds the settings GET open, so a test can look at the switch before an answer exists. */
let settingsHeld: Promise<void> | undefined;
/** Holds the answer to a change back, once it is made. */
let changeHeld: Promise<void> | undefined;
/** While set, the folder is not a Workspace, until it is created (#483). */
let notWorkspace: boolean;
/** The Workspace's change count, which moving is how the page hears the folder changed. */
let changeCount: number;
/** Every request the fake was sent. */
let sent: Array<{ method: string; pathname: string; body: unknown }>;

function hold(): [Promise<void>, () => void] {
  let release = (): void => {};
  const promise = new Promise<void>((resolve) => {
    release = (): void => resolve();
  });
  return [promise, release];
}

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

/** An answer whose body is not JSON at all: Vite's HTML 500, hono's plain-text 404. */
const unreadable = (status: number): Response =>
  new Response("<!doctype html><h1>502 Bad Gateway</h1>", {
    status,
    headers: { "content-type": "text/html" },
  });

const conflict = (body: unknown, status = 409): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const settings = () => ({
  language,
  examSpacingDays,
  creditLoadLimit,
  version: hasFile ? `v${version}` : undefined,
  warnings,
});

/** A change, guarded on the revision as the real route is. */
function change(body: Record<string, unknown>): Response {
  if (unreadableChange !== undefined) {
    const { status } = unreadableChange;
    unreadableChange = undefined;
    return unreadable(status);
  }
  if (refuseChange !== undefined) {
    const { reason, status } = refuseChange;
    refuseChange = undefined;
    if (reason === undefined) return conflict({ error: "not-settings" }, status ?? 400);
    return conflict({ reason, warnings: [] }, status ?? 409);
  }
  if (body.basedOn !== (hasFile ? `v${version}` : undefined)) {
    return conflict({ reason: "state-file-changed", warnings: [] });
  }

  if (typeof body.language === "string") language = body.language;
  if (typeof body.examSpacingDays === "number") examSpacingDays = body.examSpacingDays;
  if (typeof body.creditLoadLimit === "number") creditLoadLimit = body.creditLoadLimit;
  hasFile = true;
  version += 1;
  if (unconfirmedChange) {
    // written, and the revision it wrote could not be read back, as the real route answers it
    unconfirmedChange = false;
    return conflict({ reason: "save-revision-unreadable", warnings: [] });
  }
  return json(settings());
}

beforeEach(() => {
  language = "en";
  examSpacingDays = 3;
  creditLoadLimit = 24;
  version = 1;
  hasFile = true;
  warnings = [];
  picks = [];
  refuseChange = undefined;
  refuseRead = undefined;
  unreadableChange = undefined;
  unconfirmedChange = false;
  unreadableRead = undefined;
  settingsHeld = undefined;
  changeHeld = undefined;
  changeCount = 0;
  notWorkspace = false;
  sent = [];
  // The baseline every assertion below is measured against. A student's browser may open on
  // anything, and a test that did not set this could pass with the flip never happening.
  ROOT.lang = "en";
  ROOT.dir = "ltr";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const { pathname } = new URL(url, location.href);
    if (!pathname.startsWith("/api/")) return realFetch(input as RequestInfo, init);

    const method = init?.method ?? "GET";
    const body: unknown =
      typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    sent.push({ method, pathname, body });

    if (pathname === "/api/settings") {
      if (method === "PATCH") {
        const answer = change((body ?? {}) as Record<string, unknown>);
        if (changeHeld !== undefined) await changeHeld;
        return answer;
      }
      if (settingsHeld !== undefined) await settingsHeld;
      if (unreadableRead !== undefined) return unreadable(unreadableRead.status);
      if (refuseRead !== undefined) return conflict({ reason: refuseRead, warnings: [] });
      return json(settings());
    }
    if (pathname === "/api/workspace/changes") return json({ changeCount });
    if (pathname === "/api/workspace") {
      if (method === "POST") notWorkspace = false;
      const missing = notWorkspace ? ["catalogs", "requirements", "backups"] : [];
      return json({ ready: !notWorkspace, missing, notAFolder: [], created: [] });
    }
    if (pathname === "/api/history") return json({ canUndo: false, canRedo: false });
    if (pathname.startsWith("/api/timetable")) {
      // A Pick is a write like any other, so it moves the revision — which is the whole point of
      // the reverse-direction test below: the header's language switch is holding the old one.
      if (method === "POST") {
        const { basedOn, ...pick } = (body ?? {}) as Record<string, unknown>;
        if (basedOn !== `v${version}`) {
          return conflict({ reason: "state-file-changed", warnings: [] });
        }
        picks = [...picks, pick];
        version += 1;
      }
      return json({ variantName: "A", picks, clashes: [], version: `v${version}`, warnings: [] });
    }
    return json({ offerings: [OFFERING] });
  }) as typeof fetch;
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  ROOT.lang = "en";
  ROOT.dir = "ltr";
  globalThis.fetch = realFetch;
  // the browser's own `languages` getter back, from the prototype
  Reflect.deleteProperty(navigator, "languages");
});

/** Makes this browser prefer these languages, as a Hebrew speaker's would (#173). */
function browserPrefers(languages: string[]): void {
  Object.defineProperty(navigator, "languages", { configurable: true, get: () => languages });
}

/** Mounts the app, as a page load does. Called twice by the reload test. */
function mount(): HTMLElement {
  if (host === undefined) {
    host = document.createElement("div");
    document.body.append(host);
  }
  root?.unmount();
  root = createRoot(host);
  root.render(<App />);
  return host;
}

/** The language not shown, as the open menu offers it: found by an attribute rather than by its wording. */
function switchFor(mounted: HTMLElement): HTMLButtonElement {
  const found = mounted.querySelector<HTMLButtonElement>('button[data-language][aria-pressed="false"]');
  if (found === null) throw new Error("the menu is not open on the languages");
  return found;
}

/** Opens the menu the languages are in, once the page has drawn it. */
async function openMenu(mounted: HTMLElement): Promise<void> {
  await vi.waitFor(() => {
    const menu = mounted.querySelector<HTMLButtonElement>("button[data-menu]");
    if (menu?.getAttribute("aria-expanded") === "false") menu.click();
    switchFor(mounted);
  });
}

/** Everything the live region is saying, which is where every account of a change appears. */
const said = (mounted: HTMLElement): string =>
  [...mounted.querySelectorAll("[role=status]")].map((node) => node.textContent ?? "").join(" ");

/**
 * Waits until the switch can be used, which is when the settings have been read. Not named
 * `readSettings` — that is the `app` use case, and a helper that waits is not one that reads.
 */
async function settingsReady(mounted: HTMLElement): Promise<void> {
  await openMenu(mounted);
  await vi.waitFor(() => {
    if (switchFor(mounted).disabled) throw new Error("the settings have not been read yet");
  });
}

const settingsAsked = (): number =>
  sent.filter((request) => request.pathname === "/api/settings" && request.method === "GET").length;

const changesSent = (): unknown[] =>
  sent
    .filter((request) => request.pathname === "/api/settings" && request.method === "PATCH")
    .map((request) => request.body);

/**
 * The first half of the ticket: the language in the file is the language on screen, and the whole
 * document follows it. A student's saved Hebrew has to survive a page that starts in English.
 */
it("opens in the language the State File holds, flipping a document that was English", async () => {
  language = "he";
  // the baseline, said out loud: without this the assertion below could pass unflipped
  expect([ROOT.lang, ROOT.dir]).toEqual(["en", "ltr"]);

  const mounted = mount();

  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
  });
  // and the strings followed, not only the attributes
  expect(mounted.textContent).toContain(t("he", "timetable"));
  expect(mounted.textContent).not.toContain(t("en", "timetable"));
});

/**
 * **The criterion this ticket is named for.** Choose Hebrew, then load the page again: the same
 * fake server, a second mount, and no click. Before #115 this was the failure — the language was a
 * `useState` in `App`, so the reload was English again.
 */
it("keeps a language across a reload, which is the whole of what #115 is about", async () => {
  const first = mount();
  await settingsReady(first);
  expect([ROOT.lang, ROOT.dir]).toEqual(["en", "ltr"]);

  switchFor(first).click();

  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
  });

  // a reload: the page is thrown away and built again, and nothing of its memory survives
  root?.unmount();
  root = undefined;
  ROOT.lang = "en";
  ROOT.dir = "ltr";
  const second = mount();

  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
  });
  expect(second.textContent).toContain(t("he", "timetable"));
  // and the second page sent no change of its own: it read one
  expect(changesSent()).toHaveLength(1);
});

/**
 * A change to a preference is a change to the State File, so it carries the revision the page was
 * showing (`docs/design.md`, "External edits") and names only the preference it changes — a body
 * carrying both would reset the Exam spacing every time a student switched language.
 */
it("sends the change on the revision it read, naming only the language", async () => {
  const mounted = mount();
  await settingsReady(mounted);

  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect(changesSent()).toEqual([{ language: "he", basedOn: "v1" }]);
  });
});

/**
 * **A preference change can fail**, and this is the screen's answer for it.
 *
 * The sentence is asserted to be `settingsStale` and asserted **not** to be `picksStale`. That is
 * not belt and braces: `picksStale` is an account of a click on a Group, #111 is the ticket about
 * showing a claim the page cannot make, and reusing that wording here is the specific mistake this
 * ticket says not to repeat.
 */
it("says something true when the change is refused, and not the Pick's sentence", async () => {
  const mounted = mount();
  await settingsReady(mounted);
  refuseChange = { reason: "state-file-changed" };

  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect(said(mounted)).toContain(t("en", "settingsStale"));
  });
  expect(said(mounted)).not.toContain(t("en", "picksStale"));
  // and the language did not change, because the change did not happen
  expect([ROOT.lang, ROOT.dir]).toEqual(["en", "ltr"]);
  expect(switchFor(mounted).textContent).toBe(t("en", "languageHebrew"));
});

/**
 * A refusal whose remedy is a fresher revision makes the page read again, so the next press is not
 * sent on a revision the file has already moved past.
 */
it("reads the settings again after a refusal about the file having changed", async () => {
  const mounted = mount();
  await settingsReady(mounted);
  const before = settingsAsked();
  refuseChange = { reason: "state-file-changed" };

  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect(settingsAsked()).toBeGreaterThan(before);
  });
});

/**
 * The Warning `core` has raised since the schema was written, reaching a student at last. Naming
 * the field, because "one of your preferences" leaves them nothing to go and look at.
 */
it("says which preference could not be read", async () => {
  warnings = [{ kind: "settings-unreadable", field: "examSpacingDays" }];

  const mounted = mount();

  await vi.waitFor(() => {
    expect(said(mounted)).toContain(
      t("en", "settingsUnreadableNamed", { setting: t("en", "settingExamSpacing") }),
    );
  });
});

/** A field this build has no word for falls back to the sentence that names none. */
it("says a preference could not be read without naming a field it has no word for", async () => {
  warnings = [{ kind: "settings-unreadable", field: "somethingNewer" }];

  const mounted = mount();

  await vi.waitFor(() => {
    expect(said(mounted)).toContain(t("en", "settingsUnreadable"));
  });
  expect(said(mounted)).not.toContain("somethingNewer");
});

/**
 * No press before the settings have been read.
 *
 * Structural rather than careful: a change carries the revision it was based on, and `undefined`
 * there is the claim that there is no State File — so a page that had not read one would send a
 * change that fails closed and then tell the student their page was stale about something they had
 * no part in. That is #111, from the other side.
 */
it("offers no switch until the settings have been read", async () => {
  const [held, release] = hold();
  settingsHeld = held;

  const mounted = mount();
  await openMenu(mounted);

  await vi.waitFor(() => {
    expect(switchFor(mounted).disabled).toBe(true);
  });
  // and nothing was sent by the disabled control
  switchFor(mounted).click();
  expect(changesSent()).toEqual([]);

  release();
  await settingsReady(mounted);
  expect(switchFor(mounted).disabled).toBe(false);
});

/** Both languages' strings come from the translation files, which is what the switch says. */
it.each(["en", "he"] as const)("says the other language's name in %s", async (from: Language) => {
  language = from;

  const mounted = mount();

  await settingsReady(mounted);
  expect(switchFor(mounted).textContent).toBe(t(from, from === "en" ? "languageHebrew" : "languageEnglish"));
});

/**
 * A page that never had the student's preferences at all, which is the other way a preference can
 * fail to reach them. The switch is disabled — there is no revision to change anything on — and
 * without a sentence the app would simply be in English, for a Hebrew student, saying nothing about
 * either. A control that cannot be used and explains nothing is #111's failure in a new place.
 */
it("says the preferences could not be read, rather than showing defaults in silence", async () => {
  refuseRead = "state-file-unreadable";

  const mounted = mount();
  await openMenu(mounted);

  await vi.waitFor(() => {
    expect(said(mounted)).toContain(t("en", "settingsUnread"));
  });
  expect(switchFor(mounted).disabled).toBe(true);
  expect([ROOT.lang, ROOT.dir]).toEqual(["en", "ltr"]);
});

/**
 * …and it stops saying so once a read succeeds, **in the same page**.
 *
 * This used to remount, which could not fail for the reason the title named: a fresh mount has said
 * nothing yet, so the assertion passed whether or not anything retired the sentence. The folder
 * coming back is the Workspace change count moving, which is the one pipe the page has for news
 * about the disk — so the wait is the real poll interval (`DEFAULT_EVERY_MS` in `./changes.ts`).
 */
it("stops saying the preferences are unread once a read succeeds, without a reload", async () => {
  refuseRead = "state-file-unreadable";
  const mounted = mount();
  await vi.waitFor(() => {
    expect(said(mounted)).toContain(t("en", "settingsUnread"));
  });

  // the folder comes back — an unmounted drive, a file put back — and the watcher's count moves
  refuseRead = undefined;
  language = "he";
  changeCount = 1;

  await vi.waitFor(
    () => {
      expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
      expect(said(mounted)).not.toContain(t("he", "settingsUnread"));
      expect(said(mounted)).not.toContain(t("en", "settingsUnread"));
    },
    { timeout: 8000, interval: 100 },
  );
});

/**
 * A read refused **after** a successful one says something different, and the difference matters: a
 * student reading Hebrew whose file was corrupted a moment ago is not looking at defaults, and
 * `settingsUnread` would tell them they are.
 */
it("says the last version was kept when a later read is refused, not that defaults are shown", async () => {
  language = "he";
  const mounted = mount();
  await settingsReady(mounted);
  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
  });

  // an editor corrupts the file under the page, and the count moves
  refuseRead = "state-file-unreadable";
  changeCount = 1;

  await vi.waitFor(
    () => {
      expect(said(mounted)).toContain(t("he", "settingsUnreread"));
    },
    { timeout: 8000, interval: 100 },
  );
  // and it does not claim defaults are on screen, because Hebrew still is
  expect(said(mounted)).not.toContain(t("he", "settingsUnread"));
  expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
});

/**
 * A refusal the route named no reason for — a 400 on a body this client does not send. The floor:
 * nothing happened, and no cause is named, because naming one of the four would be wrong in the
 * other three (finding 7 of #160's review: this arm and its sentence were rendered by no test).
 */
it("says nothing changed for a refusal that names no reason", async () => {
  const mounted = mount();
  await settingsReady(mounted);
  refuseChange = {};

  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect(said(mounted)).toContain(t("en", "settingsNotDone"));
  });
  expect([ROOT.lang, ROOT.dir]).toEqual(["en", "ltr"]);
});

/**
 * **#207's defect, as a student meets it.** An answer the page could not read was folded into
 * `settingsNotDone` — "Your preference was not changed." — and that arm is reached from the
 * **served** arm, so an unparseable 200 to a `PATCH` may perfectly well have written. The
 * sentence asserted the opposite, about a student's own data, in exactly the case where nobody
 * knows. It is the same defect #197's two reviewers found in the Picks pane.
 *
 * A 200, deliberately: a 500 would be a case where it is at least plausible that nothing landed.
 */
it("says something true when a change is answered with a body it cannot read", async () => {
  const mounted = mount();
  await settingsReady(mounted);
  unreadableChange = { status: 200 };

  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect(said(mounted)).toContain(t("en", "settingsAnswerUnreadable"));
  });
  // …and not the sentence that claims the file, which is the whole of this ticket
  expect(said(mounted)).not.toContain(t("en", "settingsNotDone"));
  expect(said(mounted)).not.toContain(t("en", "settingsStale"));
  expect(said(mounted)).not.toContain(t("en", "settingsFileUnreadable"));
  // and the language on screen is unchanged, because nothing readable said it had changed
  expect([ROOT.lang, ROOT.dir]).toEqual(["en", "ltr"]);
});

/**
 * The second half of the first criterion: a refusal the route **named** keeps `settingsNotDone`,
 * which is true of it — this ticket is "stop one sentence doing two jobs", not "retire it".
 */
it("keeps the old sentence for a refusal the route named no reason for", async () => {
  const mounted = mount();
  await settingsReady(mounted);
  refuseChange = {};

  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect(said(mounted)).toContain(t("en", "settingsNotDone"));
  });
  expect(said(mounted)).not.toContain(t("en", "settingsAnswerUnreadable"));
});

/**
 * …and the read half, which was folded the same way: `settingsUnread` and `settingsUnreread` both
 * say the saved preferences could not be read, and nothing in an unparseable body says they were
 * reached at all. Asserted on a page that has **never** held them, where `settingsUnread` would
 * at least be right about the defaults on screen and is still wrong about the cause.
 */
it("says something true when the preferences are answered with a body it cannot read", async () => {
  unreadableRead = { status: 500 };

  const mounted = mount();
  await openMenu(mounted);

  await vi.waitFor(() => {
    expect(said(mounted)).toContain(t("en", "settingsReadAnswerUnreadable"));
  });
  expect(said(mounted)).not.toContain(t("en", "settingsUnread"));
  expect(said(mounted)).not.toContain(t("en", "settingsUnreread"));
  // the switch is still held shut, because there is no revision to change anything on
  expect(switchFor(mounted).disabled).toBe(true);
});

/**
 * The same sentence on a page that **had** read them, which is where `settingsUnreread` used to
 * be shown. The two existing sentences split on whether this page ever held the preferences; this
 * one does not, because what it is about is the answer and not the page.
 */
it("says the same thing about an unreadable read on a page that had the preferences", async () => {
  language = "he";
  const mounted = mount();
  await settingsReady(mounted);
  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
  });

  // the server goes away behind the dev proxy, and the watcher's count moves
  unreadableRead = { status: 500 };
  changeCount = 1;

  await vi.waitFor(
    () => {
      expect(said(mounted)).toContain(t("he", "settingsReadAnswerUnreadable"));
    },
    { timeout: 8000, interval: 100 },
  );
  expect(said(mounted)).not.toContain(t("he", "settingsUnreread"));
  expect(said(mounted)).not.toContain(t("he", "settingsUnread"));
  // Hebrew is still on screen, so nothing claimed defaults were
  expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
});

/**
 * **It reads the preferences again rather than keeping a revision that may be spent.** The arm is
 * reached from the served arm, so the `PATCH` may have written — and a page that went on holding
 * `known.version` would have the next switch refused `state-file-changed` and tell the student
 * their page was stale about a change they had already been told nothing was known about.
 *
 * This is the same "go and look" `TimetableScreen.takeStep` does for a step it could not read.
 * What it deliberately does **not** do is move `writes`, which means *this page saved a change*
 * and is exactly what is not known; the screen's own revision is left to the Workspace poll.
 */
it("reads the preferences again after a change it could not read the answer to", async () => {
  const mounted = mount();
  await settingsReady(mounted);
  const before = settingsAsked();
  unreadableChange = { status: 200 };

  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect(said(mounted)).toContain(t("en", "settingsAnswerUnreadable"));
    expect(settingsAsked()).toBeGreaterThan(before);
  });
  // …and the switch is offered again, because the sentence asks nothing of the student: a control
  // held shut over an account that gives them no next step is #111's failure
  await vi.waitFor(() => {
    expect(switchFor(mounted).disabled).toBe(false);
  });
});

/**
 * #344: a change whose save was made and whose revision could not be read may have landed (#326),
 * so the switch reads the preferences again, as the Timetable does, rather than keeping a language
 * and a revision that may both be spent. The fake lands the change, so the document turning Hebrew
 * is the re-read's doing and the visible change this waits on.
 */
it("reads the preferences again after a change that may have been saved", async () => {
  const mounted = mount();
  await settingsReady(mounted);
  unconfirmedChange = true;

  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
  });
  // said in the language the re-read brought, since that is the language now on screen
  expect(said(mounted)).toContain(t("he", "saveUnconfirmed"));
  // and the switch is offered again, on the revision the re-read brought
  await settingsReady(mounted);
  switchFor(mounted).click();
  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["en", "ltr"]);
  });
  expect(changesSent().at(-1)).toMatchObject({ basedOn: "v2" });
});

/** In Hebrew too, because a sentence in one language is half a sentence (`CLAUDE.md`). */
it("says a change it could not read about in Hebrew as well", async () => {
  language = "he";
  const mounted = mount();
  await settingsReady(mounted);
  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
  });
  unreadableChange = { status: 200 };

  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect(said(mounted)).toContain(t("he", "settingsAnswerUnreadable"));
  });
  expect(said(mounted)).not.toContain(t("en", "settingsAnswerUnreadable"));
});

/**
 * **The switch is not offered again until the re-read has landed.** `settingsStale` tells the
 * student the page has re-read and to try again; until #160's review found it, `saving` was already
 * false when that sentence appeared, so following it before the re-read landed sent the same spent
 * revision and produced the same sentence.
 */
it("does not offer the switch again until the re-read a refusal asked for has landed", async () => {
  const mounted = mount();
  await settingsReady(mounted);
  // Held *before* the click, which is the whole point: the re-read the refusal asks for is the
  // thing the next press has to wait for, so a hold set afterwards would have let it land first.
  const [held, release] = hold();
  settingsHeld = held;
  refuseChange = { reason: "state-file-changed" };

  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect(said(mounted)).toContain(t("en", "settingsStale"));
  });
  // the sentence says the page has re-read and to try again; until it has, there is nothing to try
  expect(switchFor(mounted).disabled).toBe(true);

  settingsHeld = undefined;
  release();
  await settingsReady(mounted);
  expect(switchFor(mounted).disabled).toBe(false);
});

/**
 * **A preference change and a Pick are two writers on one page**, and each holds the revision it
 * read. Before #160's review the screen learned a settings write only from the 2-second poll, so a
 * language switch followed by a click on a Group was refused `state-file-changed` — and the student
 * read "your click was not saved" for a staleness their own switch had caused.
 *
 * Asserted as the revision the screen sends: after a change, the next Timetable read carries the
 * revision the change wrote, without the change count having moved.
 */
it("re-reads the week at once after a preference change, so the next click is not refused", async () => {
  const mounted = mount();
  await settingsReady(mounted);
  const readsBefore = sent.filter((r) => r.pathname.startsWith("/api/timetable")).length;

  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
  });
  // the poll has not moved — `changeCount` is still 0 — so a re-read here is the page's own doing
  await vi.waitFor(() => {
    expect(
      sent.filter((r) => r.pathname.startsWith("/api/timetable")).length,
    ).toBeGreaterThan(readsBefore);
  });
  expect(changeCount).toBe(0);
});

/**
 * …and the same fix pointing the other way. **A Pick moves the revision the header is holding**, so
 * without `onEdited` a student who picked a Group and then used the language switch inside the poll
 * interval was refused `state-file-changed` — told their page was showing an older version because
 * of a click they had just made themselves.
 *
 * Driven through a real click on a real tile, because the claim is that the two writers on this page
 * stay in step and a spy on the callback would only say the wiring exists.
 */
it("re-reads the preferences at once after a Pick, so the next language switch is not refused", async () => {
  const mounted = mount();
  await settingsReady(mounted);

  // choose the fixture's Course, which puts its Group on the week
  await openCourse(mounted, OFFERING.courseNumber);
  const tile = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLElement>(".day-column .tile");
    if (found === null) throw new Error("choosing the Course put no Meeting on the week");
    return found;
  });

  tile.click();

  // the Pick landed and moved the revision
  await vi.waitFor(() => {
    expect(picks).toHaveLength(1);
  });
  expect(version).toBe(2);

  // …and the switch still works, on the revision the Pick wrote, with the poll never having moved
  await settingsReady(mounted);
  switchFor(mounted).click();

  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
  });
  expect(changesSent()).toEqual([{ language: "he", basedOn: "v2" }]);
  expect(changeCount).toBe(0);
});

/**
 * #173's ruling, the half a student sees: a State File that says nobody chose a language opens in
 * the browser's, with no click — and the guess is shown, never written. A guess the page saved
 * would be indistinguishable from a choice on the next device, which is the one thing it must
 * never look like (ADR-0014).
 */
it("opens in the browser's language when nobody chose one, and writes nothing", async () => {
  language = null;
  browserPrefers(["he-IL", "en-US"]);
  expect([ROOT.lang, ROOT.dir]).toEqual(["en", "ltr"]);

  const mounted = mount();
  await settingsReady(mounted);

  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
  });
  expect(mounted.textContent).toContain(t("he", "timetable"));
  expect(changesSent()).toEqual([]);
  expect(language).toBeNull();
});

/** An explicit choice always wins over the guess, including a choice of English. */
it("opens in the language the student chose, whatever the browser prefers", async () => {
  language = "en";
  browserPrefers(["he-IL"]);

  const mounted = mount();
  await settingsReady(mounted);

  expect([ROOT.lang, ROOT.dir]).toEqual(["en", "ltr"]);
  expect(mounted.textContent).toContain(t("en", "timetable"));
});

/** A choice made while the guess is on screen is what gets stored, and from then on it wins. */
it("stores the choice a student makes over a guess, and keeps it across a reload", async () => {
  language = null;
  browserPrefers(["he-IL"]);
  const first = mount();
  await settingsReady(first);
  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["he", "rtl"]);
  });

  switchFor(first).click();

  await vi.waitFor(() => {
    expect([ROOT.lang, ROOT.dir]).toEqual(["en", "ltr"]);
  });
  expect(changesSent()).toEqual([{ language: "en", basedOn: "v1" }]);

  root?.unmount();
  root = undefined;
  const second = mount();
  await settingsReady(second);

  expect([ROOT.lang, ROOT.dir]).toEqual(["en", "ltr"]);
  expect(changesSent()).toHaveLength(1);
});

/** A folder just made a Workspace is asked about again, so the other screens open without a reload (#483). */
it("asks for the set up on every screen until the folder is a Workspace, then shows them", async () => {
  notWorkspace = true;
  const mounted = mount();
  const setUp = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLAnchorElement>("[data-set-up] a");
    if (found === null) throw new Error("the page does not ask for the set up");
    return found;
  });
  try {
    setUp.click();
    await vi.waitFor(() => mounted.querySelector<HTMLButtonElement>("button[data-workspace-create]")!.click());
    await vi.waitFor(() => expect(mounted.querySelector("[data-workspace-created]")).not.toBeNull());
    mounted.querySelector<HTMLAnchorElement>('nav a[data-screen="/"]')!.click();

    await vi.waitFor(() => expect(mounted.querySelector('nav a[data-screen="/"]')!.getAttribute("aria-current")).toBe("page"));
    await vi.waitFor(() => expect(mounted.querySelector("[data-set-up], [data-not-ready]")).toBeNull());
  } finally {
    history.replaceState(null, "", "/");
  }
});

/** The two fields of "Settings" on "Files and backups" (#542), found by their labels, once the settings are read. */
async function openFields(chosen: Language = "en"): Promise<{ mounted: HTMLElement; spacing: HTMLInputElement; limit: HTMLInputElement }> {
  language = chosen;
  history.replaceState(null, "", "/workspace");
  const mounted = mount();
  return vi.waitFor(() => {
    const field = (label: "settingsSpacing" | "settingsCreditLimit") =>
      page.getByRole("textbox", { name: t(chosen, label), exact: true }).element() as HTMLInputElement;
    const found = { mounted, spacing: field("settingsSpacing"), limit: field("settingsCreditLimit") };
    if (found.spacing.value === "") throw new Error("the settings have not been read yet");
    return found;
  });
}

afterEach(async () => {
  history.replaceState(null, "", "/");
  await page.viewport(1920, 900);
});

it.each(["en", "he"] as const)("shows the numbers the file holds, and saves each once Enter or leaving its field confirms it, in %s at 390 px (#542)", async (chosen) => {
  await page.viewport(390, 844);
  const { spacing, limit } = await openFields(chosen);
  expect([spacing.value, limit.value]).toEqual(["3", "24"]);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);

  await userEvent.fill(spacing, "0");
  expect(changesSent()).toEqual([]);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(examSpacingDays).toBe(0));
  // Enter leaves the student in the field
  expect(document.activeElement).toBe(spacing);

  await userEvent.fill(limit, "18");
  await userEvent.tab();
  await vi.waitFor(() => expect(creditLoadLimit).toBe(18));
  expect(changesSent()).toEqual([
    { examSpacingDays: 0, basedOn: "v1" },
    { creditLoadLimit: 18, basedOn: "v2" },
  ]);
  await vi.waitFor(() => expect([spacing.value, limit.value]).toEqual(["0", "18"]));

  // what the file holds already is no change
  await userEvent.fill(limit, "18 ");
  await userEvent.tab();
  await vi.waitFor(() => expect(limit.value).toBe("18"));
  expect(changesSent()).toHaveLength(2);
});

it.each(["-1", "2.5", "", "three", "99999999999999999999"])("says beside its field that “%s” is no such number, keeps it, and sends nothing (#542)", async (typed) => {
  const { mounted, spacing } = await openFields();
  await userEvent.fill(spacing, typed);
  expect(mounted.querySelector("[data-setting-refused]")).toBeNull();
  await userEvent.tab();

  const refused = await vi.waitFor(() => {
    const found = mounted.querySelector("[data-setting-refused]");
    if (found === null) throw new Error("nothing was said");
    return found;
  });
  expect(refused.textContent).toBe(t("en", "settingsNotACount"));
  expect(spacing.getAttribute("aria-describedby")!.split(" ")).toContain(refused.id);
  expect(spacing.getAttribute("aria-invalid")).toBe("true");
  expect(spacing.value).toBe(typed);
  expect(changesSent()).toEqual([]);

  await userEvent.fill(spacing, "5");
  expect(mounted.querySelector("[data-setting-refused]")).toBeNull();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(examSpacingDays).toBe(5));
});

it("sends a second number once the first one's save is answered, and not on its spent revision (#542)", async () => {
  const [held, release] = hold();
  changeHeld = held;
  const { spacing, limit } = await openFields();
  await userEvent.fill(spacing, "7");
  await userEvent.tab();
  await vi.waitFor(() => expect(changesSent()).toHaveLength(1));
  await userEvent.fill(limit, "30");
  await userEvent.keyboard("{Enter}");
  expect(spacing.value).toBe("7");
  expect(limit.value).toBe("30");
  expect(changesSent()).toHaveLength(1);

  release();

  await vi.waitFor(() => expect(creditLoadLimit).toBe(30));
  expect(changesSent()).toEqual([
    { examSpacingDays: 7, basedOn: "v1" },
    { creditLoadLimit: 30, basedOn: "v2" },
  ]);
});

it("sends two numbers confirmed during one save one after the other (#542)", async () => {
  const [held, release] = hold();
  changeHeld = held;
  const { spacing, limit } = await openFields();
  await userEvent.fill(spacing, "7");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(changesSent()).toHaveLength(1));
  await userEvent.fill(limit, "30");
  await userEvent.keyboard("{Enter}");
  await userEvent.fill(spacing, "8");
  await userEvent.keyboard("{Enter}");
  release();

  await vi.waitFor(() => expect([examSpacingDays, creditLoadLimit]).toEqual([8, 30]));
  expect(changesSent()).toMatchObject([{ basedOn: "v1" }, { basedOn: "v2" }, { basedOn: "v3" }]);
  await vi.waitFor(() => expect([spacing.value, limit.value]).toEqual(["8", "30"]));
});

it("keeps what is typed in either field as a save is answered, and sends it once confirmed (#542)", async () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const mounted = host;
  // busy from the send on, as `useSettings` is
  const onChange = vi.fn(() => draw(3, undefined));
  /** The settings, with a line beside them that moves with the answer. */
  const draw = (examSpacingDays: number, choose: SettingsProps["onChange"]): void =>
    root!.render(
      <>
        <p>{examSpacingDays}</p>
        <Settings language="en" held={{ examSpacingDays, creditLoadLimit: 24 }} onChange={choose} notSaved={false} />
      </>,
    );
  draw(3, onChange);
  const [spacing, limit] = await vi.waitFor(() => {
    const found = [...mounted.querySelectorAll<HTMLInputElement>("[data-setting]")];
    if (found.length < 2) throw new Error("not drawn yet");
    return found as [HTMLInputElement, HTMLInputElement];
  });
  await userEvent.fill(spacing, "7");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith({ examSpacingDays: 7 }));
  expect(spacing.value).toBe("7");

  // typed once the answer is drawn and before React has run its effects, which is when an observer hears of it
  const typed = new Promise<void>((done) => {
    new MutationObserver((_, observer) => {
      observer.disconnect();
      for (const [field, text] of [[spacing, "8"], [limit, "30"]] as const) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, text);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
      done();
    }).observe(mounted.querySelector("p")!, { characterData: true, subtree: true });
  });
  draw(7, onChange);
  await typed;
  await new Promise((resolve) => setTimeout(resolve));
  await vi.waitFor(() => expect([spacing.value, limit.value]).toEqual(["8", "30"]));

  // which leaves the other field
  limit.focus();
  await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ examSpacingDays: 8 }));
});

it("gives up a number that waited for a save that failed, so that what is said of it stays (#542)", async () => {
  const [held, release] = hold();
  changeHeld = held;
  const { mounted, spacing, limit } = await openFields();
  refuseChange = { reason: "backup-refused" };
  await userEvent.fill(spacing, "7");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(changesSent()).toHaveLength(1));
  refuseChange = undefined;
  await userEvent.fill(limit, "30");
  await userEvent.keyboard("{Enter}");
  release();

  await vi.waitFor(() => expect([spacing.value, limit.value]).toEqual(["3", "24"]));
  expect(said(mounted)).toContain(t("en", "settingsBackupRefused"));
  expect(changesSent()).toHaveLength(1);

  // and confirmed again it is sent
  await userEvent.fill(limit, "30");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(creditLoadLimit).toBe(30));
});

it("says a number that was not saved as the other preferences are said, and shows the one the file holds (#542)", async () => {
  const { mounted, spacing } = await openFields();
  refuseChange = { reason: "backup-refused" };
  await userEvent.fill(spacing, "9");
  await userEvent.keyboard("{Enter}");

  await vi.waitFor(() => expect(said(mounted)).toContain(t("en", "settingsBackupRefused")));
  await vi.waitFor(() => expect(spacing.value).toBe("3"));
});

it.each([
  ["refused", (): void => void (refuseRead = "state-file-unreadable"), "settingsUnread"],
  ["not readable", (): void => void (unreadableRead = { status: 200 }), "settingsReadAnswerUnreadable"],
] as const)("shows no number while the answer with the settings is %s (#542, #184)", async (_, arrange, sentence) => {
  arrange();
  history.replaceState(null, "", "/workspace");
  const mounted = mount();
  await vi.waitFor(() => expect(said(mounted)).toContain(t("en", sentence)));

  const fields = [...mounted.querySelectorAll<HTMLInputElement>("[data-setting]")];
  expect(fields.map(({ value, disabled }) => [value, disabled])).toEqual([["", true], ["", true]]);
});

it("takes the numbers away when a later answer cannot be read (#542, #184)", async () => {
  const { mounted, spacing } = await openFields();
  unreadableRead = { status: 200 };
  changeCount += 1;
  await vi.waitFor(() => expect(said(mounted)).toContain(t("en", "settingsReadAnswerUnreadable")), 5000);
  expect([spacing.value, spacing.disabled]).toEqual(["", true]);
});
