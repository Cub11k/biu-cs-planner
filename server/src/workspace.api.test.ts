import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { createApi } from "./api.ts";
import { fileSystemWorkspace } from "./workspace.fs.ts";

/**
 * What the page's own client sends, through the real guard and onto a real folder (#467). A test
 * that writes its request out by hand proves the route and not the page: every server test posted
 * `{}` to `/api/workspace` while the page posted no body and was answered 415 (#456).
 *
 * The page's modules are loaded by Vite, off disk, as `./ui.test.ts` builds the page: a test may
 * drive `web`'s toolchain and may not import its source (`tools/pr-review/layering.ts`, #210).
 */
const WEB = fileURLToPath(new URL("../../web", import.meta.url));
const TOKEN = "test-launch-token-long-enough-to-look-like-a-real-one";

type Page = Record<string, (...given: unknown[]) => Promise<unknown>>;
let page: Page;
let createApiClient: (token: () => string, fetchImpl: typeof fetch) => unknown;
let closeVite: () => Promise<void>;

let parent: string;
let root: string;
/** The page's client, whose requests go to the guarded API as a browser on this origin sends them. */
let client: unknown;

beforeAll(async () => {
  const { createServer } = await import("vite");
  const vite = await createServer({
    root: WEB,
    logLevel: "warn",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  closeVite = () => vite.close();
  ({ createApiClient } = (await vite.ssrLoadModule("/src/api.ts")) as { createApiClient: typeof createApiClient });
  page = (await vite.ssrLoadModule("/src/workspace/workspace.ts")) as Page;
}, 60_000);
afterAll(() => closeVite());

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "biu-workspace-api-"));
  // not made: a Workspace path that does not exist yet
  root = join(parent, "planner");
  const api = createApi({ workspace: fileSystemWorkspace(root), token: TOKEN, changes: { changeCount: () => 0 } });
  const origin = "http://localhost:8900";
  client = createApiClient(
    () => TOKEN,
    (async (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Origin", origin);
      return api.request(new URL(String(input), origin).href, { ...init, headers });
    }) as typeof fetch,
  );
});
afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

it("creates the Workspace Layout for the page's own request, in a folder that is not there and in an empty one", async () => {
  const created = { kind: "created", status: { ready: true, missing: [] } };

  expect(await page.createWorkspace!(client)).toEqual(created);
  expect((await readdir(root)).sort()).toEqual([".backups", "catalogs", "requirements"]);

  for (const part of await readdir(root)) await rm(join(root, part), { recursive: true });
  expect(await page.createWorkspace!(client)).toEqual(created);
  expect((await readdir(root)).sort()).toEqual([".backups", "catalogs", "requirements"]);
  expect(await page.fetchWorkspaceStatus!(client)).toEqual({ kind: "served", status: created.status });
});
