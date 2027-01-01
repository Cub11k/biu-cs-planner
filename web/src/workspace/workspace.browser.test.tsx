/// <reference types="@vitest/browser-playwright" />
/**
 * The Workspace screen as a student meets it (#238): the backups listed, one restored and undone,
 * every refusal a restore can answer with said as a restore's, a backups folder that cannot be read,
 * a folder that is not a Workspace yet, created or refused, and a Catalog and a Requirements File
 * imported (#460, #461). A browser, because what is under test is a click, a request and a re-render.
 *
 * The API is a fake `fetch` that keeps the snapshots and the revision, the way `server/src/api.ts`
 * does: a restore is a save, so it moves the revision and takes a snapshot of what it replaced.
 */
import type { ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import "../index.css";
import { AppShell } from "../AppShell.tsx";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import type { SettingsWarning } from "../settings.ts";
import { nameSaid } from "./importSaid.ts";
import { WORKSPACE_SCREEN } from "./WorkspaceScreen.tsx";

const realFetch = globalThis.fetch;
let host: HTMLElement | undefined;
let root: Root | undefined;

let sent: Array<{ method: string; pathname: string; body: Record<string, unknown> | undefined }>;
let snapshots: number[];
let version: number;
let canUndo: boolean;
let status: { ready: boolean; missing: string[]; notAFolder?: string[] };
/** The reason the next restore is refused with, rather than made. */
let refuseRestore: string | undefined;
/** The reason the listing is refused with while set, and whether it is the State File's. */
let refuseList: string | undefined;
let refuseListOf: "backups" | "state-file";
/** The State File cannot be read (#412): settings refuse it, a restore replaces it. */
let fileUnreadable: boolean;
/** What the next restore is served as, when it is not a plain restore that moved the file. */
let restoreServed: Record<string, unknown> | undefined;
/** The reasons the next creates are refused with, one per create. */
let refuseCreates: string[];
let catalogYears: number[];
let requirementsFiles: Array<{ name: string; status: string; [more: string]: unknown }>;
let requirementsUnreachable: boolean;
/** What the next import, or preview of one, answers instead of being made. */
let importAnswer: Response | undefined;
/** Holds the answer to a preview of this year back until it settles. */
let holdPreview: { year: number; until: Promise<void> } | undefined;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  sent = [];
  snapshots = [2_000_000_000_000, 1_900_000_000_000];
  version = 1;
  canUndo = false;
  status = { ready: true, missing: [] };
  refuseRestore = undefined;
  refuseList = undefined;
  refuseListOf = "backups";
  fileUnreadable = false;
  refuseCreates = [];
  restoreServed = undefined;
  catalogYears = [];
  requirementsFiles = [];
  requirementsUnreachable = false;
  importAnswer = undefined;
  holdPreview = undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const { pathname } = new URL(url, location.href);
    if (!pathname.startsWith("/api/")) return realFetch(input as RequestInfo, init);
    const method = (input instanceof Request ? input.method : init?.method) ?? "GET";
    const text = input instanceof Request ? await input.clone().text() : init?.body;
    const body = typeof text === "string" && text !== "" ? (JSON.parse(text) as Record<string, unknown>) : undefined;
    sent.push({ method, pathname, body });

    if (pathname === "/api/history") return json({ canUndo, canRedo: false });
    if (pathname === "/api/history/undo") {
      canUndo = false;
      version += 1;
      return json({ label: "restore-backup", at: 1, version: `v${version}`, canUndo: false, canRedo: true, warnings: [] });
    }
    if (pathname === "/api/settings") {
      if (fileUnreadable) return json({ reason: "state-file-unreadable", warnings: [{ kind: "file-unreadable" }] }, 409);
      return json({ settings: {}, version: `v${version}`, warnings: [] });
    }
    if (pathname === "/api/workspace" && method === "GET") return json(status);
    if (pathname === "/api/workspace") {
      const reason = refuseCreates.shift();
      if (reason !== undefined) return json({ reason }, 409);
      status = { ready: true, missing: [] };
      return json(status);
    }
    if (pathname === "/api/catalogs") return json({ catalogs: catalogYears.map((academicYear) => ({ academicYear })) });
    if (pathname === "/api/requirements" && requirementsUnreachable) throw new TypeError("fetch failed");
    if (pathname === "/api/requirements") return json({ files: requirementsFiles });
    if (/\/(import|preview)$/.test(pathname) && importAnswer !== undefined) {
      const answer = importAnswer;
      importAnswer = undefined;
      return answer;
    }
    if (pathname === "/api/requirements/import") {
      const name = String(body!.name).replace(/\.json$/, "");
      const listed = { name, status: "read", program: (body!.file as { program: unknown }).program, cohorts: [], tracks: [], warnings: [] };
      const replaced = requirementsFiles.some((file) => file.name === name);
      requirementsFiles = [...requirementsFiles.filter((file) => file.name !== name), listed];
      return json({ listed, replaced });
    }
    if (/^\/api\/catalog\/\d+\/preview$/.test(pathname)) {
      const year = Number(pathname.split("/")[3]);
      if (holdPreview?.year === year) await holdPreview.until;
      // not the import's counts, because the Catalog may change between the two; the year tells two apart
      return json({ summary: { offerings: year, groups: 7, meetings: 0, exams: 0 }, warnings: [{ kind: "provenance-missing" }] });
    }
    if (pathname.startsWith("/api/catalog/")) {
      catalogYears = [...new Set([...catalogYears, Number(pathname.split("/")[3])])].sort();
      return json({ summary: { offerings: 185, groups: 520, meetings: 0, exams: 0 }, warnings: [{ kind: "provenance-missing" }] });
    }
    if (pathname === "/api/backups") {
      if (refuseList !== undefined) return json({ reason: refuseList, of: refuseListOf }, 409);
      return json({ snapshots: snapshots.map((takenAt) => ({ takenAt })), version: `v${version}` });
    }
    if (pathname === "/api/backups/restore") {
      if (refuseRestore !== undefined) {
        const reason = refuseRestore;
        refuseRestore = undefined;
        if (reason === "state-file-changed") version += 1; // somebody else wrote the file
        return json({ reason, warnings: [] }, 409);
      }
      const takenAt = body!.takenAt as number;
      if (restoreServed !== undefined) return json({ takenAt, version: `v${version}`, ...restoreServed });
      snapshots = [2_100_000_000_000, ...snapshots];
      version += 1;
      // a restore over an unreadable file has no State to put on the stack (#412)
      canUndo = !fileUnreadable;
      const replacedUnreadable = fileUnreadable;
      fileUnreadable = false;
      return json({ kind: "restored", takenAt, version: `v${version}`, warnings: [], replacedUnreadable });
    }
    throw new Error(`the fake was not arranged for ${method} ${pathname}`);
  }) as typeof fetch;
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  globalThis.fetch = realFetch;
});

