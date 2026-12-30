import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CURRENT_DATA_INDEX_SCHEMA_VERSION,
  findUnsafeKey,
  isRequirementsFileName,
  jsonSha256,
  MAX_DATA_FILE_BYTES,
  parseCatalogFile,
  parseDataIndex,
  parseRequirementsFile,
  sha256Hex,
  type DataEntry,
} from "@biu-cs-planner/core";

/** What a folder gave: the text of its index, or why there is none, and either way what its files' readers noticed. */
export type BuiltIndex = { index?: string; problems: string[]; warnings: string[] };

/** What a reader makes of one file: its entry, or none and why, with the reader's Warnings. */
type Read = { entry?: DataEntry; why?: string; warnings: object[] };
type FileFacts = { name: string; path: string; bytes: number; sha256: string };

function readCatalog(content: unknown, file: FileFacts): Read {
  const unsafe = findUnsafeKey(content);
  if (unsafe) return { why: "the app refuses a name in it", warnings: [unsafe] };
  const { catalog, warnings } = parseCatalogFile(content);
  if (catalog === undefined) return { why: "not a Catalog", warnings };
  const sources = catalog.sources.flatMap(({ query, crawledAt }) =>
    query === undefined || crawledAt === undefined ? [] : [{ query, crawledAt }],
  );
  // without them nobody could be told whether they have it
  if (sources.length === 0 || sources.length < catalog.sources.length) return { why: "a source lacks its query or crawledAt", warnings };
  return { entry: { kind: "catalog", academicYear: catalog.academicYear, sources, ...file }, warnings };
}

async function readRequirements(content: unknown, file: FileFacts): Promise<Read> {
  if (!isRequirementsFileName(file.name)) return { why: "the app takes no Requirements File of that name", warnings: [] };
  const { file: rules, warnings } = parseRequirementsFile(content);
  if (rules === undefined) return { why: "not a Requirements File", warnings };
  return { entry: { kind: "requirements", ...file, jsonSha256: await jsonSha256(content) }, warnings };
}

/**
 * The Data Index of a folder's `catalogs/*.json` and `requirements/*.json` (#537). Each file is read
 * with the reader the app imports it with, and one file it could not import is enough for no index.
 * What is built is read back with the app's own index reader, which is what holds a file's name to
 * the path rules.
 */
export async function buildDataIndex(folder: string): Promise<BuiltIndex> {
  const problems: string[] = [];
  const warnings: string[] = [];
  const files: DataEntry[] = [];

  for (const [kind, read] of [["catalogs", readCatalog], ["requirements", readRequirements]] as const) {
    for (const fileName of await jsonFilesIn(join(folder, kind))) {
      const at = `${kind}/${fileName}`;
      const bytes = new Uint8Array(await readFile(join(folder, kind, fileName)));
      if (bytes.byteLength > MAX_DATA_FILE_BYTES) {
        problems.push(`${at}: larger than the ${MAX_DATA_FILE_BYTES} bytes the app takes`);
        continue;
      }
      let content: unknown;
      try {
        content = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        problems.push(`${at}: not JSON`);
        continue;
      }
      const { entry, why, warnings: noticed } = await read(content, {
        name: fileName.slice(0, -".json".length),
        path: `${kind}/${encodeURIComponent(fileName)}`,
        bytes: bytes.byteLength,
        sha256: await sha256Hex(bytes),
      });
      const said = noticed.map((warning) => `${at}: ${JSON.stringify(warning)}`);
      if (entry === undefined) problems.push(`${at}: ${why}`, ...said);
      else {
        warnings.push(...said);
        files.push(entry);
      }
    }
  }

  if (files.length === 0 && problems.length === 0) problems.push("no .json files in catalogs/ or requirements/");
  const index = { schemaVersion: CURRENT_DATA_INDEX_SCHEMA_VERSION, files };
  for (const warning of parseDataIndex(index).warnings) {
    const position = "at" in warning ? Number(/^files\[(\d+)\]/.exec(warning.at)?.[1]) : NaN;
    problems.push(`${files[position]?.path ?? "the index"}: the app would not take its entry: ${JSON.stringify(warning)}`);
  }
  return { ...(problems.length === 0 ? { index: `${JSON.stringify(index, null, 2)}\n` } : {}), problems, warnings };
}

/** A folder's `.json` files in an order no locale changes, and none when there is no folder. */
async function jsonFilesIn(folder: string): Promise<string[]> {
  try {
    return (await readdir(folder)).filter((name) => name.endsWith(".json")).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}
