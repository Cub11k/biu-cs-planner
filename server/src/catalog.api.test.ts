import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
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
    expect(await answer.json()).toEqual({ error: "not-a-raw-crawl", crawl: 0 });
  }
  expect((await post("/api/catalog/2027/import", [])).status).toBe(400);
  expect(await readdir(join(root, "catalogs"))).toEqual([]);

  // a part that carries only details is one
  expect((await post("/api/catalog/2027/import", { details: {} })).status).toBe(200);
});

/** Every entry under the Workspace, with a file's bytes and when each was last written. */
async function onDisk(): Promise<Record<string, unknown>> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return Object.fromEntries(
    await Promise.all(
      entries.map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        return [path, [(await stat(path)).mtimeMs, entry.isFile() ? await readFile(path, "utf8") : "folder"]];
      }),
    ),
  );
}

it("previews an import without writing a Catalog, a backup or a folder, and the import then answers the same", async () => {
  // not a Workspace yet: refused as the import is, and not made into one
  const early = await post("/api/catalog/2027/preview", CRAWL);
  expect(early.status).toBe(409);
  expect(await early.json()).toEqual({ reason: "workspace-not-ready" });
  expect(await readdir(root)).toEqual([]);

  await post("/api/workspace", {});
  await post("/api/catalog/2027/import", { rows: [{ ...CRAWL.rows[0]!, code: "88101" }] });
  const before = await onDisk();

  const preview = await post("/api/catalog/2027/preview", CRAWL);
  // and into a year with no Catalog yet, which an import would have created
  const first = await post("/api/catalog/2026/preview", CRAWL);
  expect(first.status).toBe(200);
  expect(await first.json()).not.toHaveProperty("changes");

  expect(preview.status).toBe(200);
  const previewed = (await preview.json()) as object;
  expect(previewed).toEqual({
    summary: { offerings: 2, groups: 2, meetings: 2, exams: 0 },
    warnings: [{ kind: "provenance-missing", crawl: 0 }],
    changes: [
      {
        courseNumber: "89-110",
        nameHebrew: "מבוא למדעי המחשב",
        semesters: ["fall"],
        added: [{ number: "01", lessonType: "הרצאה", meetings: [{ semester: "fall", day: "tuesday", start: "15:00", end: "18:00" }] }],
        removed: [],
        moved: [],
        offeringRemoved: false,
        examsRemoved: false,
      },
    ],
  });
  expect(await onDisk()).toEqual(before);
  expect(await (await post("/api/catalog/2027/import", CRAWL)).json()).toEqual({ ...previewed, changedVariants: [] });
});

it("refuses a preview of what the import refuses, and names no path", async () => {
  await post("/api/workspace", {});
  await writeFile(join(root, "catalogs", "2027.json"), "not a Catalog");

  const unread = await post("/api/catalog/2027/preview", CRAWL);
  expect(unread.status).toBe(409);
  const body = await unread.text();
  expect(JSON.parse(body)).toMatchObject({ reason: "stored-catalog-unreadable" });
  expect(body).not.toContain(root);

  for (const [year, sent, error] of [
    ["7", CRAWL, { error: "bad-year" }],
    ["2026", {}, { error: "not-a-raw-crawl", crawl: 0 }],
    ["2026", [CRAWL, {}], { error: "not-a-raw-crawl", crawl: 1 }],
    ["2026", [CRAWL, JSON.parse('{"rows":[],"__proto__":{}}')], { error: "unsafe-keys", crawl: 1 }],
  ] as const) {
    const refused = await post(`/api/catalog/${year}/preview`, sent);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual(error);
  }
});

it("previews and imports several Raw Crawls as one, with the counts of the result", async () => {
  await post("/api/workspace", {});
  const crawls = [CRAWL, { rows: [{ ...CRAWL.rows[0]!, code: "88101" }] }];

  const preview = await post("/api/catalog/2027/preview", crawls);
  expect(preview.status).toBe(200);
  const previewed = (await preview.json()) as object;
  expect(previewed).toMatchObject({ summary: { offerings: 2, groups: 2 } });
  expect(await readdir(join(root, "catalogs"))).toEqual([]);

  expect(await (await post("/api/catalog/2027/import", crawls)).json()).toEqual({ ...previewed, changedVariants: [] });
  expect(await readdir(join(root, "catalogs"))).toEqual(["2027.json"]);
});

