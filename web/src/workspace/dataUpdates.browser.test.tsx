/// <reference types="@vitest/browser-playwright" />
/**
 * "Check for data updates" on "Files and backups" (#539), as a student meets it. The API is a fake
 * `fetch` that keeps what is imported, and every file listed is invented.
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../index.css";
import { AppShell } from "../AppShell.tsx";
import { DIRECTION, t, type Language, type StringKey } from "../i18n/strings.ts";
import { entrySaid, type DataUpdate } from "./dataUpdates.ts";
import { nameSaid } from "./importSaid.ts";
import { WORKSPACE_SCREEN } from "./WorkspaceScreen.tsx";

const realFetch = globalThis.fetch;
const SOURCE = "https://data.invalid/a-long-folder-name-that-does-not-fit-a-phone/published/index.json";
const CATALOG: DataUpdate = { kind: "catalog", academicYear: 2026, name: "2026-invented", crawledAt: "2026-01-05T12:00:00.000Z", status: "new" };
const RULES: DataUpdate = { kind: "requirements", name: "invented-2027", status: "changed" };
const HAD: DataUpdate = { kind: "requirements", name: "older", status: "had" };
const HAD_CATALOG: DataUpdate = { ...CATALOG, name: "2026-had", status: "had" };
const CATALOG_FILE = { schemaVersion: 1, academicYear: 2026, sources: [], offerings: [] };
const RULES_FILE = { schemaVersion: 1, program: { id: "invented", name: { he: "תוכנית מומצאת", en: "Invented Program" } } };

let host: HTMLElement;
let root: Root;
let sent: { method: string; pathname: string; body: unknown }[];
let ready: boolean;
let updates: () => Response | Promise<Response>;
let file: () => Response;
let previewed: () => Response;
let imported: () => Response;
let held: string[];

const json = (body: unknown, status = 200): Response => Response.json(body, { status });
const lists = (...entries: DataUpdate[]) => () => json({ source: SOURCE, entries, warnings: [] });
const SUMMARY = { summary: { offerings: 4, groups: 7, meetings: 0, exams: 0 }, warnings: [], changes: [] };

beforeEach(() => {
  sent = [];
  ready = true;
  held = [];
  updates = lists(CATALOG, RULES, HAD);
  file = () => json({ content: CATALOG_FILE });
  previewed = () => json(SUMMARY);
  imported = () => json(SUMMARY);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (!pathname.startsWith("/api/")) return realFetch(input as RequestInfo, init);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    sent.push({ method, pathname, body });
    if (pathname === "/api/data/updates") return updates();
    if (pathname === "/api/data/file") return file();
    if (pathname === "/api/workspace") return json({ ready, missing: ready ? [] : ["catalogs"] });
    if (pathname === "/api/catalogs") return json({ catalogs: [] });
    if (pathname === "/api/history") return json({ canUndo: false, canRedo: false });
    if (pathname === "/api/settings") return json({ settings: {}, warnings: [] });
    if (pathname === "/api/backups") return json({ snapshots: [] });
    if (pathname === "/api/requirements") return json({ files: held.map((name) => ({ name, status: "not-requirements", warnings: [] })) });
    if (pathname === "/api/requirements/import") return json({ listed: { name: "x", program: RULES_FILE.program, warnings: [] }, replaced: held.length > 0 });
    if (pathname.endsWith("/published/preview")) return previewed();
    if (pathname.endsWith("/published/import")) return imported();
    if (pathname.startsWith("/api/catalog/")) return json(SUMMARY);
    throw new Error(`the fake was not arranged for ${method} ${pathname}`);
  }) as typeof fetch;
});

afterEach(async () => {
  root.unmount();
  host.remove();
  globalThis.fetch = realFetch;
  await page.viewport(1920, 900);
});

function mount(language: Language = "en"): void {
  host = document.createElement("div");
  host.dir = DIRECTION[language];
  document.body.append(host);
  root = createRoot(host);
  root.render(<AppShell screens={[WORKSPACE_SCREEN]} language={language} onLanguage={() => {}} />);
}

const until = (what: string, held: () => boolean): Promise<void> =>
  vi.waitFor(() => {
    if (!held()) throw new Error(`${what}; the screen says: ${said()}`);
  });
const said = (): string => host.querySelector('[role="status"]')?.textContent ?? "";
const says = (key: StringKey, values?: Record<string, string | number>, language: Language = "en"): Promise<void> =>
  until(`${key} was not said`, () => said().includes(t(language, key, values)));
const to = (ending: string) => sent.filter(({ pathname }) => pathname.endsWith(ending));
const entry = (name: string): HTMLElement => host.querySelector<HTMLElement>(`[data-entry="${name}"]`)!;
const isHad = (name: string, language: Language = "en"): boolean => entry(name).textContent!.includes(t(language, "dataStatusHad"));

async function check(): Promise<void> {
  const button = (): HTMLButtonElement | null => host.querySelector("button[data-check]");
  await until("the button was not offered", () => button()?.disabled === false);
  button()!.click();
}

async function choose(name: string): Promise<void> {
  await until(`${name} was not offered`, () => entry(name)?.querySelector("button")?.disabled === false);
  entry(name).querySelector("button")!.click();
}

async function pressImport(): Promise<void> {
  const button = host.querySelector<HTMLButtonElement>('[data-import="catalogs"] [data-import-submit]')!;
  await until("Import stayed off", () => !button.disabled);
  button.click();
}

it("asks for no updates until the button is pressed, and says no source is configured in the notices", async () => {
  updates = () => json({ reason: "no-source-configured" }, 409);
  const alerted = vi.spyOn(window, "alert");
  mount();
  await until("the screen did not finish reading", () => host.textContent!.includes(t("en", "workspaceBackupsNone")));
  expect(to("/api/data/updates")).toEqual([]);

  await check();
  await says("dataNoSource");
  expect(sent.filter(({ pathname }) => pathname.startsWith("/api/data/")).map(({ pathname }) => pathname)).toEqual(["/api/data/updates"]);
  expect(host.querySelector("[data-source]")).toBeNull();
  expect(alerted).not.toHaveBeenCalled();
  // and it can be pressed again
  await until("the button stayed off", () => !host.querySelector<HTMLButtonElement>("button[data-check]")!.disabled);
});

it.each(["en", "he"] as const)("says nothing is new, and offers what is had again, less prominently and by name, in %s (#555)", async (language) => {
  updates = lists(HAD_CATALOG, HAD, CATALOG);
  mount(language);
  await check();
  await says("dataFound", { count: 1 }, language);
  const button = (name: string): HTMLButtonElement => entry(name).querySelector("button")!;
  for (const [listed, words, label] of [
    [HAD_CATALOG, "dataPreviewAgain", "dataPreviewAgainLabel"],
    [HAD, "dataImportAgain", "dataImportAgainLabel"],
  ] as const) {
    expect(isHad(listed.name, language)).toBe(true);
    expect(button(listed.name).textContent).toBe(t(language, words));
    expect(button(listed.name).getAttribute("aria-label")).toBe(t(language, label, { entry: entrySaid(language, listed) }));
    expect(getComputedStyle(button(listed.name)).borderColor).toBe("rgba(0, 0, 0, 0)");
  }
  expect(getComputedStyle(button(CATALOG.name)).borderColor).not.toBe("rgba(0, 0, 0, 0)");

  updates = lists(HAD_CATALOG, HAD);
  await check();
  await says("dataNothingNew", {}, language);
});

it("takes a Catalog that is had through the same preview, imports it again, and lists it as had still (#555)", async () => {
  updates = lists(HAD_CATALOG);
  mount();
  await check();
  await choose("2026-had");
  await until("there was no preview", () => host.querySelector("[data-import-preview]") !== null);
  expect(to("/api/data/file").map(({ body }) => body)).toEqual([{ kind: "catalog", academicYear: 2026, name: "2026-had" }]);
  expect(to("/import")).toEqual([]);

  await pressImport();
  await says("workspaceCatalogImported", { year: "2025-26", offerings: 4, groups: 7, files: nameSaid("2026-had") });
  expect(to("/import")).toEqual([{ method: "POST", pathname: "/api/catalog/2026/published/import", body: CATALOG_FILE }]);
  expect(isHad("2026-had")).toBe(true);
});

it("asks before it imports a Requirements File that is had again, and lists it as had still (#555)", async () => {
  file = () => json({ content: RULES_FILE });
  held = ["older"];
  updates = lists(HAD);
  mount();
  await check();
  await choose("older");
  const yes = () => host.querySelector<HTMLButtonElement>('[data-replace="yes"]');
  await until("it did not ask", () => yes()?.disabled === false);
  expect(to("/import")).toEqual([]);
  yes()!.click();
  await says("workspaceRequirementsReplaced", { program: "Invented Program", name: nameSaid("older") });
  expect(to("/import").map(({ body }) => body)).toEqual([{ name: "older.json", file: RULES_FILE }]);
  expect(isHad("older")).toBe(true);
});

it("says it is looking, holds every other act off, and says a failure when there is one", async () => {
  let answer = (_: Response): void => {};
  updates = () => new Promise((settle) => (answer = settle));
  mount();
  await check();
  await says("dataChecking");
  expect(host.querySelector<HTMLButtonElement>("button[data-check]")!.disabled).toBe(true);
  expect(host.querySelector<HTMLInputElement>("input[type=file]")!.disabled).toBe(true);
  answer(json({ reason: "source-timed-out" }, 409));
  await says("dataTimedOut");
  expect(said()).not.toContain(t("en", "dataChecking"));
});

it.each(["en", "he"] as const)("takes a Catalog through its preview, writes nothing before it is confirmed, and then lists it as had, in %s", async (language) => {
  mount(language);
  await check();
  await says("dataFound", { count: 2 }, language);
  expect(host.querySelector("[data-source]")!.textContent).toContain(SOURCE);

  await choose("2026-invented");
  const preview = (): string => host.querySelector("[data-import-preview]")?.textContent ?? "";
  await until("there was no preview", () => preview() === t(language, "workspaceCatalogPreviewed", { year: "2025-26", offerings: 4, groups: 7 }));
  expect(to("/api/data/file").map(({ body }) => body)).toEqual([{ kind: "catalog", academicYear: 2026, name: "2026-invented" }]);
  expect(to("/published/preview")).toEqual([{ method: "POST", pathname: "/api/catalog/2026/published/preview", body: CATALOG_FILE }]);
  expect(to("/import")).toEqual([]);
  expect(isHad("2026-invented", language)).toBe(false);
  const year = host.querySelector<HTMLSelectElement>("[data-import-year]")!;
  expect([year.value, year.disabled]).toEqual(["2026", true]);
  expect(document.activeElement).toBe(host.querySelector('[data-import="catalogs"] h2'));

  // a list asked for again while the preview stands is marked too
  await check();
  await until("the list did not come back", () => entry("2026-invented") !== null);

  await pressImport();
  await says("workspaceCatalogImported", { year: "2025-26", offerings: 4, groups: 7, files: nameSaid("2026-invented") }, language);
  expect(to("/import")).toEqual([{ method: "POST", pathname: "/api/catalog/2026/published/import", body: CATALOG_FILE }]);
  await until("it was not listed as had", () => isHad("2026-invented", language));
  expect(isHad("invented-2027", language)).toBe(false);
  expect(year.disabled).toBe(false);
});

it.each(["en", "he"] as const)("says in the preview that a download is older than what is stored, with both dates, and imports it once confirmed, in %s (#544)", async (language) => {
  const older = { kind: "source-older", query: "2026-cs", crawledAt: "2026-01-05T12:00:00.000Z", stored: "2026-02-06T12:00:00.000Z" };
  previewed = () => json({ ...SUMMARY, warnings: [older] });
  mount(language);
  await check();
  await choose("2026-invented");
  const warnings = (): string[] => [...host.querySelectorAll("[data-import-warnings] li")].map((one) => one.textContent!);
  const [date, stored] = [older.crawledAt, older.stored].map((at) => new Date(at).toLocaleDateString(language, { dateStyle: "medium" }));
  const sentence = t(language, "importWarnSourceOlder", { query: nameSaid("2026-cs"), date: date!, stored: stored! });
  await until("the preview did not say it", () => warnings().length === 1);
  expect(warnings()).toEqual([sentence]);
  expect(to("/import")).toEqual([]);

  await pressImport();
  await says("workspaceCatalogImported", { year: "2025-26", offerings: 4, groups: 7, files: nameSaid("2026-invented") }, language);
  expect(to("/import")).toHaveLength(1);
});

it("sends nothing of a declined Catalog, and offers it still; nor marks it had for a file imported in its place", async () => {
  mount();
  await check();
  await choose("2026-invented");
  await until("there was no preview", () => host.querySelector("[data-import-decline]") !== null);
  host.querySelector<HTMLButtonElement>("[data-import-decline]")!.click();
  await until("the preview stayed", () => host.querySelector("[data-import-preview]") === null);

  const chosen = new DataTransfer();
  chosen.items.add(new File(['{"rows":[]}'], "mine.json"));
  const input = host.querySelector<HTMLInputElement>('[data-import="catalogs"] input[type=file]')!;
  input.files = chosen.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await pressImport();
  await until("nothing was imported", () => said().includes("mine.json"));
  // a Raw Crawl goes where Raw Crawls go
  expect(to("/import").map(({ pathname }) => pathname)).toEqual([expect.stringMatching(/^\/api\/catalog\/\d+\/import$/)]);
  expect(isHad("2026-invented")).toBe(false);
});

it("says why a Catalog was refused, and goes on offering it", async () => {
  imported = () => json({ reason: "stored-catalog-unreadable", warnings: [] }, 409);
  mount();
  await check();
  await choose("2026-invented");
  await pressImport();
  await says("workspaceCatalogStoredUnreadable", { year: "2025-26" });
  expect(isHad("2026-invented")).toBe(false);
});

it("imports a Requirements File, and asks before it replaces one", async () => {
  file = () => json({ content: RULES_FILE });
  held = ["invented-2027"];
  mount();
  await check();
  await choose("invented-2027");
  const answer = (which: "yes" | "no") => host.querySelector<HTMLButtonElement>(`[data-replace="${which}"]`);
  await until("it did not ask", () => answer("no") !== null);
  expect(document.activeElement).toBe(answer("no"));
  expect(to("/import")).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await until("the question stayed", () => answer("no") === null);
  expect(document.activeElement).toBe(host.querySelector('[data-import="requirements"] h2'));
  expect(to("/import")).toEqual([]);

  await choose("invented-2027");
  await until("it did not ask", () => answer("yes")?.disabled === false);
  answer("yes")!.click();
  await says("workspaceRequirementsReplaced", { program: "Invented Program", name: nameSaid("invented-2027") });
  expect(to("/import").map(({ body }) => body)).toEqual([{ name: "invented-2027.json", file: RULES_FILE }]);
  await until("it was not listed as had", () => isHad("invented-2027"));
});

it("says why a file could not be had, and imports nothing", async () => {
  file = () => json({ reason: "content-mismatch" }, 409);
  mount();
  await check();
  await choose("2026-invented");
  await says("dataMismatch");
  expect(sent.filter(({ pathname }) => /\/(import|preview)$/.test(pathname))).toEqual([]);
});

it("lists what there is in a folder that is not a Workspace, and offers none of it", async () => {
  ready = false;
  mount();
  await check();
  await says("dataFound", { count: 2 });
  const button = entry("2026-invented").querySelector("button")!;
  expect(button.disabled).toBe(true);
  expect(document.getElementById(button.getAttribute("aria-describedby")!)!.textContent).toBe(t("en", "workspaceImportOff"));
});

it.each(["en", "he"] as const)("fits a phone, with everything read and pressed from its own side, in %s", async (language) => {
  await page.viewport(390, 844);
  mount(language);
  await check();
  await says("dataFound", { count: 2 }, language);
  const section = host.querySelector<HTMLElement>("[data-data-updates]")!;
  const main = host.querySelector("main")!;
  expect(main.scrollWidth).toBeLessThanOrEqual(main.clientWidth);
  for (const part of section.querySelectorAll("button, p, li, li span")) {
    const box = part.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(390);
  }
  const start = (part: Element): number => (language === "he" ? 390 - part.getBoundingClientRect().right : part.getBoundingClientRect().left);
  expect(start(section.querySelector("button[data-check]")!)).toBeCloseTo(start(section), 0);
  const row = entry("invented-2027");
  expect(start(row.querySelector("span")!)).toBeLessThanOrEqual(start(row.querySelector("button")!));
});