function mount(shell: Partial<ComponentProps<typeof AppShell>> = {}): HTMLElement {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  root.render(<AppShell screens={[WORKSPACE_SCREEN]} language="en" onLanguage={() => {}} {...shell} />);
  return host;
}

const said = (mounted: HTMLElement): string => mounted.querySelector('[role="status"]')?.textContent ?? "";

const rows = (mounted: HTMLElement): string[] =>
  [...mounted.querySelectorAll<HTMLElement>("li[data-backup]")].map((row) => row.dataset.backup!);

async function restoreButton(mounted: HTMLElement, takenAt: number): Promise<HTMLButtonElement> {
  return vi.waitFor(() => {
    const found = mounted.querySelector<HTMLButtonElement>(`li[data-backup="${takenAt}"] button[data-restore]`);
    if (found === null || found.disabled) throw new Error("the backup was not offered");
    return found;
  });
}

async function saysSo(mounted: HTMLElement, key: StringKey): Promise<void> {
  await vi.waitFor(() => {
    if (!said(mounted).includes(t("en", key).split("{")[0]!)) throw new Error(`${key} was not said: ${said(mounted)}`);
  });
}

it("lists the backups newest first, restores one on the revision on screen, and lists the new snapshot", async () => {
  const mounted = mount();
  (await restoreButton(mounted, 1_900_000_000_000)).click();

  await vi.waitFor(() => {
    if (rows(mounted).length !== 3) throw new Error("the snapshot the restore took was not listed");
  });
  expect(sent.find((request) => request.pathname === "/api/backups/restore")?.body).toEqual({
    takenAt: 1_900_000_000_000,
    basedOn: "v1",
  });
  expect(rows(mounted)).toEqual(["2100000000000", "2000000000000", "1900000000000"]);
  await saysSo(mounted, "workspaceRestored");
});

/**
 * #412: the State File cannot be read, so `GET /api/settings` refuses it, and the screen still
 * offers Restore on the revision the listing serves, says the replaced file is kept with the
 * backups, and offers no undo.
 */
it.each(["en", "he"] as const)("lists each backup by its whole date and time, with seconds for two of one minute, in %s (#580)", async (language) => {
  snapshots = [
    new Date(2027, 0, 7, 19, 5, 40),
    new Date(2027, 0, 7, 19, 5, 9),
    new Date(2027, 0, 7, 0, 0, 30),
    new Date(2026, 11, 31, 8, 4, 9),
  ].map(Number);
  const first = snapshots[0]!;
  const mounted = mount({ language });
  mounted.dir = language === "he" ? "rtl" : "ltr";
  const button = await restoreButton(mounted, first);

  const times = [...mounted.querySelectorAll<HTMLElement>("[data-backup] time")];
  const plain = (text: string | null): string => text!.replaceAll("\u00a0", " ");
  expect(times.map((time) => plain(time.textContent))).toEqual(["2027-01-07 19:05:40", "2027-01-07 19:05:09", "2027-01-07 00:00", "2026-12-31 08:04"]);
  // one line each, and the date before the time in Hebrew too
  for (const time of times) {
    const within = document.createRange();
    const box = (text: string): DOMRect => {
      const node = [...time.childNodes].map((child) => child.firstChild ?? child).find((child) => child.textContent!.includes(text))!;
      within.setStart(node, node.textContent!.indexOf(text));
      within.setEnd(node, node.textContent!.indexOf(text) + text.length);
      return within.getBoundingClientRect();
    };
    const said = plain(time.textContent).split(" ") as [string, string];
    expect(box(said[0]).right).toBeLessThanOrEqual(box(said[1]).left);
    expect(box(said[0]).top).toBe(box(said[1]).top);
  }
  // read alone, the button still says which one, and so does the sentence after
  expect(plain(button.getAttribute("aria-label"))).toBe(t(language, "workspaceRestoreLabel", { when: "2027-01-07 19:05:40" }));
  button.click();
  await vi.waitFor(() => expect(plain(said(mounted))).toContain(t(language, "workspaceRestored", { when: "2027-01-07 19:05:40" })));
});

it("restores over a State File that cannot be read, on the revision the listing serves", async () => {
  fileUnreadable = true;
  const mounted = mount();
  (await restoreButton(mounted, 1_900_000_000_000)).click();

  await saysSo(mounted, "workspaceRestoredOverUnreadable");
  expect(sent.find((request) => request.pathname === "/api/backups/restore")?.body).toEqual({
    takenAt: 1_900_000_000_000,
    basedOn: "v1",
  });
  // not the ordinary sentence, which promises an undo
  expect(said(mounted)).not.toContain(t("en", "workspaceRestored").split(". ")[1]!);
  await vi.waitFor(() => {
    if (rows(mounted).length !== 3) throw new Error("the copy of the unreadable file was not listed");
  });
  expect(mounted.querySelector<HTMLButtonElement>('button[data-history="undo"]')?.disabled ?? true).toBe(true);
});

it("says a State File whose bytes cannot be got at costs the restore, and offers none", async () => {
  refuseList = "workspace-refused";
  refuseListOf = "state-file";
  const mounted = mount();
  await saysSo(mounted, "workspaceStateFileUnreadable");
  expect(said(mounted)).not.toContain(t("en", "workspaceBackupsUnreadable"));
  expect(mounted.querySelector("button[data-restore]")).toBeNull();
});

it("is undone from the shell, which names it as a restore", async () => {
  const mounted = mount();
  (await restoreButton(mounted, 2_000_000_000_000)).click();

  const undo = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLButtonElement>('button[data-history="undo"]');
    if (found === null || found.disabled) throw new Error("undo was never offered");
    return found;
  });
  undo.click();

  await vi.waitFor(() => {
    if (!said(mounted).includes(t("en", "undoneEdit", { edit: t("en", "editRestoreBackup") })))
      throw new Error("the undo was not named");
  });
  expect(sent.find((request) => request.pathname === "/api/history/undo")?.body).toEqual({ basedOn: "v2" });
});

