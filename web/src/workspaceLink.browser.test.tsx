/// <reference types="@vitest/browser-playwright" />
/**
 * The link from a sentence saying data is missing to the Workspace screen (#464), inside the shell
 * that has to follow it: by mouse and by keyboard, in both languages, without loading the page again.
 */
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import "./index.css";
import { AppShell, type ScreenDefinition } from "./AppShell.tsx";
import { t, type Language } from "./i18n/strings.ts";
import { CatalogNotice } from "./timetable/CatalogPane.tsx";
import { WORKSPACE_SCREEN } from "./workspace/WorkspaceScreen.tsx";

const realFetch = globalThis.fetch;
const startedAt = location.pathname;
let host: HTMLElement;
let root: Root;

const screens = (warnings: Parameters<typeof CatalogNotice>[0]["warnings"]): ScreenDefinition[] => [
  {
    path: "/",
    label: "timetable",
    render: ({ language }) => <CatalogNotice language={language} academicYear="2026-27" warnings={warnings} />,
  },
  { ...WORKSPACE_SCREEN, render: () => <p data-workspace-screen>here</p> },
];

beforeEach(() => {
  globalThis.fetch = (async () => new Response(JSON.stringify({ canUndo: false, canRedo: false }))) as typeof fetch;
  history.replaceState(null, "", "/");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
  globalThis.fetch = realFetch;
  history.replaceState(null, "", startedAt);
});

const link = () => host.querySelector<HTMLAnchorElement>("a[data-workspace-link]");

async function mount(language: Language, warnings: Parameters<typeof screens>[0]): Promise<void> {
  root.render(<AppShell screens={screens(warnings)} language={language} onLanguage={() => {}} />);
  await vi.waitFor(() => expect(host.textContent).toContain("2026-27"));
}

it.each([
  { language: "en", by: "mouse" },
  { language: "he", by: "keyboard" },
] as const)("opens the Workspace screen in $language by $by, and back returns", async ({ language, by }) => {
  await mount(language, [{ kind: "no-catalog-for-year", academicYear: 2027 }]);
  expect(link()!.textContent).toBe(t(language, "openWorkspaceScreen"));

  if (by === "mouse") link()!.click();
  else {
    link()!.focus();
    await userEvent.keyboard("{Enter}");
  }

  await vi.waitFor(() => expect(host.querySelector("[data-workspace-screen]")).not.toBeNull());
  expect(location.pathname).toBe("/workspace");
  history.back();
  await vi.waitFor(() => expect(link()).not.toBeNull());
});

it("offers no link for a Catalog that is there and could not be read", async () => {
  await mount("en", [{ kind: "schema-version-too-new", found: 2 }]);
  expect(link()).toBeNull();
});
