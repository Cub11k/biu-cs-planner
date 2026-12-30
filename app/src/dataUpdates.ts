import {
  dataStatus,
  isRequirementsFileName,
  jsonSha256,
  parseCatalogFile,
  type DataEntry,
  type DataIndex,
  type DataStatus,
  type Provenance,
} from "@biu-cs-planner/core";
import { WorkspaceRefusedError, type Workspace } from "./workspace.ts";

/** One published file as a student chooses it: what the index calls it, and whether they have it. No path. */
export type DataUpdate = { status: DataStatus } & (
  | {
      kind: "catalog";
      academicYear: number;
      name: string;
      /** When the newest crawl it was made of was made. */
      crawledAt: string;
    }
  | { kind: "requirements"; name: string }
);

const named = (entry: DataEntry, status: DataStatus): DataUpdate => {
  if (entry.kind === "requirements") return { kind: entry.kind, name: entry.name, status };
  const { crawledAt } = entry.sources.reduce((a, b) => (Date.parse(b.crawledAt) > Date.parse(a.crawledAt) ? b : a));
  return { kind: entry.kind, academicYear: entry.academicYear, name: entry.name, crawledAt, status };
};

/**
 * What of a Data Index is new to this Workspace (#537). Refused when the Workspace would not let a
 * file be read, because what is new is then not known.
 */
export async function dataUpdates(
  workspace: Workspace,
  index: DataIndex,
): Promise<{ kind: "served"; entries: DataUpdate[] } | { kind: "refused"; reason: "workspace-refused" }> {
  const catalogs = new Map<number, Provenance[] | "unreadable">();
  const requirements = new Map<string, string>();
  try {
    for (const entry of index.files) {
      if (entry.kind === "catalog") {
        const { academicYear } = entry;
        if (catalogs.has(academicYear)) continue;
        const stored = await workspace.read({ kind: "catalog", academicYear });
        if (stored !== undefined) catalogs.set(academicYear, parseCatalogFile(stored).catalog?.sources ?? "unreadable");
      } else if (isRequirementsFileName(entry.name)) {
        // a name no file here can have is one the Workspace does not hold; importing it is what refuses it
        const stored = await workspace.read({ kind: "requirements", name: entry.name });
        if (stored !== undefined) requirements.set(entry.name, await jsonSha256(stored));
      }
    }
  } catch (error) {
    if (error instanceof WorkspaceRefusedError) return { kind: "refused", reason: "workspace-refused" };
    throw error;
  }
  return { kind: "served", entries: index.files.map((entry) => named(entry, dataStatus(entry, { catalogs, requirements }))) };
}