/**
 * #238's 2026-10-04 note: `backup-refused` on the restore path is a restore that was not made, said
 * as one — not the sentence another screen says about a change of its own that was not saved.
 */
it("says a restore refused for want of a backup is a restore not made, in its own words", async () => {
  const mounted = mount();
  refuseRestore = "backup-refused";
  (await restoreButton(mounted, 2_000_000_000_000)).click();

  await saysSo(mounted, "workspaceRestoreBackupRefused");
  for (const borrowed of ["picksBackupRefused", "planBackupRefused", "historyBackupRefused"] as const) {
    expect(said(mounted)).not.toContain(t("en", borrowed));
  }
  // nothing was written, so the listing on screen is still the folder's
  expect(rows(mounted)).toEqual(["2000000000000", "1900000000000"]);
});

it.each([
  ["state-file-changed", "workspaceRestoreStale"],
  ["backup-not-found", "workspaceRestoreNotFound"],
  ["backup-unreadable", "workspaceRestoreUnreadable"],
  ["workspace-refused", "workspaceRestoreRefused"],
  ["state-file-unreadable", "workspaceRestoreFileUnreadable"],
  ["workspace-not-ready", "workspaceNotReady"],
  ["save-revision-unreadable", "saveUnconfirmed"],
] as const)("says a restore refused as %s as a restore's refusal", async (reason, key) => {
  const mounted = mount();
  refuseRestore = reason;
  (await restoreButton(mounted, 2_000_000_000_000)).click();
  await saysSo(mounted, key);
});

it.each([
  ["an unchanged restore", { kind: "unchanged", warnings: [] }, "workspaceRestoreUnchanged"],
  ["a restore with entries left out", { kind: "restored", warnings: [{ kind: "entry-dropped", at: "pins[0]" }] }, "workspaceRestoredPartly"],
] as const)("says %s as such", async (_, served, key) => {
  const mounted = mount();
  restoreServed = served;
  (await restoreButton(mounted, 2_000_000_000_000)).click();
  await saysSo(mounted, key);
});

it("reads the listing again after a stale restore, and bases the next one on what it read", async () => {
  const mounted = mount();
  refuseRestore = "state-file-changed";
  (await restoreButton(mounted, 2_000_000_000_000)).click();
  await saysSo(mounted, "workspaceRestoreStale");

  (await restoreButton(mounted, 2_000_000_000_000)).click();
  await vi.waitFor(() => {
    if (rows(mounted).length !== 3) throw new Error("the second restore was not made");
  });
  const restores = sent.filter((request) => request.pathname === "/api/backups/restore");
  expect(restores.map((request) => request.body?.basedOn)).toEqual(["v1", "v2"]);
});

it("says a backups folder that cannot be listed is the backups folder, not the student's Picks", async () => {
  refuseList = "workspace-refused";
  const mounted = mount();
  await saysSo(mounted, "workspaceBackupsUnreadable");
  expect(said(mounted)).not.toContain(t("en", "picksUnreadable"));
  expect(mounted.querySelector("button[data-restore]")).toBeNull();
});

it("offers a folder that is not a Workspace its folders, says a refused create without claiming nothing changed, and creates", async () => {
  status = { ready: false, missing: ["requirements", "backups"] };
  refuseCreates = ["workspace-refused"];
  const mounted = mount();

  const create = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLButtonElement>("button[data-workspace-create]");
    if (found === null) throw new Error("creating was not offered");
    return found;
  });
  expect(mounted.querySelector("[data-workspace-not-ready]")?.textContent).toContain("requirements, .backups");
  create.click();
  await saysSo(mounted, "workspaceCreateRefused");
  expect(said(mounted)).not.toContain(t("en", "picksUnreadable"));

  create.click();
  await vi.waitFor(() => {
    if (mounted.querySelector("[data-workspace-not-ready]") !== null) throw new Error("the folder still reads as not ready");
  });
  await saysSo(mounted, "workspaceCreated");
});

/**
 * **A Warning attached to the file is one persistent line here (#172)**, drawn from the latest read
 * of the file and said in the student's language, each kind once. `settings-unreadable` is the
 * shell's, said on every screen (#115), and the kinds that come only with a refused read are that
 * refusal's — neither is on the line.
 */
it.each(["en", "he"] as const)("says the State File's own Warnings as one line, in %s", async (language: Language) => {
  const warnings = [
    { kind: "pick-not-unique", at: "timetables[0].variants[0].picks[1]", courseNumber: "89-110", lessonType: "הרצאה" },
    { kind: "entry-dropped", at: "pins[0]" },
    { kind: "entry-dropped", at: "pins[1]", field: "courseNumber" },
    { kind: "settings-unreadable", field: "language" },
  ] as SettingsWarning[];
  const mounted = mount({ language, settingsWarnings: warnings });

  const line = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLElement>("[data-file-warnings]");
    if (found === null) throw new Error("the file's Warnings were not said");
    return found;
  });
  const list = new Intl.ListFormat(language, { type: "conjunction" }).format([
    t(language, "fileWarningPickNotUnique"),
    t(language, "fileWarningEntryDropped"),
  ]);
  expect(line.textContent).toBe(t(language, "workspaceFileWarnings", { list }));
  // one line, outside the status region: it is true until the file changes, not news of a click
  expect(mounted.querySelectorAll("[data-file-warnings]")).toHaveLength(1);
  expect(said(mounted)).not.toContain(t(language, "fileWarningPickNotUnique"));
});

it("says no line for Warnings that are the shell's or a refusal's, nor for a file whose read was refused", async () => {
  const shellOnly = mount({ settingsWarnings: [{ kind: "settings-unreadable" }, { kind: "file-unreadable" }] as SettingsWarning[] });
  await vi.waitFor(() => {
    if (rows(shellOnly).length === 0) throw new Error("the screen never read its backups");
  });
  expect(shellOnly.querySelector("[data-file-warnings]")).toBeNull();
  root?.unmount();
  host?.remove();

  // Warnings from the last file that was read are not this one's, once a read of it was refused
  const refused = mount({ settingsWarnings: [{ kind: "entry-dropped", at: "pins[0]" }] as SettingsWarning[], settingsUnread: "again" });
  await vi.waitFor(() => {
    if (rows(refused).length === 0) throw new Error("the screen never read its backups");
  });
  expect(refused.querySelector("[data-file-warnings]")).toBeNull();
});

