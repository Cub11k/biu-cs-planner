import { expect, it } from "vitest";
import { memoryWorkspace, type MemoryWorkspace } from "./workspace.memory.ts";
import type { Catalog } from "@biu-cs-planner/core";
import { importCatalog, importCrawl, previewCatalog, previewCrawl } from "./catalog.ts";
import { WorkspaceRefusedError, type Workspace } from "./workspace.ts";

const CRAWL = {
  rows: [
    {
      code: "89110",
      name: "מבוא למדעי המחשב",
      group: "01",
      teachers: "פרופ' אלמונית בדויה",
      kind: "הרצאה",
      semester: "סמסטר א'",
      day: "ג'",
      hours: "15:00 - 18:00",
      lid: "900101",
    },
  ],
  details: {},
};

it("imports a Raw Crawl and stores a Catalog that reads back", async () => {
  const workspace = memoryWorkspace({ created: true });

  const result = await importCrawl(workspace, [CRAWL], { academicYear: 2027 });

  expect(result.stored).toBe(true);
  expect(result.stored && result.summary).toEqual({ offerings: 1, groups: 1, meetings: 1, exams: 0 });
  expect(workspace.written()).toEqual([{ kind: "catalog", academicYear: 2027 }]);

  const onDisk = await workspace.read({ kind: "catalog", academicYear: 2027 });
  expect(onDisk).toMatchObject({
    academicYear: 2027,
    offerings: [{ courseNumber: "89-110" }],
  });
});

it("refuses to import into a folder that is not a Workspace yet, and writes nothing", async () => {
  const workspace = memoryWorkspace();

  const result = await importCrawl(workspace, [CRAWL], { academicYear: 2027 });

  expect(result.stored).toBe(false);
  expect(result.stored === false && result.reason).toBe("workspace-not-ready");
  expect(workspace.written()).toEqual([]);
});

it("merges into the Catalog already stored for that year", async () => {
  const workspace = memoryWorkspace({ created: true });
  await importCrawl(workspace, [CRAWL], { academicYear: 2027 });

  // The part re-carries the lecture beside the tirgul it brings. A part speaks for the
  // Offerings it carries rows for (ADR-0011), so one naming the tirgul alone would be saying
  // the lecture is gone rather than adding to it.
  const tirgul = {
    rows: [
      CRAWL.rows[0]!,
      { ...CRAWL.rows[0]!, group: "03", kind: "תרגיל", hours: "18:00 - 20:00", lid: "900111" },
    ],
  };
  const result = await importCrawl(workspace, [tirgul], { academicYear: 2027 });

  expect(result.stored).toBe(true);
  // one Offering, now with both Groups: the second import did not replace the first
  expect(result.stored && result.summary).toEqual({
    offerings: 1,
    groups: 2,
    meetings: 2,
    exams: 0,
  });
});

it("refuses to overwrite a stored Catalog it cannot read, rather than losing it", async () => {
  const workspace = memoryWorkspace({ created: true });
  workspace.seed({ kind: "catalog", academicYear: 2027 }, { hand: "edited badly" });

  const result = await importCrawl(workspace, [CRAWL], { academicYear: 2027 });

  expect(result.stored).toBe(false);
  expect(result.stored === false && result.reason).toBe("stored-catalog-unreadable");
  expect(workspace.written()).toEqual([]);
});

/**
 * The port's third answer to a read: not the bytes and not absence, but a file that is there
 * whose bytes cannot be got at — a mode bit, a directory in its place, failing hardware (#109).
 *
 * The refusal is injected rather than produced, as `cannotBeRead` in `./edit.test.ts` injects
 * it and for the same reason: the double has no unreadable files and is deliberately given no
 * knob for one, so what is under test here is the mapping, and the adapter that raises it for
 * real is tested against a real folder (`server/src/workspace.fs.test.ts`).
 */
const cannotBeRead = (workspace: MemoryWorkspace): Workspace => ({
  ...workspace,
  read: () =>
    Promise.reject(
      new WorkspaceRefusedError(
        { reason: "unreadable", subject: { kind: "catalog", academicYear: 2027 } },
        "refusing the Catalog for the Academic Year 2027: it is there and cannot be read (EISDIR)",
      ),
    ),
});

/**
 * #116 where it reaches this use case, and #130's third ask.
 *
 * The test above is a stored Catalog whose **bytes** are not a Catalog. This one is a stored
 * Catalog the port refuses outright, which used to come back as `undefined` — indistinguishable
 * from a year with no Catalog at all — so the import merged into nothing and wrote the result
 * over a year's Offerings it had never read. The hole was closed in the adapter and in the port's
 * contract; until now this use case's own test file said nothing about it, so nothing here
 * failed if the `catch` above `parseCatalogFile` were dropped.
 */
