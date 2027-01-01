import {
  importRawCrawls,
  mergeCatalog,
  parseCatalogFile,
  semesterSchema,
  timetableAt,
  variantChanges,
  type Catalog,
  type CatalogFileWarning,
  type CrawlWarning,
  type ImportChanges,
  type ImportSummary,
  type RawCrawl,
  type Semester,
  type VariantChanges,
} from "@biu-cs-planner/core";
import { readStateFile } from "./edit.ts";
import { DEFAULT_STATE_FILE } from "./picks.ts";
import { WorkspaceRefusedError, type Workspace } from "./workspace.ts";

/**
 * Importing one Raw Crawl or several, or one published Catalog (#538): `core` merges what is new into
 * the year's stored Catalog, and the Workspace stores the result in one write, so either every part is
 * in it or none is (ADR-0010).
 *
 * Two things are refused rather than done quietly. A folder that is not a Workspace yet
 * is not silently made into one — the student is offered the Workspace Layout first. And a stored
 * Catalog that cannot be read is not overwritten: it may be hand-edited, and replacing
 * it would lose whatever it holds (docs/design.md, "Storage"; ADR-0003).
 */
export type ImportResult =
  | ({
      stored: true;
      /**
       * The Variants of the year that hold a Pick which has moved or is gone by the new Catalog (#586),
       * whichever import that came by, or `null` when the State File could not be read to say. An import changes no Pick.
       */
      changedVariants: ChangedVariant[] | null;
    } & Merged)
  | {
      stored: false;
      reason: "workspace-not-ready" | "stored-catalog-unreadable" | "workspace-refused";
      fileWarnings?: CatalogFileWarning[];
    };

/** What the year's Catalog holds after the merge, and what the merge said and did. */
type Merged = {
  summary: ImportSummary;
  warnings: CrawlWarning[];
  /** The Groups added, removed and moved. Absent when the year had no Catalog, where every Group would be one. */
  changes?: ImportChanges;
};

/** One Variant, by its Semester, its name and its place there, and what its Picks are. */
export type ChangedVariant = { semester: Semester; name: string; position: number } & VariantChanges;

type ImportRefused = Extract<ImportResult, { stored: false }>;

/** What an import would leave in the Workspace now, with nothing written (#478). */
export type ImportPreview = Merged | ImportRefused;

/** What is imported, merged into the year's stored Catalog when there is one. */
type Merge = (options: { into?: Catalog }) => Merged & { catalog: Catalog; changes: ImportChanges };

const ofCrawls = (crawls: readonly RawCrawl[], { academicYear }: { academicYear: number }): Merge =>
  (stored) => importRawCrawls(crawls, { academicYear, ...stored });

export const previewCrawl = (workspace: Workspace, crawls: readonly RawCrawl[], options: { academicYear: number }): Promise<ImportPreview> =>
  preview(workspace, options.academicYear, ofCrawls(crawls, options));

export const importCrawl = (workspace: Workspace, crawls: readonly RawCrawl[], options: { academicYear: number }): Promise<ImportResult> =>
  store(workspace, options.academicYear, ofCrawls(crawls, options));

/** The same two for a published Catalog, into the one stored for its own year: merged, never replacing it whole. */
export const previewCatalog = (workspace: Workspace, catalog: Catalog): Promise<ImportPreview> =>
  preview(workspace, catalog.academicYear, (stored) => mergeCatalog(catalog, stored));

export const importCatalog = (workspace: Workspace, catalog: Catalog): Promise<ImportResult> =>
  store(workspace, catalog.academicYear, (stored) => mergeCatalog(catalog, stored));

async function preview(workspace: Workspace, academicYear: number, merge: Merge): Promise<ImportPreview> {
  const merged = await mergeInto(workspace, academicYear, merge);
  if ("reason" in merged) return merged;
  const { catalog: _unwritten, ...preview } = merged;
  return preview;
}

async function store(workspace: Workspace, academicYear: number, merge: Merge): Promise<ImportResult> {
  const merged = await mergeInto(workspace, academicYear, merge);
  if ("reason" in merged) return merged;

  const { catalog, ...said } = merged;
  try {
    await workspace.write({ kind: "catalog", academicYear }, catalog);
  } catch (error) {
    if (error instanceof WorkspaceRefusedError) return { stored: false, reason: "workspace-refused" };
    throw error;
  }
  return { stored: true, changedVariants: await changedVariantsIn(workspace, academicYear, catalog), ...said };
}

/** Every Variant of the year with a moved or a gone Pick. After the write, so it never throws: the import is made. */
async function changedVariantsIn(
  workspace: Workspace,
  academicYear: number,
  { offerings }: Catalog,
): Promise<ChangedVariant[] | null> {
  const loaded = await readStateFile(workspace, DEFAULT_STATE_FILE).catch(() => undefined);
  if (loaded === undefined || "refused" in loaded) return null;
  return semesterSchema.options.flatMap((semester) => {
    const at = { academicYear, semester };
    const { variants = [] } = timetableAt(loaded.state, at) ?? {};
    return variantChanges(loaded.state, at, offerings).flatMap((changes, position) =>
      changes.moved || changes.gone ? [{ semester, name: variants[position]!.name, position, ...changes }] : [],
    );
  });
}

/** What is imported merged into the Catalog as it stands now, or why it cannot be. It only reads. */
async function mergeInto(
  workspace: Workspace,
  academicYear: number,
  merge: Merge,
): Promise<({ catalog: Catalog } & Merged) | ImportRefused> {
  const status = await workspace.status();
  if (!status.ready) return { stored: false, reason: "workspace-not-ready" };

  const ref = { kind: "catalog", academicYear } as const;

  let existing: unknown;
  try {
    existing = await workspace.read(ref);
  } catch (error) {
    if (error instanceof WorkspaceRefusedError) return { stored: false, reason: "workspace-refused" };
    throw error;
  }

  // A file read is untrusted input, whoever wrote it. Absent is fine; unreadable is not.
  let into;
  if (existing !== undefined) {
    const parsed = parseCatalogFile(existing);
    if (!parsed.catalog) {
      return {
        stored: false,
        reason: "stored-catalog-unreadable",
        fileWarnings: parsed.warnings,
      };
    }
    into = parsed.catalog;
  }

  const { changes, ...merged } = merge(into ? { into } : {});
  return into ? { ...merged, changes } : merged;
}
