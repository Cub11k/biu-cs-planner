import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MAX_DATA_FILE_BYTES, parseDataIndex } from "@biu-cs-planner/core";
import { buildDataIndex } from "./data-index.ts";

/** Building a Data Index (#537) from a folder of invented files. */
let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "biu-data-index-"));
  await mkdir(join(folder, "catalogs"));
  await mkdir(join(folder, "requirements"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const put = (path: string, content: unknown) =>
  writeFile(join(folder, path), typeof content === "string" ? content : JSON.stringify(content, null, 4));

const RULES = { schemaVersion: 1, program: { id: "invented", name: { he: "תוכנית מומצאת" } }, requirements: [] };
const SOURCE = { query: "2027-invented", crawledAt: "2027-01-01T00:00:00.000Z" };
const CATALOG = { schemaVersion: 1, academicYear: 2027, sources: [{ ...SOURCE, crawlerVersion: "invented.js" }], offerings: [] };

it("lists each file, the same bytes each time, and the app reads the index with no Warnings", async () => {
  await put("catalogs/2027-invented.json", CATALOG);
  await put("requirements/b.json", RULES);
  await put("requirements/תוכנית #1.json", { ...RULES, courses: [{ number: "89-110" }] });
  await put("requirements/notes.txt", "not listed");

  const built = await buildDataIndex(folder);
  expect(built.problems).toEqual([]);
  expect(built.warnings).toEqual([expect.stringContaining("course-credits-missing")]);
  expect((await buildDataIndex(folder)).index).toBe(built.index);

  const { index, warnings } = parseDataIndex(JSON.parse(built.index!));
  expect(warnings).toEqual([]);
  expect(index!.files).toMatchObject([
    { kind: "catalog", name: "2027-invented", academicYear: 2027, sources: [SOURCE], path: "catalogs/2027-invented.json" },
    { kind: "requirements", name: "b", bytes: (await readFile(join(folder, "requirements", "b.json"))).byteLength },
    { kind: "requirements", name: "תוכנית #1" },
  ]);
  // where `fetch` would look for it
  expect(decodeURIComponent(new URL(index!.files[2]!.path, "https://data.invalid/x/index.json").pathname)).toBe("/x/requirements/תוכנית #1.json");
});

it.each([
  ["a file that is not JSON", "requirements/broken.json", "{", "not JSON"],
  ["a file of another kind", "requirements/other.json", CATALOG, "not a Requirements File"],
  ["a file that is no Catalog", "catalogs/other.json", RULES, "not a Catalog"],
  ["a Catalog of no source", "catalogs/a.json", { ...CATALOG, sources: [] }, "a source lacks"],
  ["a Catalog with a source that does not say when", "catalogs/a.json", { ...CATALOG, sources: [SOURCE, { query: "q" }] }, "a source lacks"],
  ["a Catalog with a source that does not say what", "catalogs/a.json", { ...CATALOG, sources: [{ crawledAt: SOURCE.crawledAt }] }, "a source lacks"],
  ["a Catalog whose source says when in words", "catalogs/a.json", { ...CATALOG, sources: [{ ...SOURCE, crawledAt: "lately" }] }, "would not take"],
  ["a Catalog with a name the app refuses", "catalogs/a.json", '{"__proto__":{}}', "refuses a name"],
  ["a Requirements File the app takes under no such name", "requirements/con.json", RULES, "of that name"],
  ["a name the index may not hold", "requirements/a..b.json", RULES, "would not take"],
  ["a file too large to import", "requirements/large.json", " ".repeat(MAX_DATA_FILE_BYTES + 1), "larger than"],
])("builds nothing over %s, and names it", async (_, path, content, why) => {
  await put("requirements/good.json", RULES);
  await put(path, content);
  const built = await buildDataIndex(folder);
  expect(built.index).toBeUndefined();
  expect(built.problems[0]).toContain(path);
  expect(built.problems[0]).toContain(why);
});

it("writes index.json from the command line, and leaves the one there when it cannot build another", async () => {
  const run = () => promisify(execFile)(process.execPath, [fileURLToPath(new URL("./main.ts", import.meta.url)), folder]);
  await expect(run()).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("no .json files") });
  expect(await readdir(folder)).toEqual(["catalogs", "requirements"]);

  await put("requirements/a.json", RULES);
  await run();
  const written = await readFile(join(folder, "index.json"), "utf8");
  expect(written).toBe((await buildDataIndex(folder)).index);

  await put("requirements/broken.json", "{");
  await expect(run()).rejects.toMatchObject({ code: 1 });
  expect(await readFile(join(folder, "index.json"), "utf8")).toBe(written);
}, 30_000);