const section = (mounted: HTMLElement, name: "catalogs" | "requirements"): HTMLElement => {
  const found = mounted.querySelector<HTMLElement>(`[data-import="${name}"]`);
  if (found === null) throw new Error(`the ${name} were not drawn`);
  return found;
};

/** Chooses files as the browser's own dialog hands them over, once the control is on. */
async function choose(mounted: HTMLElement, name: "catalogs" | "requirements", ...files: File[]): Promise<void> {
  const input = await vi.waitFor(() => {
    const found = section(mounted, name).querySelector<HTMLInputElement>("input[type=file]")!;
    if (found.disabled) throw new Error("the import stayed off");
    return found;
  });
  const chosen = new DataTransfer();
  for (const file of files) chosen.items.add(file);
  input.files = chosen.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await vi.waitFor(() => {
    if (section(mounted, name).querySelector("[data-chosen-file]")!.textContent !== files.map((file) => file.name).join(", ")) throw new Error("the file was not taken");
  });
}

const submit = (mounted: HTMLElement, name: "catalogs" | "requirements"): HTMLButtonElement =>
  section(mounted, name).querySelector<HTMLButtonElement>("button[data-import-submit]")!;

/** Presses Import once it is on: a Catalog's is off until its preview is there (#478). */
async function pressImport(mounted: HTMLElement, name: "catalogs" | "requirements"): Promise<void> {
  await vi.waitFor(() => {
    if (submit(mounted, name).disabled) throw new Error("Import stayed off");
  });
  submit(mounted, name).click();
}

const previewSaid = (mounted: HTMLElement): string => mounted.querySelector("[data-import-preview]")?.textContent ?? "";

async function previews(mounted: HTMLElement, year: string, offerings: number, language: Language = "en"): Promise<void> {
  await vi.waitFor(() => {
    if (previewSaid(mounted) !== t(language, "workspaceCatalogPreviewed", { year, offerings, groups: 7 }))
      throw new Error(`the preview was not said: ${previewSaid(mounted)}`);
  });
}

const held = (mounted: HTMLElement, name: "catalogs" | "requirements"): string[] =>
  [...section(mounted, name).querySelectorAll<HTMLElement>("[data-held-one]")].map((one) => one.dataset.heldOne!);

const imports = () => sent.filter((request) => request.pathname.endsWith("/import"));

const jsonFile = (name: string, content: unknown): File => new File([JSON.stringify(content)], name);

it.each([
  ["en", "In these variants, groups you picked differ from the catalog as it is now:"],
  ["he", "בחלופות האלה, קבוצות שבחרתם שונות ממה שבקטלוג עכשיו:"],
] as const)("names the Variants with a Pick the Catalog does not agree with, each a link to it, in %s (#586)", async (language, differ) => {
  const mounted = mount({ language });
  const answered = async (changedVariants: unknown): Promise<HTMLElement | null> => {
    await choose(mounted, "catalogs", jsonFile("biu-2026.json", { meta: { label: "2026-cs" }, rows: [] }));
    await previews(mounted, "2025-26", 2026, language);
    importAnswer = json({ summary: { offerings: 9, groups: 8, meetings: 0, exams: 0 }, warnings: [], changedVariants });
    await pressImport(mounted, "catalogs");
    const done = t(language, "workspaceCatalogImported", { year: "2025-26", offerings: 9, groups: 8, files: nameSaid("biu-2026.json") });
    await vi.waitFor(() => {
      if (!said(mounted).includes(done) || submit(mounted, "catalogs").disabled === false) throw new Error(`the import was not said: ${said(mounted)}`);
    });
    return mounted.querySelector<HTMLElement>("[data-changed-variants]");
  };

  const named = (await answered([
    { semester: "fall", name: "A", position: 0, moved: true, gone: true },
    { semester: "spring", name: "ללא ראשון", position: 2, moved: false, gone: true },
  ]))!;
  expect(named.closest('[role="status"], [aria-live]')).not.toBeNull();
  // true of an import that changed nothing too, so not said as news (#590)
  expect(named.textContent).toContain(differ);
  expect([...named.querySelectorAll("a")].map((link) => [link.textContent, Object.fromEntries(new URL(link.href).searchParams)])).toEqual([
    [t(language, "importVariant", { semester: t(language, "semesterFall"), name: nameSaid("A") }), { year: "2026", semester: "fall", variant: "A", position: "0" }],
    [
      t(language, "importVariant", { semester: t(language, "semesterSpring"), name: nameSaid("ללא ראשון") }),
      { year: "2026", semester: "spring", variant: "ללא ראשון", position: "2" },
    ],
  ]);
  expect(named.textContent).toContain(`${t(language, "importPicksMoved")}${t(language, "workspaceListSeparator")}${t(language, "variantGone")}`);

  expect(await answered([])).toBeNull();
  expect((await answered(null))!.textContent).toBe(t(language, "importPicksUnread"));
});

const RULES = { schemaVersion: 1, program: { id: "cs", name: { he: "מדעי המחשב", en: "Computer Science" } } };

it("imports a crawl for the current Academic Year or the one it states, says what came of it, and lists the year", async () => {
  const mounted = mount({ today: new Date(2026, 11, 24) });
  const year = (): string => section(mounted, "catalogs").querySelector<HTMLSelectElement>("[data-import-year]")!.value;

  await choose(mounted, "catalogs", jsonFile("part.json", { rows: [] }));
  expect(year()).toBe("2027");
  // a crawl that states its year is offered under it
  await choose(mounted, "catalogs", jsonFile("biu-2026.json", { meta: { label: "2026-cs" }, rows: [] }));
  expect(year()).toBe("2026");
  // and one that does not is not offered under the year of the file before it
  await choose(mounted, "catalogs", jsonFile("part.json", { rows: [] }));
  expect(year()).toBe("2027");
  await choose(mounted, "catalogs", jsonFile("biu-2026.json", { meta: { label: "2026-cs" }, rows: [] }));
  await previews(mounted, "2025-26", 2026);
  await pressImport(mounted, "catalogs");

  await vi.waitFor(() => {
    if (!said(mounted).includes(t("en", "workspaceCatalogImported", { year: "2025-26", offerings: 185, groups: 520, files: nameSaid("biu-2026.json") })))
      throw new Error(`the import was not said: ${said(mounted)}`);
    if (held(mounted, "catalogs").join() !== "2026") throw new Error("the Catalog was not listed");
  });
  expect(imports()).toEqual([
    { method: "POST", pathname: "/api/catalog/2026/import", body: [{ meta: { label: "2026-cs" }, rows: [] }] },
  ]);
  expect(section(mounted, "catalogs").querySelector("[data-import-warnings]")!.textContent).toBe(
    t("en", "importWarnProvenanceMissing"),
  );
  // the file went in, so there is none to send twice
  expect(submit(mounted, "catalogs").disabled).toBe(true);
  expect(previewSaid(mounted)).toBe("");
});

