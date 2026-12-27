import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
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

/** Pictures of the screens for a person to look at (#466), compared with nothing. CI keeps the folder. */
const PICTURES = ".vitest/screens";

export type App = {
  page: Page;
  /** Stops the server and starts it again on the same Workspace, with the page closed meanwhile. */
  restart: () => Promise<void>;
  /** Leaves a picture of the page as it is now in `PICTURES`, in each color scheme. */
  picture: (name: string) => Promise<void>;
  /** The State File as it is on disk now. */
  stateFile: () => Promise<any>;
};

/**
 * One student's app for the length of one flow: the built CLI on a Workspace of its own, with its
 * own config folder for the launch token, and a Chromium page opened at the URL it prints.
 *
 * The flow fails on any page error, console error or refused request, whatever else it asserted. A
 * failure leaves a screenshot in `SCREENSHOTS`.
 *
 * `emptyFolder` starts on a folder holding nothing, where otherwise the files of `data.ts` are in place.
 * `locale` is the browser's, which the page takes its language from until the student chooses one.
 */
export async function withApp(
  flow: (app: App) => Promise<void>,
  { emptyFolder = false, locale = "en-US" }: { emptyFolder?: boolean; locale?: string } = {},
): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), "biu-e2e-"));
  const workspace = join(folder, "workspace");
  await mkdir(workspace);
  if (!emptyFolder) {
    for (const part of ["catalogs", "requirements", ".backups"]) await mkdir(join(workspace, part));
    await writeFile(join(workspace, "catalogs", `${CATALOG.academicYear}.json`), JSON.stringify(CATALOG));
    await writeFile(join(workspace, "requirements", `${REQUIREMENTS_NAME}.json`), JSON.stringify(REQUIREMENTS));
  }

  const config = join(folder, "config");
  const start = (): ChildProcess =>
    spawn(process.execPath, [CLI, "--workspace", workspace, "--no-open"], {
      // both of the variables `userConfigDirectory` reads: the student's own launch token is never touched
      env: { ...process.env, XDG_CONFIG_HOME: config, APPDATA: config },
    });
  let server = start();
  // an interrupted run ends its workers with SIGTERM, which no `finally` sees
  const interrupted = (): never => {
    server.kill();
    process.exit(143);
  };
  process.once("SIGTERM", interrupted);
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext({ locale, viewport: { width: 1440, height: 900 } });
    await context.clock.setFixedTime(TODAY);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);

    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
    /** A 404 is how the app says a year has no Catalog, and is no failure in a flow that starts without one. */
    const noCatalog = (url: string): boolean => {
      const year = /\/api\/catalog\/(\d+)\/offerings\b/.exec(url)?.[1];
      return emptyFolder && year !== undefined && !existsSync(join(workspace, "catalogs", `${year}.json`));
    };
    page.on("console", (message) => {
      if (message.type() === "error" && !noCatalog(message.location().url)) problems.push(`console error: ${message.text()}`);
    });
    page.on("response", (response) => {
      if (response.status() < 400 || (response.status() === 404 && noCatalog(response.url()))) return;
      problems.push(`refused: ${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`);
    });

    const run = async (): Promise<void> => {
      await page.goto(await launchUrl(server));
      await flow({
        page,
        restart: async () => {
          // a page left open would go on asking a server that is not there
          await page.goto("about:blank");
          await stop(server);
          server = start();
          await page.goto(await launchUrl(server));
        },
        picture: async (name) => {
          for (const colorScheme of ["dark", "light"] as const) {
            await page.emulateMedia({ colorScheme });
            await page.screenshot({ path: `${PICTURES}/${name}-${colorScheme}.png`, animations: "disabled" });
          }
        },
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
    await stop(server);
    await rm(folder, { recursive: true, force: true });
  }
}

async function stop(server: ChildProcess): Promise<void> {
  if (server.exitCode === null && server.kill()) await new Promise((stopped) => server.once("exit", stopped));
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