it("refuses an import when the stored Catalog cannot be read at all, and writes nothing", async () => {
  const workspace = memoryWorkspace({ created: true });

  const result = await importCrawl(cannotBeRead(workspace), [CRAWL], { academicYear: 2027 });

  expect(result.stored).toBe(false);
  expect(result.stored === false && result.reason).toBe("workspace-refused");
  // and nothing was merged into nothing and written over it
  expect(workspace.written()).toEqual([]);
});

/** #478: the student reads this and then says whether to import, so it must write nothing. */
it("previews what an import would leave, merged into the Catalog that is there, and writes nothing", async () => {
  const workspace = memoryWorkspace({ created: true });
  const other = { rows: [{ ...CRAWL.rows[0]!, code: "88101", lid: "1" }] };
  await importCrawl(workspace, [other], { academicYear: 2027 });
  const before = await workspace.read({ kind: "catalog", academicYear: 2027 });
  const written = workspace.written().length;

  const preview = await previewCrawl(workspace, [CRAWL], { academicYear: 2027 });

  expect(preview).toEqual({
    summary: { offerings: 2, groups: 2, meetings: 2, exams: 0 },
    warnings: [{ kind: "provenance-missing", crawl: 0 }],
    changes: [expect.objectContaining({ courseNumber: "89-110", added: [expect.objectContaining({ number: "01" })] })],
  });
  expect(workspace.written()).toHaveLength(written);
  expect(await workspace.read({ kind: "catalog", academicYear: 2027 })).toEqual(before);
});

it("says no changes of a year's first Catalog, where every Group would be one", async () => {
  const workspace = memoryWorkspace({ created: true });
  expect(await previewCrawl(workspace, [CRAWL], { academicYear: 2027 })).not.toHaveProperty("changes");
  await importCrawl(workspace, [CRAWL], { academicYear: 2027 });
  expect(await previewCrawl(workspace, [CRAWL], { academicYear: 2027 })).toMatchObject({ changes: [] });
});

it("imports into the Catalog as it stands then, not as it stood at the preview, and counts what is really there", async () => {
  const workspace = memoryWorkspace({ created: true });
  expect(await previewCrawl(workspace, [CRAWL], { academicYear: 2027 })).toMatchObject({ summary: { offerings: 1 } });

  // another crawl of the year lands between the preview and the confirmation
  await importCrawl(workspace, [{ rows: [{ ...CRAWL.rows[0]!, code: "88101", lid: "1" }] }], { academicYear: 2027 });

  expect(await importCrawl(workspace, [CRAWL], { academicYear: 2027 })).toMatchObject({ stored: true, summary: { offerings: 2 } });
  expect(await workspace.read({ kind: "catalog", academicYear: 2027 })).toMatchObject({
    offerings: expect.arrayContaining([
      expect.objectContaining({ courseNumber: "88-101" }),
      expect.objectContaining({ courseNumber: "89-110" }),
    ]),
  });
});

it("warns of a Raw Crawl older than the stored one before it is confirmed, and imports it all the same (#551)", async () => {
  const workspace = memoryWorkspace({ created: true });
  const crawled = (scraped_at: string) => ({ ...CRAWL, meta: { label: "2027-cs", scraped_at } });
  const [january, february] = ["2027-01-01T00:00:00.000Z", "2027-02-01T00:00:00.000Z"];
  await importCrawl(workspace, [crawled(february)], { academicYear: 2027 });
  const older = { kind: "source-older", query: "2027-cs", crawledAt: january, stored: february, crawl: 0 };
  expect(await previewCrawl(workspace, [crawled(january)], { academicYear: 2027 })).toMatchObject({ warnings: [older] });
  expect(await importCrawl(workspace, [crawled(january)], { academicYear: 2027 })).toMatchObject({ stored: true, warnings: [older] });
});

it("refuses a preview for every reason its import would be refused before writing", async () => {
  expect(await previewCrawl(memoryWorkspace(), [CRAWL], { academicYear: 2027 })).toEqual({ stored: false, reason: "workspace-not-ready" });

  const workspace = memoryWorkspace({ created: true });
  expect(await previewCrawl(cannotBeRead(workspace), [CRAWL], { academicYear: 2027 })).toEqual({ stored: false, reason: "workspace-refused" });
  workspace.seed({ kind: "catalog", academicYear: 2027 }, { hand: "edited badly" });
  expect(await previewCrawl(workspace, [CRAWL], { academicYear: 2027 })).toMatchObject({ stored: false, reason: "stored-catalog-unreadable" });
});