it.each(["en", "he"] as const)("says what a chosen crawl would leave before anything is sent to be imported, and declining sends nothing, by keyboard, in %s", async (language) => {
  const mounted = mount({ language, today: new Date(2026, 11, 24) });
  await choose(mounted, "catalogs", jsonFile("part.json", { rows: [] }));
  await previews(mounted, "2026-27", 2027, language);
  const catalogs = section(mounted, "catalogs");
  expect(catalogs.querySelector("[data-import-warnings]")!.textContent).toBe(t(language, "importWarnProvenanceMissing"));

  // from the year: the Warnings, Import, and then the answer that writes nothing
  catalogs.querySelector<HTMLSelectElement>("[data-import-year]")!.focus();
  await userEvent.keyboard("{Tab}");
  expect(document.activeElement).toBe(catalogs.querySelector("[data-import-warnings]"));
  await userEvent.keyboard("{Tab}");
  expect(document.activeElement).toBe(submit(mounted, "catalogs"));
  await userEvent.keyboard("{Tab}");
  expect(document.activeElement!.textContent).toBe(t(language, "workspaceCatalogDecline"));
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => {
    if (previewSaid(mounted) !== "") throw new Error("the preview stayed");
  });
  expect(catalogs.querySelector("[data-chosen-file]")!.textContent).toBe(t(language, "workspaceNoFile"));
  expect(document.activeElement).toBe(catalogs.querySelector("h2"));
  expect(imports()).toEqual([]);

  await choose(mounted, "catalogs", jsonFile("part.json", { rows: [] }));
  await previews(mounted, "2026-27", 2027, language);
  submit(mounted, "catalogs").focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => {
    if (!said(mounted).includes(t(language, "workspaceCatalogImported", { year: "2026-27", offerings: 185, groups: 520, files: nameSaid("part.json") })))
      throw new Error(`the import was not said: ${said(mounted)}`);
  });
  expect(imports()).toHaveLength(1);
  expect(document.activeElement).toBe(catalogs.querySelector("h2"));
});

it.each(["en", "he"] as const)("lists what a newer crawl changes by Course, the long rest of it folded away, in %s", async (language) => {
  const mounted = mount({ language, today: new Date(2026, 11, 24) });
  const meetings = [{ semester: "fall", day: "monday", start: "10:00", end: "12:00" }];
  const changes = Array.from({ length: 12 }, (_, at) => ({
    courseNumber: `89-1${String(at).padStart(2, "0")}`,
    nameHebrew: "קורס מומצא",
    semesters: ["fall"],
    added: [{ number: "01", lessonType: "הרצאה", meetings }],
    removed: [],
    moved: [],
    offeringRemoved: false,
    examsRemoved: false,
  }));
  importAnswer = json({ summary: { offerings: 2027, groups: 7, meetings: 0, exams: 0 }, warnings: [], changes });
  await choose(mounted, "catalogs", jsonFile("part.json", { rows: [] }));
  await previews(mounted, "2026-27", 2027, language);

  const catalogs = section(mounted, "catalogs");
  // heard with the preview, and not only drawn under it
  expect(catalogs.querySelector("[aria-live] [data-import-changed]")!.textContent).toContain(
    t(language, "importChangesCounted", { added: 12, removed: 0, moved: 0 }),
  );
  const seen = (): number => [...catalogs.querySelectorAll("[data-changed-course]")].filter((course) => course.checkVisibility()).length;
  expect(seen()).toBe(10);
  const rest = catalogs.querySelector<HTMLElement>("[data-import-changes] summary")!;
  expect(rest.textContent).toBe(t(language, "importChangesRest", { count: 2 }));
  rest.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => {
    if (seen() !== 12) throw new Error("the rest was not opened");
  });
  expect(imports()).toEqual([]);
});

it("previews several crawls together, imports them in one press and one request, and names them", async () => {
  const mounted = mount({ today: new Date(2026, 11, 24) });
  await choose(mounted, "catalogs", jsonFile("cs.json", { rows: [] }), jsonFile("maths.json", { meta: { label: "2026-maths" }, rows: [] }));
  await previews(mounted, "2025-26", 2026);
  await pressImport(mounted, "catalogs");
  await saysSo(mounted, "workspaceCatalogImported");
  for (const name of ["cs.json", "maths.json"]) expect(said(mounted)).toContain(name);
  const body = [{ rows: [] }, { meta: { label: "2026-maths" }, rows: [] }];
  expect(sent.filter((request) => /\/(import|preview)$/.test(request.pathname))).toEqual([
    { method: "POST", pathname: "/api/catalog/2026/preview", body },
    { method: "POST", pathname: "/api/catalog/2026/import", body },
  ]);
});

it.each(["en", "he"] as const)("says in the preview which of the crawls chosen is older than what is stored, with both dates, in %s (#551)", async (language) => {
  const mounted = mount({ language, today: new Date(2026, 11, 24) });
  const older = { kind: "source-older", query: "2027-cs", crawledAt: "2026-09-13T12:00:00.000Z", stored: "2026-12-23T12:00:00.000Z", crawl: 1 };
  importAnswer = json({ summary: { offerings: 2027, groups: 7, meetings: 0, exams: 0 }, warnings: [older], changes: [] });
  const crawls = ["maths", "cs"].map((name) => jsonFile(`${name}.json`, { meta: { label: `2027-${name}` }, rows: [] }));
  await choose(mounted, "catalogs", ...crawls);
  await previews(mounted, "2026-27", 2027, language);

  const [date, stored] = ["2026-09-13", "2026-12-23"];
  expect([...section(mounted, "catalogs").querySelectorAll("[data-import-warnings] li")].map((one) => one.textContent)).toEqual([
    `${nameSaid("cs.json")}: ${t(language, "importWarnSourceOlder", { query: nameSaid("2027-cs"), date: date!, stored: stored! })}`,
  ]);
  expect(imports()).toEqual([]);
  // a Warning, so it can be confirmed
  expect(submit(mounted, "catalogs").disabled).toBe(false);
});