it("says which of the Raw Crawls sent a Warning is about, by its place in the request and never by a name", async () => {
  await post("/api/workspace", {});
  const crawled = (day: string, code: string) => ({
    meta: { scraped_at: `2026-${day}T10:00:00.000Z` },
    rows: [{ ...CRAWL.rows[0]!, code, hours: "18:00 - 15:00" }],
  });
  // sent newest first, and merged oldest first
  const answer = await post("/api/catalog/2027/preview", [crawled("12-23", "89110"), crawled("09-13", "88101")]);
  const { warnings } = (await answer.json()) as { warnings: { courseNumber: string; crawl: number }[] };
  expect(warnings.map(({ courseNumber, crawl }) => [courseNumber, crawl])).toEqual([["88-101", 1], ["89-110", 0]]);
});

/** A Pick of the one Group CRAWL has, at the time it is at there. */
const LECTURE = {
  courseNumber: "89-110",
  lessonType: "הרצאה",
  groupNumber: "01",
  meetings: [{ semester: "fall", day: "tuesday", start: "15:00", end: "18:00" }],
};

/** CRAWL with its Group at another time, and with another Group in its place. */
const MOVED = { rows: [{ ...CRAWL.rows[0]!, hours: "08:00 - 11:00" }] };
const DROPPED = { rows: [{ ...CRAWL.rows[0]!, group: "02" }] };

it("names the Variants an import moved or dropped a Pick of, and leaves the State File byte for byte (#586)", async () => {
  await post("/api/workspace", {});
  await post("/api/catalog/2027/import", CRAWL);
  await post("/api/timetable/2027/fall/picks", LECTURE);
  const before = await readFile(join(root, "me.state.json"));

  const moved = await (await post("/api/catalog/2027/import", MOVED)).json();
  expect(moved).toMatchObject({ changedVariants: [{ semester: "fall", name: "A", position: 0, moved: true, gone: false }] });
  const dropped = await (await post("/api/catalog/2027/import", DROPPED)).json();
  expect(dropped).toMatchObject({ changedVariants: [{ semester: "fall", name: "A", position: 0, moved: false, gone: true }] });
  // another year's Catalog is not what these Picks are of
  expect(await (await post("/api/catalog/2026/import", MOVED)).json()).toMatchObject({ changedVariants: [] });

  expect(await readFile(join(root, "me.state.json"))).toEqual(before);
  // and no backup of it, which a save would have left
  expect(await readdir(join(root, ".backups"))).toEqual([]);
});

it("takes a moved Pick's new times from the Catalog and not from the request, and one undo puts them back (#586)", async () => {
  await post("/api/workspace", {});
  await post("/api/catalog/2027/import", CRAWL);
  await post("/api/timetable/2027/fall/picks", LECTURE);
  await post("/api/catalog/2027/import", MOVED);
  const read = async () => (await (await get("/api/timetable/2027/fall")).json()) as { version: string; picks: unknown; pickChanges: unknown };
  const was = await read();
  const after = [{ ...LECTURE.meetings[0]!, start: "08:00", end: "11:00" }];
  expect(was).toMatchObject({ picks: [LECTURE], pickChanges: [{ kind: "moved", before: LECTURE.meetings, after }] });

  const NEW_TIMES = "/api/timetable/2027/fall/picks/new-times";
  expect((await post(NEW_TIMES, { slot: { courseNumber: 1 }, basedOn: was.version })).status).toBe(400);
  const { courseNumber, lessonType } = LECTURE;
  const taken = await post(NEW_TIMES, {
    slot: { courseNumber, lessonType, meetings: [] },
    variant: "A",
    meetings: [],
    basedOn: was.version,
  });
  expect(taken.status).toBe(200);
  const now = (await taken.json()) as typeof was;
  expect(now).toMatchObject({ picks: [{ ...LECTURE, meetings: after }], pickChanges: [] });

  expect((await post("/api/history/undo", { basedOn: now.version })).status).toBe(200);
  expect(await read()).toMatchObject({ picks: was.picks, pickChanges: was.pickChanges });

  // and the same of every moved Pick, with no slot named
  const all = (await (await post(NEW_TIMES, { basedOn: (await read()).version })).json()) as typeof was;
  expect(all).toMatchObject({ picks: [{ ...LECTURE, meetings: after }], pickChanges: [] });
  await post("/api/history/undo", { basedOn: all.version });
  expect(await read()).toMatchObject({ picks: was.picks, pickChanges: was.pickChanges });
});
