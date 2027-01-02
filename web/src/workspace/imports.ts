/**
 * Importing a Catalog (#460) and a Requirements File (#461), and listing the ones the Workspace
 * holds. An import is not a State File edit: it carries no revision, and undo knows nothing of it.
 *
 * Beside the screen, as `./workspace.ts` is, so every answer is testable against a fake fetch, and
 * the shapes are read off the contract.
 */
import type { InferRequestType, InferResponseType } from "hono/client";
import { askApi, type Transport } from "../body.ts";
import type { ApiClient } from "../changes.ts";

type CatalogImportRoute = ApiClient["api"]["catalog"][":year"]["import"]["$post"];
type CatalogPreviewRoute = ApiClient["api"]["catalog"][":year"]["preview"]["$post"];
type PublishedImportRoute = ApiClient["api"]["catalog"][":year"]["published"]["import"]["$post"];
type PublishedPreviewRoute = ApiClient["api"]["catalog"][":year"]["published"]["preview"]["$post"];
type RequirementsRoute = ApiClient["api"]["requirements"]["$get"];
type RequirementsImportRoute = ApiClient["api"]["requirements"]["import"]["$post"];

type ReasonOf<A> = Extract<A, { reason: unknown }>["reason"];
type ErrorOf<A> = Extract<A, { error: unknown }>["error"];

/**
 * What stops an import that no route's type names: the body cap's 413 (`capped` in
 * `server/src/api.shared.ts`, a middleware), and a file the browser could not read.
 */
type Unrouted = "body-too-large" | "file-not-readable";

/** The stored Catalog says it is another year's, which `importRawCrawl` leaves as it is, on a 200. */
type OtherYear = "stored-catalog-other-year";

/** Files chosen together state different Academic Years, and an import is of one: nothing is sent. */
type YearsDiffer = "academic-years-differ";

/** A Catalog chosen with another file, where only Raw Crawls are imported together: nothing is sent. */
type NotAlone = "catalog-not-alone";

type CatalogAnswer = InferResponseType<CatalogImportRoute> | InferResponseType<PublishedImportRoute>;
type ServedCatalog = Extract<CatalogAnswer, { summary: unknown }>;
/** What an import found in the Raw Crawl. */
export type CatalogImportWarning = ServedCatalog["warnings"][number];
/** The Groups an import adds, removes and moves, by Offering. */
export type CatalogChanges = NonNullable<ServedCatalog["changes"]>;
/** A Variant that holds a Pick which has moved or is gone by the year's Catalog, this import's doing or not (#586). */
export type ChangedVariant = NonNullable<ServedCatalog["changedVariants"]>[number];
/** What is wrong with the stored Catalog an import would have merged into. */
export type StoredCatalogWarning = Extract<CatalogAnswer, { reason: unknown; warnings: unknown }>["warnings"][number];
export type CatalogImportRefusal = ReasonOf<CatalogAnswer> | ErrorOf<CatalogAnswer> | Unrouted | OtherYear | YearsDiffer | NotAlone;

type RequirementsAnswer = InferResponseType<RequirementsImportRoute>;
type ServedRequirements = Extract<RequirementsAnswer, { listed: unknown }>;
export type RequirementsImportWarning = ServedRequirements["listed"]["warnings"][number];
export type RequirementsImportRefusal =
  | ReasonOf<RequirementsAnswer>
  | ErrorOf<RequirementsAnswer>
  | Unrouted
  /** What `requirements/` holds could not be had first, so whether a file would be replaced is not known. */
  | "not-listed";

type CatalogRefused = {
  kind: "refused";
  reason: CatalogImportRefusal | undefined;
  /** Which of the files sent it is about, by its place among them, when it is about one. */
  crawl?: number;
  warnings: (StoredCatalogWarning | CatalogImportWarning)[];
};

type CatalogAnswered<Kind> =
  | {
      kind: Kind;
      /** Of the year's whole Catalog, every part merged, as `groups` is. */
      offerings: number;
      groups: number;
      warnings: CatalogImportWarning[];
      /** Absent when the year had no Catalog to change (#496). */
      changes?: CatalogChanges;
      /** The Variants whose Picks changed, `null` when it could not be told; absent from a preview. */
      changedVariants?: ChangedVariant[] | null;
    }
  | CatalogRefused
  | Transport;