it.each(["en", "he"] as const)("previews and imports a finished Catalog chosen by hand, under the year it states and with its Warnings, in %s (#550)", async (language) => {
  const mounted = mount({ language, today: new Date(2026, 11, 24) });
  const older = { kind: "source-older", query: "2026-cs", crawledAt: "2026-01-05T12:00:00.000Z", stored: "2026-02-06T12:00:00.000Z" };
  importAnswer = json({ summary: { offerings: 4, groups: 7, meetings: 0, exams: 0 }, warnings: [older], changes: [] });
  // named as a crawl is, which says nothing of what it holds
  const catalog = { schemaVersion: 1, academicYear: 2026, sources: [], offerings: [] };
  await choose(mounted, "catalogs", jsonFile("2027-cs-crawl.json", catalog));
  await previews(mounted, "2025-26", 4, language);
  const catalogs = section(mounted, "catalogs");
  for (const key of ["workspaceCatalogsAbout", "workspaceCatalogChoose"] as const) expect(catalogs.textContent).toContain(t(language, key));

  const [date, stored] = ["2026-01-05", "2026-02-06"];
  expect([...catalogs.querySelectorAll("[data-import-warnings] li")].map((one) => one.textContent)).toEqual([
    t(language, "importWarnSourceOlder", { query: nameSaid("2026-cs"), date: date!, stored: stored! }),
  ]);
  const year = catalogs.querySelector<HTMLSelectElement>("[data-import-year]")!;
  expect([year.value, year.disabled]).toEqual(["2026", true]);
  expect(imports()).toEqual([]);

  await pressImport(mounted, "catalogs");
  await vi.waitFor(() => {
    if (!said(mounted).includes(t(language, "workspaceCatalogImported", { year: "2025-26", offerings: 185, groups: 520, files: nameSaid("2027-cs-crawl.json") })))
      throw new Error(`the import was not said: ${said(mounted)}`);
    if (held(mounted, "catalogs").join() !== "2026") throw new Error("the Catalog was not listed");
  });
  expect(sent.filter(({ pathname }) => /\/(import|preview)$/.test(pathname))).toEqual([
    { method: "POST", pathname: "/api/catalog/2026/published/preview", body: catalog },
    { method: "POST", pathname: "/api/catalog/2026/published/import", body: catalog },
  ]);
  // the next file may be a crawl of any year
  expect(year.disabled).toBe(false);
});

it.each(["en", "he"] as const)("sends nothing of a finished Catalog chosen with another file, and says to import it alone, in %s (#550)", async (language) => {
  const mounted = mount({ language, today: new Date(2026, 11, 24) });
  const catalog = jsonFile("mine.json", { schemaVersion: 1, academicYear: 2026, sources: [], offerings: [] });
  const refusal = `${nameSaid("mine.json")}: ${t(language, "workspaceCatalogNotAlone")}`;
  for (const other of [jsonFile("cs.json", { meta: { label: "2026-cs" }, rows: [] }), new File(["not json"], "broken.json")]) {
    await choose(mounted, "catalogs", other, catalog);
    await vi.waitFor(() => {
      if (!said(mounted).includes(refusal)) throw new Error(`it was not refused: ${said(mounted)}`);
    });
    expect(previewSaid(mounted)).toBe("");
  }
  expect(sent.filter(({ pathname }) => /\/(import|preview)$/.test(pathname))).toEqual([]);
});

it("sends nothing of files that state different years, or beside one that is not JSON, and names them", async () => {
  const mounted = mount({ today: new Date(2026, 11, 24) });
  const cs = jsonFile("cs.json", { meta: { label: "2027-cs" }, rows: [] });
  await choose(mounted, "catalogs", cs, jsonFile("maths.json", { meta: { label: "2026-maths" }, rows: [] }));
  await saysSo(mounted, "workspaceCatalogYearsDiffer");
  expect(said(mounted)).toMatch(/cs\.json.*2026-27.*maths\.json.*2025-26/);
  // nor for a year picked over them
  await userEvent.selectOptions(section(mounted, "catalogs").querySelector<HTMLSelectElement>("[data-import-year]")!, "2025");
  await saysSo(mounted, "workspaceCatalogYearsDiffer");

  await choose(mounted, "catalogs", cs, new File(["not json"], "broken.json"));
  await saysSo(mounted, "workspaceImportNotJson");
  expect(said(mounted)).toContain("broken.json");
  expect(previewSaid(mounted)).toBe("");
  expect(sent.filter((request) => /\/(import|preview)$/.test(request.pathname))).toEqual([]);
});

it("previews again for another year, drops an answer that comes late, and imports the crawl and year previewed", async () => {
  const mounted = mount({ today: new Date(2026, 11, 24) });
  let answerLate = (): void => {};
  holdPreview = { year: 2027, until: new Promise((settle) => (answerLate = settle)) };
  await choose(mounted, "catalogs", jsonFile("part.json", { rows: [], details: {} }));
  // nothing is known of it yet, so it cannot be confirmed
  expect(submit(mounted, "catalogs").disabled).toBe(true);

  await userEvent.selectOptions(section(mounted, "catalogs").querySelector<HTMLSelectElement>("[data-import-year]")!, "2025");
  await previews(mounted, "2024-25", 2025);
  answerLate();
  await new Promise((settle) => setTimeout(settle, 50));
  await previews(mounted, "2024-25", 2025);

  await pressImport(mounted, "catalogs");
  await vi.waitFor(() => {
    if (imports().length === 0) throw new Error("nothing was imported");
  });
  expect(imports()).toEqual([{ method: "POST", pathname: "/api/catalog/2025/import", body: [{ rows: [], details: {} }] }]);
});

