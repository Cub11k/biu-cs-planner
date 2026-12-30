import { expect, it } from "vitest";
import { dataStatus, isDataPath, jsonSha256, parseDataIndex, sha256Hex, type DataEntry } from "./data-index.ts";

/** The Data Index (#537). Every file named here is invented. */
const HASH = "a".repeat(64);
const entry = (more: Record<string, unknown> = {}) => ({
  kind: "requirements",
  name: "invented-2027",
  path: "requirements/invented-2027.json",
  bytes: 12,
  sha256: HASH,
  ...more,
});
const index = (...files: unknown[]) => ({ schemaVersion: 1, files });

it("reads an index, and strips what it does not know", () => {
  expect(parseDataIndex(index(entry({ jsonSha256: HASH, note: "?" })))).toEqual({
    index: { schemaVersion: 1, files: [entry({ jsonSha256: HASH })] },
    warnings: [],
  });
});

it.each([
  ["absolute", "/requirements/a.json"],
  ["absolute, encoded", "%2Frequirements/a.json"],
  ["a scheme", "https://elsewhere.invalid/a.json"],
  ["a scheme, encoded", "https%3A%2F%2Felsewhere.invalid/a.json"],
  ["a scheme and no host", "data:text/a.json"],
  ["a host", "//elsewhere.invalid/a.json"],
  ["a host, encoded", "%2f%2felsewhere.invalid/a.json"],
  ["a backslash", "requirements\\a.json"],
  ["a backslash, encoded", "requirements%5Ca.json"],
  ["dots", "../a.json"],
  ["dots further in", "requirements/../../a.json"],
  ["dots, encoded", "%2e%2E/a.json"],
  ["dots, half encoded", ".%2e/a.json"],
  ["dots a URL parser joins", ".\t./a.json"],
  ["another extension", "requirements/a.js"],
  ["another extension, by a query", "requirements/a.js?.json"],
  ["another extension, by a fragment", "requirements/a.js#.json"],
  ["an encoding that is none", "requirements/%zz.json"],
  ["a space a URL parser drops", " /a.json"],
])("refuses a path with %s", (_, path) => {
  expect(isDataPath(path)).toBe(false);
  expect(parseDataIndex(index(entry({ path }), entry({ name: "kept" })))).toEqual({
    index: { schemaVersion: 1, files: [entry({ name: "kept" })] },
    warnings: [{ kind: "entry-dropped", at: "files[0]", field: "path" }],
  });
});

it.each(["a.json", "requirements/a.json", "requirements/%D7%90%20%23.json", "requirements/א.json"])("takes the path %s", (path) => {
  expect(isDataPath(path)).toBe(true);
});

it("leaves out an entry it cannot read, and a second one of a name", () => {
  const read = parseDataIndex(
    index(entry(), entry(), null, entry({ kind: "invented" }), entry({ name: "b", sha256: "no" }), entry({ name: "b", bytes: 0 }), entry({ name: "b" })),
  );
  expect(read.index?.files.map((file) => file.name)).toEqual(["invented-2027", "b"]);
  expect(read.warnings).toEqual([
    { kind: "duplicate-entry", at: "files[1]", first: "files[0]" },
    { kind: "entry-dropped", at: "files[2]" },
    { kind: "entry-dropped", at: "files[3]", field: "kind" },
    { kind: "entry-dropped", at: "files[4]", field: "sha256" },
    { kind: "entry-dropped", at: "files[5]", field: "bytes" },
  ]);
});

it.each([
  [null, { kind: "file-unreadable" }],
  ["text", { kind: "file-unreadable" }],
  [{ files: [] }, { kind: "file-unreadable" }],
  [{ schemaVersion: 1 }, { kind: "file-unreadable" }],
  [{ schemaVersion: 1, files: {} }, { kind: "file-unreadable" }],
  [{ schemaVersion: 2, files: [entry()] }, { kind: "schema-version-too-new", found: 2 }],
  [{ schemaVersion: 0, files: [] }, { kind: "schema-version-unsupported", found: 0 }],
  [JSON.parse('{"schemaVersion":1,"files":[{"__proto__":1}]}'), { kind: "unsafe-key", key: "__proto__", at: "files[0]" }],
])("refuses %j as a whole, by name", (input, warning) => {
  expect(parseDataIndex(input)).toEqual({ warnings: [warning] });
});