export type CatalogImport = CatalogAnswered<"imported">;
/** What an import would leave, with nothing written (#478). */
export type CatalogPreview = CatalogAnswered<"previewed">;

export type RequirementsImport =
  | {
      kind: "imported";
      program: ServedRequirements["listed"]["program"];
      replaced: boolean;
      warnings: RequirementsImportWarning[];
    }
  | { kind: "refused"; reason: RequirementsImportRefusal | undefined; warnings: RequirementsImportWarning[] }
  | Transport;

/** One file in `requirements/`: a Requirements File with its Program, or one that could not be read. */
export type ListedRequirements = Extract<InferResponseType<RequirementsRoute>, { files: unknown }>["files"][number];

/** What the Workspace holds of one kind, or that its folder is there and could not be listed. */
export type Held<T> = { kind: "served"; held: T[] } | { kind: "refused" } | Transport;

/** The Academic Years the Workspace holds a Catalog for. */
export function fetchCatalogs(client: ApiClient): Promise<Held<number>> {
  return askApi(
    () => client.api.catalogs.$get(),
    {
      refused: (): Held<number> => ({ kind: "refused" }),
      served: ({ catalogs }): Held<number> | undefined =>
        Array.isArray(catalogs) ? { kind: "served", held: catalogs.map((catalog) => catalog.academicYear) } : undefined,
    },
  );
}

/** Every file in `requirements/`. */
export function fetchRequirements(client: ApiClient): Promise<Held<ListedRequirements>> {
  return askApi(() => client.api.requirements.$get(), {
    refused: (): Held<ListedRequirements> => ({ kind: "refused" }),
    served: ({ files }): Held<ListedRequirements> | undefined => (Array.isArray(files) ? { kind: "served", held: files } : undefined),
  });
}

/** A refusal's body: a use case's `reason`, or a route's `error` for a body it would not take. */
type Refused<Reason, W> = { reason?: Reason; error?: Reason; crawl?: number; warnings?: W[] };

/** Imports Raw Crawls into an Academic Year's Catalog, merging them into what is there: all of them or none. */
export function importCatalog(client: ApiClient, academicYear: number, crawls: unknown[]): Promise<CatalogImport> {
  return sendCatalog("imported", client.api.catalog[":year"].import.$post, academicYear, crawls);
}

/** Asks what importing Raw Crawls would leave in an Academic Year's Catalog. Writes nothing. */
export function previewCatalog(client: ApiClient, academicYear: number, crawls: unknown[]): Promise<CatalogPreview> {
  return sendCatalog("previewed", client.api.catalog[":year"].preview.$post, academicYear, crawls);
}

/** The same two for one finished Catalog, fetched (#539) or chosen by hand (#550), which the server merges into the year's stored one. */
export function importPublished(client: ApiClient, academicYear: number, catalog: unknown): Promise<CatalogImport> {
  return sendCatalog("imported", client.api.catalog[":year"].published.import.$post, academicYear, catalog);
}

export function previewPublished(client: ApiClient, academicYear: number, catalog: unknown): Promise<CatalogPreview> {
  return sendCatalog("previewed", client.api.catalog[":year"].published.preview.$post, academicYear, catalog);
}

function sendCatalog<Kind extends string>(
  kind: Kind,
  post: CatalogImportRoute | CatalogPreviewRoute | PublishedImportRoute | PublishedPreviewRoute,
  academicYear: number,
  json: unknown,
): Promise<CatalogAnswered<Kind>> {
  const request = { param: { year: String(academicYear) }, json } as InferRequestType<CatalogImportRoute>;
  return askApi(
    () => post(request),
    {
      refused: ({ reason, error, crawl, warnings }: Refused<CatalogImportRefusal, StoredCatalogWarning>): CatalogAnswered<Kind> => ({
        kind: "refused",
        reason: reason ?? error,
        ...(crawl === undefined ? {} : { crawl }),
        warnings: warnings ?? [],
      }),
      served: ({ summary, warnings, changes, changedVariants }): CatalogAnswered<Kind> | undefined => {
        if (typeof summary?.offerings !== "number" || !Array.isArray(warnings)) return undefined;
        if (changes !== undefined && !Array.isArray(changes)) return undefined;
        return warnings.some((warning) => warning.kind === "academic-year-mismatch")
          ? { kind: "refused", reason: "stored-catalog-other-year", warnings }
          : {
              kind,
              offerings: summary.offerings,
              groups: summary.groups,
              warnings,
              ...(changes ? { changes } : {}),
              ...(changedVariants === undefined ? {} : { changedVariants }),
            };
      },
    },
  );
}

