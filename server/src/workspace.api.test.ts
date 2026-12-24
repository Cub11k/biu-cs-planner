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
  page = {
    ...(await vite.ssrLoadModule("/src/workspace/workspace.ts")),
    ...(await vite.ssrLoadModule("/src/workspace/imports.ts")),
  } as Page;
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

it("imports a crawl by the page's own request, and lists its year", async () => {
  await page.createWorkspace!(client);
  const row = { code: "89110", name: "מבוא", group: "01", teachers: "", kind: "הרצאה", semester: "סמסטר א'", day: "ג'", hours: "15:00 - 18:00" };

  expect(await page.importCatalog!(client, 2027, { rows: [row] })).toMatchObject({ kind: "imported", offerings: 1, groups: 1 });
  expect(await page.fetchCatalogs!(client)).toEqual({ kind: "served", held: [2027] });
  expect(await page.importCatalog!(client, 2027, ["not a crawl"])).toMatchObject({ kind: "refused", reason: "not-a-raw-crawl" });
});

it("imports a Requirements File by the page's own request, under the file's own name", async () => {
  await page.createWorkspace!(client);
  const file = { schemaVersion: 1, program: { id: "cs", name: { he: "מדעי המחשב" } }, requirements: [] };

  expect(await page.importRequirements!(client, "cs-2027", file)).toMatchObject({ kind: "imported", replaced: false });
  expect(await readdir(join(root, "requirements"))).toEqual(["cs-2027.json"]);
  expect(await page.importRequirements!(client, "cs-2027", file)).toMatchObject({ kind: "imported", replaced: true });
  expect(await page.fetchRequirements!(client)).toMatchObject({ kind: "served", held: [{ name: "cs-2027", status: "read" }] });
  expect(await page.importRequirements!(client, "x".repeat(65), file)).toMatchObject({ kind: "refused", reason: "workspace-refused" });
});