it("hashes bytes, and JSON however it was spelled", async () => {
  // the published test vector for "abc"
  expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  expect(await jsonSha256(JSON.parse('{ "a": [1,\n 2] }'))).toBe(await jsonSha256({ a: [1, 2] }));
  expect(await jsonSha256({ a: 1 })).not.toBe(await jsonSha256({ a: 2 }));
});

it("calls a Requirements File had when the one of its name holds the same JSON", () => {
  const listed = (more = {}) => entry(more) as DataEntry;
  const held = (json: string) => ({ catalogs: new Map(), requirements: new Map([["invented-2027", json]]) });
  expect(dataStatus(listed({ jsonSha256: HASH }), { catalogs: new Map(), requirements: new Map() })).toBe("new");
  expect(dataStatus(listed({ jsonSha256: HASH, name: "other" }), held(HASH))).toBe("new");
  expect(dataStatus(listed({ jsonSha256: HASH }), held(HASH))).toBe("had");
  expect(dataStatus(listed({ jsonSha256: HASH }), held("b".repeat(64)))).toBe("changed");
  // nothing says it is the same file
  expect(dataStatus(listed(), held(HASH))).toBe("changed");
});

const JANUARY = "2027-01-01T00:00:00.000Z";
const FEBRUARY = "2027-02-01T00:00:00.000Z";
const catalog = (more: Record<string, unknown> = {}) => ({
  kind: "catalog",
  academicYear: 2027,
  name: "2027-invented",
  path: "catalogs/2027-invented.json",
  sources: [{ query: "2027-invented", crawledAt: FEBRUARY }],
  bytes: 12,
  sha256: HASH,
  ...more,
});

it("reads Catalog entries, several of one year, and leaves out one that cannot say whether it is had", () => {
  const read = parseDataIndex(
    index(catalog(), catalog({ name: "other" }), catalog({ academicYear: 2026 }), catalog(), catalog({ sources: [] }), catalog({ sources: [{ query: "q", crawledAt: "lately" }] }), catalog({ academicYear: 20.5 })),
  );
  expect(read.index?.files).toEqual([catalog(), catalog({ name: "other" }), catalog({ academicYear: 2026 })]);
  expect(read.warnings).toEqual([
    { kind: "duplicate-entry", at: "files[3]", first: "files[0]" },
    { kind: "entry-dropped", at: "files[4]", field: "sources" },
    { kind: "entry-dropped", at: "files[5]", field: "sources.0.crawledAt" },
    { kind: "entry-dropped", at: "files[6]", field: "academicYear" },
  ]);
});

it("calls a Catalog had by every one of its sources, crawled then or later", () => {
  const two = [{ query: "a", crawledAt: FEBRUARY }, { query: "b", crawledAt: JANUARY }];
  const status = (stored: unknown, sources = two) =>
    dataStatus(catalog({ sources }) as DataEntry, { catalogs: new Map([[2027, stored as never]]), requirements: new Map() });

  expect(status(two)).toBe("had");
  expect(status([{ query: "b", crawledAt: FEBRUARY }, { query: "a", crawledAt: "2027-02-01T02:00:00+02:00" }])).toBe("had");
  expect(status([two[0]])).toBe("changed");
  expect(status([{ query: "a", crawledAt: JANUARY }, two[1]])).toBe("changed");
  // a stored source that does not say when is not known to be as new
  expect(status([{ query: "a" }, two[1]])).toBe("changed");
  expect(status([{ query: "c", crawledAt: FEBRUARY }])).toBe("new");
  expect(status("unreadable")).toBe("changed");
  expect(dataStatus(catalog({ academicYear: 2026 }) as DataEntry, { catalogs: new Map([[2027, two]]), requirements: new Map() })).toBe("new");
});