/** Imports a Requirements File under `name`, replacing the one that has it: ask first (`takenBy`). */
export function importRequirements(client: ApiClient, name: string, file: unknown): Promise<RequirementsImport> {
  // the server takes one `.json` off, so a name that itself ends in `.json` is stored as it is
  const request = { json: { name: `${name}.json`, file } } as InferRequestType<RequirementsImportRoute>;
  return askApi(
    () => client.api.requirements.import.$post(request),
    {
      refused: ({ reason, error, warnings }: Refused<RequirementsImportRefusal, RequirementsImportWarning>): RequirementsImport => ({
        kind: "refused",
        reason: reason ?? error,
        warnings: warnings ?? [],
      }),
      served: ({ listed, replaced }): RequirementsImport | undefined =>
        listed?.program !== undefined && Array.isArray(listed.warnings)
          ? { kind: "imported", program: listed.program, replaced, warnings: listed.warnings }
          : undefined,
    },
  );
}

/** A file's content as JSON, or why there is none, in the words the import routes use. */
export type JsonFile = { ok: true; value: unknown } | { ok: false; reason: "body-not-json" | "file-not-readable" };

export async function readJsonFile(file: Pick<File, "text">): Promise<JsonFile> {
  let text: string;
  try {
    text = await file.text();
  } catch {
    // moved, deleted or changed since it was chosen
    return { ok: false, reason: "file-not-readable" };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, reason: "body-not-json" };
  }
}

/** A literal pattern (ADR-0007): the crawler labels a crawl by its Academic Year first, `2027-cs`. */
const LABEL_YEAR = /^((?:19|20|21)\d{2})(?!\d)/;

/** A file's content is a Catalog's and not a Raw Crawl's (#550). Whether it can be read as one is the server's to say. */
const isCatalog = (content: unknown): content is { offerings: unknown; academicYear?: unknown } =>
  typeof content === "object" && content !== null && "offerings" in content;

/** The Academic Year a Raw Crawl or a Catalog states, when it states one. */
export function statedYear(content: unknown): number | undefined {
  if (isCatalog(content)) return typeof content.academicYear === "number" ? content.academicYear : undefined;
  const label = (content as { meta?: { label?: unknown } } | null)?.meta?.label;
  const year = typeof label === "string" ? LABEL_YEAR.exec(label)?.[1] : undefined;
  return year === undefined ? undefined : Number(year);
}

/** The Raw Crawls in the files chosen together, or the one Catalog chosen, or why they cannot be imported as one. */
export function crawlsIn(reads: readonly JsonFile[]): { crawls: unknown[] } | { published: unknown } | { refused: CatalogRefused } {
  const catalog = reads.findIndex((read) => read.ok && isCatalog(read.value));
  if (catalog !== -1 && reads.length > 1) return { refused: { kind: "refused", reason: "catalog-not-alone", crawl: catalog, warnings: [] } };
  const crawls: unknown[] = [];
  for (const [crawl, read] of reads.entries()) {
    if (!read.ok) return { refused: { kind: "refused", reason: read.reason, crawl, warnings: [] } };
    crawls.push(read.value);
  }
  if (catalog !== -1) return { published: crawls[0] };
  const years = new Set(crawls.map(statedYear).filter((year) => year !== undefined));
  return years.size > 1 ? { refused: { kind: "refused", reason: "academic-years-differ", warnings: [] } } : { crawls };
}

/** The name a file is imported under: its own, without the `.json`. */
export const requirementsName = (fileName: string): string => fileName.replace(/\.json$/i, "");

/**
 * The name in the Workspace an import under `name` would replace. Compared without case or Unicode
 * form, because macOS and Windows keep `CS.json` and `cs.json` as one file: asking once too often on
 * Linux costs a press, and not asking costs a file.
 */
export function takenBy(name: string, files: readonly ListedRequirements[]): string | undefined {
  const folded = (one: string): string => one.normalize("NFC").toLowerCase();
  return files.find((file) => folded(file.name) === folded(name))?.name;
}
