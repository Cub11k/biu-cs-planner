import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";
import { expect as playwrightExpect } from "playwright/test";
import { expect } from "vitest";
import { CATALOG, REQUIREMENTS, REQUIREMENTS_NAME } from "./data.ts";

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

/** Where a failing Vitest browser test leaves its screenshot too, so CI keeps both. Relative to the root. */
const SCREENSHOTS = ".vitest/attachments/failure-screenshots/e2e";

/** Registration for the Fall of 2026-27, so the screens open on `CATALOG`'s year whenever this runs. */
const TODAY = new Date("2026-10-20T10:00:00");

/**
 * Playwright's `expect`, which waits for what the page shows. Longer than its own five seconds,
 * because a slow machine is not a failure.
 */
export const see = playwrightExpect.configure({ timeout: 15_000 });

/** Inside the project's `testTimeout`, because Vitest's own timeout would skip the screenshot and the clean-up. */
const DEADLINE_MS = 45_000;

export type App = {
  page: Page;
  /** The State File as it is on disk now. */
  stateFile: () => Promise<any>;
};

/**
 * One student's app for the length of one flow: the built CLI on a Workspace of its own, with its
 * own config folder for the launch token, and a Chromium page opened at the URL it prints.
 *
 * The flow fails on any page error, console error or refused request, whatever else it asserted. A
 * failure leaves a screenshot in `SCREENSHOTS`.
 */
export async function withApp(flow: (app: App) => Promise<void>): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), "biu-e2e-"));
  const workspace = join(folder, "workspace");
  for (const part of ["catalogs", "requirements", ".backups"]) await mkdir(join(workspace, part), { recursive: true });
  await writeFile(join(workspace, "catalogs", `${CATALOG.academicYear}.json`), JSON.stringify(CATALOG));
  await writeFile(join(workspace, "requirements", `${REQUIREMENTS_NAME}.json`), JSON.stringify(REQUIREMENTS));

  const config = join(folder, "config");
  const server = spawn(process.execPath, [CLI, "--workspace", workspace, "--no-open"], {
    // both of the variables `userConfigDirectory` reads: the student's own launch token is never touched
    env: { ...process.env, XDG_CONFIG_HOME: config, APPDATA: config },
  });
  // an interrupted run ends its workers with SIGTERM, which no `finally` sees
  const interrupted = (): never => {
    server.kill();
    process.exit(143);
  };
  process.once("SIGTERM", interrupted);
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext({ locale: "en-US", viewport: { width: 1440, height: 900 } });
    await context.clock.setFixedTime(TODAY);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);

    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(`console error: ${message.text()}`);
    });
    page.on("response", (response) => {
      if (response.status() < 400) return;
      problems.push(`refused: ${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`);
    });

    const run = async (): Promise<void> => {
      await page.goto(await launchUrl(server));
      await flow({
        page,
        stateFile: async () => JSON.parse(await readFile(join(workspace, "me.state.json"), "utf8")),
      });
      expect(problems).toEqual([]);
    };
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, late) => {
      timer = setTimeout(() => late(new Error(`the flow was not done in ${DEADLINE_MS} ms`)), DEADLINE_MS);
    });

    try {
      await Promise.race([run(), deadline]);
    } catch (error) {
      const name = expect.getState().currentTestName ?? "flow";
      const screenshot = `${SCREENSHOTS}/${name.replace(/[^a-z0-9]+/gi, "-")}.png`;
      // the second is the line `npm run test:repeat` finds a failure's screenshot by
      console.error([`Failure screenshot:`, `  - ${screenshot}`, ...problems].join("\n"));
      // a crashed page cannot be drawn, and must not hide why the flow failed
      await page.screenshot({ path: screenshot }).catch((undrawn: Error) => console.error(undrawn.message));
      throw error;
    } finally {
      clearTimeout(timer);
    }
  } finally {
    await browser?.close();
    process.off("SIGTERM", interrupted);
    if (server.exitCode === null && server.kill()) await new Promise((stopped) => server.once("exit", stopped));
    await rm(folder, { recursive: true, force: true });
  }
}

/** The URL the server prints once it is listening, launch token included. */
function launchUrl(server: ChildProcess): Promise<string> {
  return new Promise((found, failed) => {
    let printed = "";
    const read = (chunk: Buffer): void => {
      printed += String(chunk);
      const url = /^biu-cs-planner: (http\S+)$/m.exec(printed)?.[1];
      if (url !== undefined) found(url);
    };
    server.stdout?.on("data", read);
    server.stderr?.on("data", read);
    server.once("error", failed);
    server.once("exit", () => failed(new Error(`the server stopped before it printed its URL:\n${printed}`)));
  });
}
