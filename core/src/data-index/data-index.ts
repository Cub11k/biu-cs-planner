import { z } from "zod";
import type { Provenance } from "../catalog/schema.ts";
import { findUnsafeKey } from "../state/unsafe-keys.ts";

/**
 * The Data Index (#537): the list of the files a data source publishes, which "check for data
 * updates" reads. Untrusted input like every other file, and it comes from the network.
 */
export const CURRENT_DATA_INDEX_SCHEMA_VERSION = 1;

/** The largest file a data source may publish: what the import routes take in one request. */
export const MAX_DATA_FILE_BYTES = 16 * 1024 * 1024;

/**
 * Whether a path stays below the index it is relative to and names a `.json` file. The path is
 * judged as written and percent-decoded, because a URL parser decodes `%2e%2e`. A colon is refused
 * anywhere, so no scheme fits, and so are the characters a URL parser drops or stops a path at:
 * controls, the spaces around a path, `?` and `#`.
 */
export function isDataPath(path: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return false;
  }
  if (/[?#]/.test(path)) return false;
  return [path, decoded].every(
    (one) =>
      one.endsWith(".json") &&
      !one.startsWith("/") &&
      !one.includes("..") &&
      !/[\\:]|\p{Cc}/u.test(one) &&
      one === one.trim(),
  );
}

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

/** What every kind of entry says of its file. */
const fileShape = {
  /** Relative to the index. */
  path: z.string().min(1).max(1000).refine(isDataPath),
  bytes: z.number().int().positive(),
  sha256: sha256Schema,
};

/** A finished Catalog (ADR-0006). Several may be of one Academic Year, one per department. */
const catalogEntrySchema = z.object({
  kind: z.literal("catalog"),
  academicYear: z.number().int().min(1900).max(2200),
  name: z.string().min(1).max(200),
  /** The Catalog's own, and never none: what says whether a Workspace has it. */
  sources: z.array(z.object({ query: z.string().min(1).max(200), crawledAt: z.iso.datetime({ offset: true }) })).min(1),
  ...fileShape,
});

const requirementsEntrySchema = z.object({
  kind: z.literal("requirements"),
  /** The name the file has in a Workspace's `requirements/`. */
  name: z.string().min(1).max(200),
  ...fileShape,
  /**
   * `jsonSha256` of the file's content. `sha256` is of its bytes, and an import stores the content
   * spelled its own way, so only this can tell that a stored file is the published one.
   */
  jsonSha256: sha256Schema.optional(),
});

const dataEntrySchema = z.discriminatedUnion("kind", [catalogEntrySchema, requirementsEntrySchema]);

export type DataEntry = z.infer<typeof dataEntrySchema>;
export type DataIndex = { schemaVersion: number; files: DataEntry[] };

export type DataIndexWarning =
  /** Not a Data Index at all: no object, no readable version, or no list of files. */
  | { kind: "file-unreadable" }
  | { kind: "schema-version-too-new"; found: number }
  | { kind: "schema-version-unsupported"; found: number }
  | { kind: "unsafe-key"; key: string; at: string }
  /** One entry could not be read and was left out; `field` names the part that was wrong, when one was. */
  | { kind: "entry-dropped"; at: string; field?: string }
  /** A second entry for the file at `first`, left out, so that naming one means one. */
  | { kind: "duplicate-entry"; at: string; first: string };

const headSchema = z.object({ schemaVersion: z.number() });

/** What the index calls an entry, and so what a page names one by: never its path. */
export const dataEntryKey = (
  entry: { kind: "catalog"; academicYear: number; name: string } | { kind: "requirements"; name: string },
): string => JSON.stringify([entry.kind, entry.kind === "catalog" ? entry.academicYear : null, entry.name]);

/** Reads a Data Index. It never throws: either an index comes back, or a Warning saying why none did. */
export function parseDataIndex(input: unknown): { index?: DataIndex; warnings: DataIndexWarning[] } {
  const unsafe = findUnsafeKey(input);
  if (unsafe) return { warnings: [{ kind: "unsafe-key", ...unsafe }] };

  const head = headSchema.safeParse(input);
  if (!head.success) return { warnings: [{ kind: "file-unreadable" }] };
  const { schemaVersion } = head.data;
  if (schemaVersion > CURRENT_DATA_INDEX_SCHEMA_VERSION) {
    return { warnings: [{ kind: "schema-version-too-new", found: schemaVersion }] };
  }
  if (schemaVersion < CURRENT_DATA_INDEX_SCHEMA_VERSION) {
    return { warnings: [{ kind: "schema-version-unsupported", found: schemaVersion }] };
  }

  const listed = (input as { files?: unknown }).files;
  // not read as an empty list: "nothing new" would then be said of an index nobody could read
  if (!Array.isArray(listed)) return { warnings: [{ kind: "file-unreadable" }] };

  const warnings: DataIndexWarning[] = [];
  const files: DataEntry[] = [];
  const seen = new Map<string, string>();
  for (const [position, raw] of listed.entries()) {
    const at = `files[${position}]`;
    const parsed = dataEntrySchema.safeParse(raw);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path.join(".");
      warnings.push({ kind: "entry-dropped", at, ...(field ? { field } : {}) });
      continue;
    }
    const key = dataEntryKey(parsed.data);
    const first = seen.get(key);
    if (first !== undefined) {
      warnings.push({ kind: "duplicate-entry", at, first });
      continue;
    }
    seen.set(key, at);
    files.push(parsed.data);
  }
  return { index: { schemaVersion, files }, warnings };
}

/** The SHA-256 of some bytes, in hex, by the Web Crypto that Node, Bun and Deno share. */
export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The SHA-256 of a JSON value however its file was spelled: indentation and line ends do not count.
 * shortcut: the order of keys does, so a file whose keys were reordered by hand reads as changed;
 * sort them here if that ever happens to anyone.
 */
export const jsonSha256 = (value: unknown): Promise<string> =>
  sha256Hex(new TextEncoder().encode(JSON.stringify(value)));

/** What a Workspace holds, as far as it says what is new. */
export type HeldData = {
  /** The sources of each Academic Year's Catalog, or `unreadable` for one that could not be read as one. */
  catalogs: ReadonlyMap<number, readonly Provenance[] | "unreadable">;
  /** The `jsonSha256` of each Requirements File held, by its name. */
  requirements: ReadonlyMap<string, string>;
};

export type DataStatus = "new" | "changed" | "had";

/**
 * Whether the Workspace has what an entry publishes. A Catalog is had when the year's stored one
 * names, for every one of its sources, the same query crawled then or later, and is new when it
 * names none of them. What cannot be compared counts as changed: a stored Catalog that could not be
 * read, and a Requirements File whose entry gives no `jsonSha256`.
 */
export function dataStatus(entry: DataEntry, held: HeldData): DataStatus {
  if (entry.kind === "catalog") {
    const sources = held.catalogs.get(entry.academicYear);
    if (sources === undefined) return "new";
    if (sources === "unreadable") return "changed";
    const has = ({ query, crawledAt }: { query: string; crawledAt: string }): boolean =>
      sources.some((source) => source.query === query && Date.parse(source.crawledAt ?? "") >= Date.parse(crawledAt));
    if (entry.sources.every(has)) return "had";
    return entry.sources.some(({ query }) => sources.some((source) => source.query === query)) ? "changed" : "new";
  }
  const stored = held.requirements.get(entry.name);
  if (stored === undefined) return "new";
  return stored === entry.jsonSha256 ? "had" : "changed";
}