it("writes several crawls once, so a write that is refused leaves none of them", async () => {
  const workspace = memoryWorkspace({ created: true });
  const maths = { rows: [{ ...CRAWL.rows[0]!, code: "88101", lid: "1" }] };
  const refused: Workspace = {
    ...workspace,
    write: () =>
      Promise.reject(new WorkspaceRefusedError({ reason: "unwritable", subject: { kind: "catalog", academicYear: 2027 } }, "refused")),
  };
  expect(await importCrawl(refused, [CRAWL, maths], { academicYear: 2027 })).toEqual({ stored: false, reason: "workspace-refused" });
  expect(workspace.written()).toEqual([]);

  expect(await importCrawl(workspace, [CRAWL, maths], { academicYear: 2027 })).toMatchObject({ stored: true, summary: { offerings: 2 } });
  expect(workspace.written()).toHaveLength(1);
});

/** A published Catalog of another department than `CRAWL`'s (#538). */
const PUBLISHED: Catalog = {
  schemaVersion: 1,
  academicYear: 2027,
  sources: [{ query: "2027-maths", crawledAt: "2027-01-01T00:00:00.000Z" }],
  offerings: [
    { courseNumber: "88-100", nameHebrew: "קורס מומצא", credits: { known: false }, semesters: ["fall"], groups: [], exams: { known: false, sittings: [] } },
  ],
};

it("merges a published Catalog into the one stored for its year, as its preview said and with nothing written by that", async () => {
  const workspace = memoryWorkspace({ created: true });
  await importCrawl(workspace, [CRAWL], { academicYear: 2027 });
  const before = await workspace.read({ kind: "catalog", academicYear: 2027 });

  const preview = await previewCatalog(workspace, PUBLISHED);
  expect(await workspace.read({ kind: "catalog", academicYear: 2027 })).toEqual(before);
  const result = await importCatalog(workspace, PUBLISHED);

  expect(result).toEqual({ stored: true, changedVariants: [], ...preview });
  expect(result).toMatchObject({ summary: { offerings: 2 }, changes: [] });
  expect(await workspace.read({ kind: "catalog", academicYear: 2027 })).toMatchObject({
    offerings: [{ courseNumber: "89-110" }, { courseNumber: "88-100" }],
  });
});

it("warns of a published Catalog older than the stored one before it is confirmed, and imports it all the same (#544)", async () => {
  const workspace = memoryWorkspace({ created: true });
  const [source] = PUBLISHED.sources;
  await importCatalog(workspace, { ...PUBLISHED, sources: [{ ...source, crawledAt: "2027-02-01T00:00:00.000Z" }] });
  const older = { kind: "source-older", query: "2027-maths", crawledAt: "2027-01-01T00:00:00.000Z", stored: "2027-02-01T00:00:00.000Z" };
  expect(await previewCatalog(workspace, PUBLISHED)).toMatchObject({ warnings: [older] });
  expect(await importCatalog(workspace, PUBLISHED)).toMatchObject({ stored: true, warnings: [older] });
});

it("refuses a published Catalog, and its preview, where a Raw Crawl would be refused, and writes nothing", async () => {
  const unreadable = memoryWorkspace({ created: true });
  unreadable.seed({ kind: "catalog", academicYear: 2027 }, { hand: "edited badly" });
  for (const use of [previewCatalog, importCatalog]) {
    expect(await use(unreadable, PUBLISHED)).toMatchObject({ stored: false, reason: "stored-catalog-unreadable" });
    expect(await use(memoryWorkspace(), PUBLISHED)).toMatchObject({ stored: false, reason: "workspace-not-ready" });
  }
  expect(await unreadable.read({ kind: "catalog", academicYear: 2027 })).toEqual({ hand: "edited badly" });
});

it("imports over a State File it cannot read, and says it cannot tell which Variants changed (#586)", async () => {
  const workspace = memoryWorkspace({ created: true });
  const reading = workspace.readStateFile.bind(workspace);
  workspace.readStateFile = () => Promise.reject(new Error("the disk"));
  expect(await importCrawl(workspace, [CRAWL], { academicYear: 2027 })).toMatchObject({ stored: true, changedVariants: null });

  workspace.readStateFile = () => Promise.reject(new WorkspaceRefusedError({ reason: "unreadable", subject: { kind: "state", name: "me" } }, "refused"));
  expect(await importCrawl(workspace, [CRAWL], { academicYear: 2027 })).toMatchObject({ stored: true, changedVariants: null });

  workspace.readStateFile = reading;
  expect(await importCrawl(workspace, [CRAWL], { academicYear: 2027 })).toMatchObject({ stored: true, changedVariants: [] });
});
