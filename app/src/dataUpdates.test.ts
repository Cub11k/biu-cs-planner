import { expect, it } from "vitest";
import { jsonSha256, type Catalog, type DataEntry, type DataIndex } from "@biu-cs-planner/core";
import { importCatalog } from "./catalog.ts";
import { dataUpdates } from "./dataUpdates.ts";
import { importRequirementsFile } from "./requirements.ts";
import { memoryWorkspace } from "./workspace.memory.ts";
import { WorkspaceRefusedError, type Workspace } from "./workspace.ts";

/** What of a Data Index a Workspace does not have (#537). The Programs and Courses are invented. */
const RULES = { schemaVersion: 1, program: { id: "invented", name: { he: "תוכנית מומצאת" } }, requirements: [] };
const JANUARY = "2027-01-01T00:00:00.000Z";
const FEBRUARY = "2027-02-01T00:00:00.000Z";
const file = { path: "a.json", bytes: 1, sha256: "a".repeat(64) };

const rules = async (name: string): Promise<DataEntry> => ({ kind: "requirements", name, ...file, jsonSha256: await jsonSha256(RULES) });
const crawled = (name: string, ...dates: string[]): DataEntry => ({
  kind: "catalog", academicYear: 2027, name, ...file, sources: dates.map((crawledAt, at) => ({ query: `query-${at}`, crawledAt })),
});
const listing = (...files: DataEntry[]): DataIndex => ({ schemaVersion: 1, files });

const statuses = async (workspace: Workspace, index: DataIndex) => {
  const answer = await dataUpdates(workspace, index);
  return answer.kind === "served" ? Object.fromEntries(answer.entries.map((entry) => [entry.name, entry.status])) : answer;
};

it("says a Requirements File is new, had once imported, and changed when the stored one differs", async () => {
  const workspace = memoryWorkspace({ created: true });
  workspace.seed({ kind: "requirements", name: "older" }, { ...RULES, courses: [] });
  const index = listing(await rules("invented"), await rules("older"), await rules("no/name"));
  expect(await statuses(workspace, index)).toEqual({ invented: "new", older: "changed", "no/name": "new" });
  await importRequirementsFile(workspace, "invented", RULES);
  expect(await statuses(workspace, index)).toEqual({ invented: "had", older: "changed", "no/name": "new" });
});

it("says a Catalog is had once imported, and so is one with older sources of the same queries", async () => {
  const workspace = memoryWorkspace({ created: true });
  const index = listing(crawled("now", FEBRUARY), crawled("before", JANUARY), crawled("wider", FEBRUARY, FEBRUARY));
  expect(await statuses(workspace, index)).toEqual({ now: "new", before: "new", wider: "new" });

  const catalog: Catalog = { schemaVersion: 1, academicYear: 2027, sources: [{ query: "query-0", crawledAt: FEBRUARY }], offerings: [] };
  await importCatalog(workspace, catalog);
  expect(await statuses(workspace, index)).toEqual({ now: "had", before: "had", wider: "changed" });
});

it("still says a newer Catalog is had after an older one replaced its data, and importing it again puts that back (#549, #555)", async () => {
  const workspace = memoryWorkspace({ created: true });
  const index = listing(crawled("newer", FEBRUARY), crawled("older", JANUARY));
  const published = (crawledAt: string, group: string): Catalog => ({
    schemaVersion: 1,
    academicYear: 2027,
    sources: [{ query: "query-0", crawledAt }],
    offerings: [
      {
        courseNumber: "89-110",
        nameHebrew: "קורס מומצא",
        credits: { known: true, total: 4 },
        semesters: ["fall"],
        groups: [{ number: group, lessonType: "הרצאה", lecturers: [], meetings: [] }],
        exams: { known: false, sittings: [] },
      },
    ],
  });
  const groups = async () => {
    const stored = await workspace.read({ kind: "catalog", academicYear: 2027 });
    return (stored as { offerings: Catalog["offerings"] }).offerings.flatMap((offering) => offering.groups.map((group) => group.number));
  };

  await importCatalog(workspace, published(FEBRUARY, "02"));
  await importCatalog(workspace, published(JANUARY, "01"));
  expect(await groups()).toEqual(["01"]);
  expect(await statuses(workspace, index)).toEqual({ newer: "had", older: "had" });

  await importCatalog(workspace, published(FEBRUARY, "02"));
  expect(await groups()).toEqual(["02"]);
  expect(await statuses(workspace, index)).toEqual({ newer: "had", older: "had" });
});

it("does not call a Catalog new or had over a stored one it cannot read", async () => {
  const workspace = memoryWorkspace({ created: true });
  workspace.seed({ kind: "catalog", academicYear: 2027 }, { schemaVersion: 99 });
  expect(await statuses(workspace, listing(crawled("now", FEBRUARY)))).toEqual({ now: "changed" });
});

it("names no path in what it serves, and dates a Catalog by its newest crawl", async () => {
  expect(await dataUpdates(memoryWorkspace(), listing(crawled("now", JANUARY, FEBRUARY), await rules("invented")))).toEqual({
    kind: "served",
    entries: [
      { kind: "catalog", academicYear: 2027, name: "now", crawledAt: FEBRUARY, status: "new" },
      { kind: "requirements", name: "invented", status: "new" },
    ],
  });
});

it("says nothing is new or had when the Workspace refuses a read", async () => {
  const workspace = memoryWorkspace({ created: true });
  workspace.read = async () => {
    throw new WorkspaceRefusedError({ reason: "unreadable", subject: { kind: "requirements", name: "invented" } } as never, "refused");
  };
  expect(await dataUpdates(workspace, listing(await rules("invented")))).toEqual({ kind: "refused", reason: "workspace-refused" });
});