it("takes the first crawl's preview away as another is chosen, so it cannot be confirmed any more", async () => {
  const mounted = mount({ today: new Date(2026, 11, 24) });
  await choose(mounted, "catalogs", jsonFile("first.json", { rows: [] }));
  await previews(mounted, "2026-27", 2027);
  let answer = (): void => {};
  holdPreview = { year: 2026, until: new Promise((settle) => (answer = settle)) };
  await choose(mounted, "catalogs", jsonFile("second.json", { meta: { label: "2026-cs" }, rows: [] }));
  expect(previewSaid(mounted)).toBe("");
  expect(submit(mounted, "catalogs").disabled).toBe(true);
  answer();
  await previews(mounted, "2025-26", 2026);
  await pressImport(mounted, "catalogs");
  await vi.waitFor(() => {
    if (imports().length === 0) throw new Error("nothing was imported");
  });
  expect(imports()).toEqual([
    { method: "POST", pathname: "/api/catalog/2026/import", body: [{ meta: { label: "2026-cs" }, rows: [] }] },
  ]);
});

it("previews the year picked while the file was still being read", async () => {
  const mounted = mount({ today: new Date(2026, 11, 24) });
  await choose(mounted, "catalogs", jsonFile("first.json", { rows: [] }));
  await previews(mounted, "2026-27", 2027);
  let read = (_text: string): void => {};
  const slow = jsonFile("slow.json", {});
  slow.text = () => new Promise((settle) => (read = settle));
  const input = section(mounted, "catalogs").querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(input, "files", { value: [slow], configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await userEvent.selectOptions(section(mounted, "catalogs").querySelector<HTMLSelectElement>("[data-import-year]")!, "2025");
  read('{"rows":[]}');
  await previews(mounted, "2024-25", 2025);
});

it("takes the preview away after an import that may have been made, and previews again at the next press", async () => {
  const mounted = mount({ today: new Date(2026, 11, 24) });
  await choose(mounted, "catalogs", jsonFile("part.json", { rows: [] }));
  await previews(mounted, "2026-27", 2027);
  importAnswer = json({});
  await pressImport(mounted, "catalogs");
  await saysSo(mounted, "workspaceImportAnswerUnreadable");
  expect(previewSaid(mounted)).toBe("");
  await pressImport(mounted, "catalogs");
  await previews(mounted, "2026-27", 2027);
  expect(imports()).toHaveLength(1);
});

it("keeps another import's account when a preview is refused after it", async () => {
  const mounted = mount({ today: new Date(2026, 11, 24) });
  await choose(mounted, "requirements", jsonFile("cs-2027.json", RULES));
  let refuse = (): void => {};
  holdPreview = { year: 2027, until: new Promise((_, fail) => (refuse = () => fail(new TypeError("fetch failed")))) };
  await choose(mounted, "catalogs", jsonFile("part.json", { rows: [] }));
  await pressImport(mounted, "requirements");
  await saysSo(mounted, "workspaceRequirementsImported");
  refuse();
  await vi.waitFor(() => {
    if (submit(mounted, "catalogs").disabled) throw new Error("the preview was not answered");
  });
  await saysSo(mounted, "workspaceRequirementsImported");
});

it("says a preview that was refused, imports nothing, and looks again at the next press", async () => {
  const mounted = mount({ today: new Date(2026, 11, 24) });
  importAnswer = json({ reason: "stored-catalog-unreadable", warnings: [{ kind: "file-unreadable" }] }, 409);
  await choose(mounted, "catalogs", jsonFile("part.json", { rows: [] }));
  await saysSo(mounted, "workspaceCatalogStoredUnreadable");
  expect(section(mounted, "catalogs").querySelectorAll("[data-import-warnings] li")).toHaveLength(1);
  expect(previewSaid(mounted)).toBe("");

  await pressImport(mounted, "catalogs");
  await previews(mounted, "2026-27", 2027);
  expect(said(mounted)).toBe("");
  expect(imports()).toEqual([]);
});

it("offers no import of the file chosen before while the next one is being read", async () => {
  const mounted = mount();
  await choose(mounted, "catalogs", jsonFile("first.json", { rows: [] }));
  await vi.waitFor(() => expect(previewSaid(mounted)).not.toBe(""));
  let read = (_text: string): void => {};
  const slow = jsonFile("slow.json", {});
  slow.text = () => new Promise((settle) => (read = settle));
  const input = section(mounted, "catalogs").querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(input, "files", { value: [slow], configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true }));

  await vi.waitFor(() => {
    if (!submit(mounted, "catalogs").disabled) throw new Error("the first file could still be imported");
  });
  expect(previewSaid(mounted)).toBe("");
  read('{"rows":[]}');
  await vi.waitFor(() => {
    if (submit(mounted, "catalogs").disabled) throw new Error("the second file was not offered");
  });
  expect(section(mounted, "catalogs").querySelector("[data-chosen-file]")!.textContent).toBe("slow.json");
});

it("sends no Requirements File, and says so, when what is there could not be listed", async () => {
  const mounted = mount();
  await choose(mounted, "requirements", jsonFile("cs-2027.json", RULES));
  requirementsUnreachable = true;
  submit(mounted, "requirements").click();
  await saysSo(mounted, "workspaceRequirementsNotListed");
  expect(said(mounted)).not.toContain(t("en", "workspaceImportUnconfirmed"));
  expect(imports()).toEqual([]);
});

it("says a file that is not JSON is not, and sends nothing", async () => {
  const mounted = mount();
  for (const name of ["catalogs", "requirements"] as const) {
    await choose(mounted, name, new File(["not json"], `${name}.json`));
    await pressImport(mounted, name);
    await saysSo(mounted, "workspaceImportNotJson");
  }
  expect(sent.filter((request) => /\/(import|preview)$/.test(request.pathname))).toEqual([]);
});

it.each([
  ["catalogs", { reason: "workspace-not-ready" }, 409, "workspaceImportNotReady"],
  ["catalogs", { reason: "stored-catalog-unreadable", warnings: [{ kind: "file-unreadable" }] }, 409, "workspaceCatalogStoredUnreadable"],
  ["catalogs", { reason: "workspace-refused" }, 409, "workspaceCatalogRefused"],
  ["catalogs", { error: "bad-year" }, 400, "workspaceCatalogBadYear"],
  ["catalogs", { error: "body-not-json" }, 400, "workspaceImportNotJson"],
  ["catalogs", { error: "unsafe-keys" }, 400, "workspaceImportUnsafe"],
  ["catalogs", { error: "not-a-raw-crawl" }, 400, "workspaceCatalogNotACrawl"],
  ["catalogs", { error: "body-too-large" }, 413, "workspaceImportTooLarge"],
  ["catalogs", { error: "cross-site" }, 403, "workspaceImportNotDone"],
  ["requirements", { reason: "workspace-not-ready" }, 409, "workspaceImportNotReady"],
  ["requirements", { reason: "not-requirements", warnings: [{ kind: "schema-version-too-new", found: 9 }] }, 409, "workspaceRequirementsNotOne"],
  ["requirements", { reason: "workspace-refused" }, 409, "workspaceRequirementsRefused"],
  ["requirements", { error: "body-not-json" }, 400, "workspaceImportNotJson"],
  ["requirements", { error: "unsafe-keys" }, 400, "workspaceImportUnsafe"],
  ["requirements", { error: "not-a-requirements-import" }, 400, "workspaceRequirementsBadName"],
  ["requirements", { error: "body-too-large" }, 413, "workspaceImportTooLarge"],
] as const)("says an import into %s refused with %o as that refusal, and keeps the file chosen", async (name, body, code, key) => {
  const mounted = mount();
  await choose(mounted, name, jsonFile("chosen.json", RULES));
  if (name === "catalogs") await vi.waitFor(() => expect(previewSaid(mounted)).not.toBe(""));
  importAnswer = json(body, code);
  await pressImport(mounted, name);

  await saysSo(mounted, key);
  // the Warnings a refusal carries are why it was refused
  const refusals = [...section(mounted, name).querySelectorAll("[data-import-warnings]")].filter((list) => list.closest("form") === null);
  expect(refusals.flatMap((list) => [...list.children])).toHaveLength("warnings" in body ? body.warnings.length : 0);
  await vi.waitFor(() => {
    if (submit(mounted, name).disabled) throw new Error("the file could not be tried again");
  });
});

it("imports a Requirements File under its own name, and lists the folder by Program name", async () => {
  requirementsFiles = [{ name: "notes", status: "not-requirements", warnings: [{ kind: "file-unreadable" }] }];
  const mounted = mount();
  await choose(mounted, "requirements", jsonFile("cs-2027.json", RULES));
  submit(mounted, "requirements").click();

  await vi.waitFor(() => {
    if (!said(mounted).includes(t("en", "workspaceRequirementsImported", { program: "Computer Science" })))
      throw new Error(`the import was not said: ${said(mounted)}`);
    if (held(mounted, "requirements").join() !== "notes,cs-2027") throw new Error("the file was not listed");
  });
  expect(imports().map((request) => request.body)).toEqual([{ name: "cs-2027.json", file: RULES }]);
  const listed = [...section(mounted, "requirements").querySelectorAll("[data-held-one]")].map((one) => one.textContent);
  expect(listed).toEqual([`notes ${t("en", "workspaceRequirementsUnread")}`, "Computer Science cs-2027"]);
});

it("asks before replacing a Requirements File, one dropped in since included, and sends nothing when declined", async () => {
  const mounted = mount();
  await choose(mounted, "requirements", jsonFile("cs-2027.json", RULES));
  // dropped into the folder after the screen listed it
  requirementsFiles = [{ name: "CS-2027", status: "read", program: RULES.program, warnings: [] }];
  const asked = async (): Promise<HTMLElement> => {
    submit(mounted, "requirements").click();
    return vi.waitFor(() => {
      const found = mounted.querySelector<HTMLElement>("[data-replace-ask]");
      if (found === null || found.querySelector<HTMLButtonElement>('[data-replace="yes"]')!.disabled) throw new Error("it did not ask");
      return found;
    });
  };

  let question = await asked();
  // the answer that loses nothing has the focus
  expect(document.activeElement).toBe(question.querySelector('[data-replace="no"]'));
  question.querySelector<HTMLButtonElement>('[data-replace="no"]')!.click();
  await vi.waitFor(() => {
    if (mounted.querySelector("[data-replace-ask]") !== null) throw new Error("the question stayed");
  });
  question = await asked();
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await vi.waitFor(() => {
    if (mounted.querySelector("[data-replace-ask]") !== null) throw new Error("Escape did not decline");
  });
  expect(imports()).toEqual([]);

  question = await asked();
  question.querySelector<HTMLButtonElement>('[data-replace="yes"]')!.click();
  await vi.waitFor(() => {
    if (!said(mounted).includes("replacing the file")) throw new Error(`the replacing was not said: ${said(mounted)}`);
  });
  // the file that is there is the one replaced, under the name it has
  expect(imports().map((request) => request.body!.name)).toEqual(["CS-2027.json"]);
  // the button that was pressed is gone, and the focus was not lost with it
  expect(document.activeElement).toBe(section(mounted, "requirements").querySelector("h2"));
});

it.each(["en", "he"] as const)("keeps both imports off while the folder is no Workspace, says why, and turns them on once created, in %s", async (language) => {
  status = { ready: false, missing: ["catalogs", "requirements", "backups"] };
  const mounted = mount({ language, today: new Date(2026, 11, 24) });
  const create = await vi.waitFor(() => {
    const found = mounted.querySelector<HTMLButtonElement>("button[data-workspace-create]");
    if (found === null) throw new Error("creating was not offered");
    return found;
  });
  for (const name of ["catalogs", "requirements"] as const) {
    const input = section(mounted, name).querySelector<HTMLInputElement>("input[type=file]")!;
    expect(input.disabled).toBe(true);
    expect(submit(mounted, name).disabled).toBe(true);
    expect(section(mounted, name).querySelector("[data-import-off]")!.textContent).toBe(t(language, "workspaceImportOff"));
    // a name in the page's language, not the browser's own words for a file control
    expect(input.labels![0]!.textContent).toBe(t(language, name === "catalogs" ? "workspaceCatalogChoose" : "workspaceRequirementsChoose"));
  }

  create.click();
  await vi.waitFor(() => {
    if (mounted.querySelector("[data-import-off]") !== null) throw new Error("the imports stayed off");
  });
  await choose(mounted, "catalogs", jsonFile("crawl.json", { rows: [] }));
  await previews(mounted, "2026-27", 2027, language);
  expect(submit(mounted, "catalogs").disabled).toBe(false);
});
