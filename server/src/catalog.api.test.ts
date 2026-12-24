import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createApi } from "./api.ts";
import { fileSystemWorkspace } from "./workspace.fs.ts";

/** The Catalog routes the Workspace screen's import uses (#460), over a real temporary folder. */
let root: string;
let api: ReturnType<typeof createApi>;
const TOKEN = "test-launch-token-long-enough-to-look-like-a-real-one";
const bearer = { Authorization: `Bearer ${TOKEN}` };

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "biu-catalog-api-"));
  api = createApi({ workspace: fileSystemWorkspace(root), token: TOKEN, changes: { changeCount: () => 0 } });
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const get = (path: string) => api.request(path, { headers: bearer });
const post = (path: string, body: unknown) =>
  api.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...bearer },
    body: JSON.stringify(body),
  });

const CRAWL = {
  rows: [
    {
      code: "89110",
      name: "מבוא למדעי המחשב",
      group: "01",
      teachers: "",
      kind: "הרצאה",
      semester: "סמסטר א'",
      day: "ג'",
      hours: "15:00 - 18:00",
    },
  ],
};

it("lists the Catalogs by Academic Year, none before there is a Workspace, and names no path", async () => {
  const none = await get("/api/catalogs");
  expect(none.status).toBe(200);
  expect(await none.json()).toEqual({ catalogs: [] });

  await post("/api/workspace", {});
  await post("/api/catalog/2027/import", CRAWL);
  await post("/api/catalog/2026/import", CRAWL);
  await writeFile(join(root, "catalogs", "notes.txt"), "not a Catalog");
  expect(await (await get("/api/catalogs")).json()).toEqual({
    catalogs: [{ academicYear: 2026 }, { academicYear: 2027 }],
  });
});

it("refuses to call a catalogs folder it cannot list empty", async () => {
  await writeFile(join(root, "catalogs"), "a file where the folder belongs");

  const answer = await get("/api/catalogs");

  expect(answer.status).toBe(409);
  expect(await answer.json()).toEqual({ reason: "workspace-refused" });
});

it("refuses a JSON object with no part of a Raw Crawl in it, and stores nothing", async () => {
  await post("/api/workspace", {});

  for (const other of [{}, { schemaVersion: 1, program: { id: "cs", name: { he: "מדעי המחשב" } }, requirements: [] }]) {
    const answer = await post("/api/catalog/2027/import", other);
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ error: "not-a-raw-crawl" });
  }
  expect(await readdir(join(root, "catalogs"))).toEqual([]);

  // a part that carries only details is one
  expect((await post("/api/catalog/2027/import", { details: {} })).status).toBe(200);
});
