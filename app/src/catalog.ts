import {
  importRawCrawls,
  parseCatalogFile,
  type Catalog,
  type CatalogFileWarning,
  type CrawlWarning,
  type ImportChanges,
  type ImportSummary,
  type RawCrawl,
} from "@biu-cs-planner/core";
import { WorkspaceRefusedError, type Workspace } from "./workspace.ts";

/**
 * Importing one Raw Crawl or several: `core` turns them into one Catalog, and the Workspace stores
 * it in one write, so either every part is in it or none is (ADR-0010).
 *
 * Two things are refused rather than done quietly. A folder that is not a Workspace yet
 * is not silently made into one — the student is offered the Workspace Layout first. And a stored
 * Catalog that cannot be read is not overwritten: it may be hand-edited, and replacing
 * it would lose whatever it holds (docs/design.md, "Storage"; ADR-0003).
 */
export type ImportResult =
  | ({ stored: true } & Merged)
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

type ImportRefused = Extract<ImportResult, { stored: false }>;

/** What importing the Raw Crawls would leave in the Workspace now, with nothing written (#478). */
export type ImportPreview = Merged | ImportRefused;

export async function previewCrawl(
  workspace: Workspace,
  crawls: readonly RawCrawl[],
  options: { academicYear: number },
): Promise<ImportPreview> {
  const merged = await mergeCrawls(workspace, crawls, options);
  if ("reason" in merged) return merged;
  const { catalog: _unwritten, ...preview } = merged;
  return preview;
}

export async function importCrawl(
  workspace: Workspace,
  crawls: readonly RawCrawl[],
  options: { academicYear: number },
): Promise<ImportResult> {
  const merged = await mergeCrawls(workspace, crawls, options);
  if ("reason" in merged) return merged;

  const { catalog, ...said } = merged;
  try {
    await workspace.write({ kind: "catalog", academicYear: options.academicYear }, catalog);
  } catch (error) {
    if (error instanceof WorkspaceRefusedError) return { stored: false, reason: "workspace-refused" };
    throw error;
  }
  return { stored: true, ...said };
}

/** The crawls merged into the Catalog as it stands now, or why they cannot be. It only reads. */
async function mergeCrawls(
  workspace: Workspace,
  crawls: readonly RawCrawl[],
  options: { academicYear: number },
): Promise<({ catalog: Catalog } & Merged) | ImportRefused> {
  const status = await workspace.status();
  if (!status.ready) return { stored: false, reason: "workspace-not-ready" };

  const ref = { kind: "catalog", academicYear: options.academicYear } as const;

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

  const { changes, ...merged } = importRawCrawls(crawls, {
    academicYear: options.academicYear,
    ...(into ? { into } : {}),
  });
  return into ? { ...merged, changes } : merged;
}
