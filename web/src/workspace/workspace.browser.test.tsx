/// <reference types="@vitest/browser-playwright" />
/**
 * The Workspace screen as a student meets it (#238): the backups listed, one restored and undone,
 * every refusal a restore can answer with said as a restore's, a backups folder that cannot be read,
 * and a folder that is not a Workspace yet, created or refused. A browser, because what is under
 * test is a click, a request and a re-render.
 *
 * The API is a fake `fetch` that keeps the snapshots and the revision, the way `server/src/api.ts`
 * does: a restore is a save, so it moves the revision and takes a snapshot of what it replaced.
 */
import type { ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../index.css";
import { AppShell } from "../AppShell.tsx";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import type { SettingsWarning } from "../settings.ts";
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
