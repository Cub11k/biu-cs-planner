/**
 * "Check for data updates" as the page asks for it (#539): what the data source lists, one listed
 * file, and the sentence each answer is owed. The server does the fetching; the page names a file by
 * what the source calls it and never by an address.
 */
import type { InferRequestType, InferResponseType } from "hono/client";
import { unauthorizedSaid } from "../AppShell.tsx";
import { askApi, type Transport } from "../body.ts";
import type { ApiClient } from "../changes.ts";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { momentDate } from "../when.ts";
import { nameSaid, yearSaid } from "./importSaid.ts";

type UpdatesRoute = ApiClient["api"]["data"]["updates"]["$get"];
type FileRoute = ApiClient["api"]["data"]["file"]["$post"];

type Checked = Extract<InferResponseType<UpdatesRoute>, { entries: unknown }>;
/** One published file, and whether the Workspace has it. */
export type DataUpdate = Checked["entries"][number];

type Reason = Extract<InferResponseType<UpdatesRoute> | InferResponseType<FileRoute>, { reason: unknown }>["reason"];
type Refused = { kind: "refused"; reason: Reason | undefined };

/** What the source lists, and how many of its entries could not be read. */
export type DataUpdates = { kind: "served"; source: string; entries: DataUpdate[]; leftOut: number };
export type UpdatesResult = DataUpdates | Refused | Transport;
export type DataFileResult = { kind: "served"; content: unknown } | Refused | Transport;

/** Asks the server to look at the source. The one request that does, and only a press of the button makes it. */
export function checkDataUpdates(client: ApiClient): Promise<UpdatesResult> {
  return askApi(() => client.api.data.updates.$get(), {
    refused: ({ reason }: { reason?: Reason }): UpdatesResult => ({ kind: "refused", reason }),
    served: ({ source, entries, warnings }): UpdatesResult | undefined =>
      Array.isArray(entries) && Array.isArray(warnings) ? { kind: "served", source, entries, leftOut: warnings.length } : undefined,
  });
}

/** One listed file's content. Nothing is written by asking for it. */
export function fetchDataFile(client: ApiClient, entry: DataUpdate): Promise<DataFileResult> {
  const { kind, name } = entry;
  const json = entry.kind === "catalog" ? { kind, academicYear: entry.academicYear, name } : { kind, name };
  return askApi(() => client.api.data.file.$post({ json } as InferRequestType<FileRoute>), {
    refused: ({ reason }: { reason?: Reason; error?: string }): DataFileResult => ({ kind: "refused", reason }),
    served: (body): DataFileResult | undefined => ("content" in body ? { kind: "served", content: body.content } : undefined),
  });
}

const REFUSAL_STRING = {
  "no-source-configured": "dataNoSource",
  "source-unreachable": "dataUnreachable",
  "source-timed-out": "dataTimedOut",
  "source-answered-error": "dataAnsweredError",
  "redirect-refused": "dataRedirectRefused",
  "too-large": "dataTooLarge",
  "content-mismatch": "dataMismatch",
  "index-unreadable": "dataIndexUnreadable",
  "index-too-new": "dataIndexTooNew",
  "entry-not-found": "dataNotListed",
  "file-not-json": "dataNotJson",
  "workspace-refused": "dataWorkspaceRefused",
} as const satisfies Record<Reason, StringKey>;

/** What the screen says of an act on the data source: that it is under way, or how it came out. */
export type DataSaid = { kind: "checking" } | { kind: "fetching" } | UpdatesResult;

export function dataSaid(language: Language, said: DataSaid, tokenHeld: boolean): string {
  switch (said.kind) {
    case "checking":
      return t(language, "dataChecking");
    case "fetching":
      return t(language, "dataFetching");
    case "served": {
      const { entries, leftOut } = said;
      const count = entries.filter((entry) => entry.status !== "had").length;
      const found = count > 0 ? "dataFound" : entries.length > 0 ? "dataNothingNew" : "dataNothingListed";
      // "every file listed" is of those that could be read, so the others are said beside it
      if (leftOut === 0) return t(language, found, { count });
      const leftOutSaid = t(language, "dataLeftOut", { count: leftOut });
      return entries.length === 0 ? leftOutSaid : `${t(language, found, { count })} ${leftOutSaid}`;
    }
    case "refused":
      // the word came off the wire, so own keys only
      return t(language, said.reason !== undefined && Object.hasOwn(REFUSAL_STRING, said.reason) ? REFUSAL_STRING[said.reason] : "dataNotDone");
    case "unauthorized":
      return unauthorizedSaid(language, tokenHeld);
    case "unreadable-answer":
      return t(language, "dataAnswerUnreadable");
    case "unreachable":
      return t(language, "apiUnreachable");
  }
}

/** An entry as the list names it. */
export function entrySaid(language: Language, entry: DataUpdate): string {
  if (entry.kind === "requirements") return t(language, "dataRequirements", { name: nameSaid(entry.name) });
  const date = momentDate(Date.parse(entry.crawledAt));
  return t(language, "dataCatalog", { name: nameSaid(entry.name), year: yearSaid(language, entry.academicYear), date });
}
