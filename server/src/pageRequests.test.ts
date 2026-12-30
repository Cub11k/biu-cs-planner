import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createApi } from "./api.ts";
import { fileSystemWorkspace } from "./workspace.fs.ts";

/**
 * The requests the page's own client builds, through the real guard and onto a real folder (#456,
 * #460, #461). They are read from a table `web/src/workspace/imports.test.ts` holds the client to,
 * because `server` may not import `web`: written out here they would prove the route and not the page.
 */
const { requests } = JSON.parse(
  readFileSync(new URL("../../fixtures/page-requests.json", import.meta.url), "utf8"),
) as { requests: Record<string, { method: string; path: string; contentType: string; body: unknown }> };

const TOKEN = "test-launch-token-long-enough-to-look-like-a-real-one";
let parent: string;
let root: string;
let api: ReturnType<typeof createApi>;

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "biu-page-requests-"));
  root = join(parent, "planner");
  api = createApi({ workspace: fileSystemWorkspace(root), token: TOKEN, changes: { changeCount: () => 0 } });
});
afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

const send = (name: string) => {
  const { method, path, contentType, body } = requests[name]!;
  return api.request(`http://localhost:8900${path}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, Origin: "http://localhost:8900", "Content-Type": contentType },
    body: JSON.stringify(body),
  });
};

it.each([["a folder that is not there yet", false], ["an empty folder", true]])(
  "creates the Workspace Layout in %s",
  async (_, there) => {
    if (there) await mkdir(root);
    const answer = await send("createWorkspace");
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ready: true, missing: [] });
    expect((await readdir(root)).sort()).toEqual([".backups", "catalogs", "requirements"]);
  },
);

it("imports a Catalog and a Requirements File, and says when one is replaced", async () => {
  await send("createWorkspace");

  const preview = await send("previewCatalog");
  expect(preview.status).toBe(200);
  expect(await preview.json()).toMatchObject({ summary: { offerings: 1, groups: 1 } });
  expect(await readdir(join(root, "catalogs"))).toEqual([]);

  const catalog = await send("importCatalog");
  expect(catalog.status).toBe(200);
  expect(await catalog.json()).toMatchObject({ summary: { offerings: 1, groups: 1 } });
  expect(await readdir(join(root, "catalogs"))).toEqual(["2027.json"]);

  expect(await (await send("importRequirements")).json()).toMatchObject({ replaced: false });
  expect(await (await send("importRequirements")).json()).toMatchObject({ replaced: true });
  expect(await readdir(join(root, "requirements"))).toEqual(["cs-2027.json"]);
});

it("takes a published Catalog, and names a file of the data source rather than giving its address (#538)", async () => {
  await send("createWorkspace");
  // no source is configured here, so a request the route understands is refused for that and not as a bad one
  const file = await send("fetchDataFile");
  expect([file.status, await file.json()]).toEqual([409, { reason: "no-source-configured" }]);

  expect((await send("previewPublished")).status).toBe(200);
  expect(await readdir(join(root, "catalogs"))).toEqual([]);
  expect((await send("importPublished")).status).toBe(200);
  expect(await readdir(join(root, "catalogs"))).toEqual(["2027.json"]);
});
