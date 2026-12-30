import { expect, it } from "vitest";
import { createApiClient } from "../api.ts";
import { checkDataUpdates, dataSaid, entrySaid, fetchDataFile, type DataUpdate } from "./dataUpdates.ts";

/** What the page makes of every answer about the data source (#539). */
const client = (answer: () => Response) => createApiClient(() => "token", (async () => answer()) as typeof fetch);
const REASONS = [
  "no-source-configured", "source-unreachable", "source-timed-out", "source-answered-error", "redirect-refused", "too-large",
  "content-mismatch", "index-unreadable", "index-too-new", "entry-not-found", "file-not-json", "workspace-refused",
] as const;
const CATALOG: DataUpdate = { kind: "catalog", academicYear: 2027, name: "2027-invented", crawledAt: "2027-01-05T12:00:00.000Z", status: "new" };
const RULES: DataUpdate = { kind: "requirements", name: "invented", status: "had" };

it.each(["en", "he"] as const)("has a sentence of its own for each reason, none of which says anything was changed or lost, in %s", (language) => {
  const said = REASONS.map((reason) => dataSaid(language, { kind: "refused", reason }, true));
  expect(new Set(said).size).toBe(REASONS.length);
  for (const one of said) expect(one).not.toMatch(/changed|lost|deleted|השתנ|אבד|נמחק/);
  const other = dataSaid(language, { kind: "refused", reason: undefined }, true);
  expect(said).not.toContain(other);
  // a word the page does not know, an object's own member names included
  expect(dataSaid(language, { kind: "refused", reason: "constructor" as never }, true)).toBe(other);
});

it("says no source is configured in the words ruled for it", () => {
  expect(dataSaid("en", { kind: "refused", reason: "no-source-configured" }, true)).toBe("No source configured");
});

it("says how many are new, or that nothing is, and never that all is had of a list partly unread", () => {
  const served = (entries: DataUpdate[], leftOut = 0) => dataSaid("en", { kind: "served", source: "https://data.invalid", entries, leftOut }, true);
  expect(served([CATALOG, { ...CATALOG, status: "changed" }, RULES])).toContain("New or changed files: 2.");
  expect(served([RULES])).toBe("Nothing new: you already have every file listed.");
  expect(served([])).toBe("The source lists no files.");
  expect(served([RULES], 2)).toMatch(/could not be read and were left out: 2\.$/);
  expect(served([], 1)).toBe("Entries of the list that could not be read and were left out: 1.");
});

it("names an entry by its kind, its name and, for a Catalog, its year and the day it was crawled", () => {
  expect(entrySaid("en", CATALOG)).toMatch(/^Catalog \u20682027-invented\u2069, 2026-27, crawled on Jan 5, 2027$/);
  expect(entrySaid("he", RULES)).toContain("invented");
});

it("calls an answer without what it draws unreadable, and keeps a refusal's reason", async () => {
  const empty = client(() => Response.json({}));
  expect(await checkDataUpdates(empty)).toEqual({ kind: "unreadable-answer" });
  expect(await fetchDataFile(empty, RULES)).toEqual({ kind: "unreadable-answer" });
  const refused = client(() => Response.json({ reason: "too-large" }, { status: 409 }));
  expect(await checkDataUpdates(refused)).toEqual({ kind: "refused", reason: "too-large" });
  expect(await fetchDataFile(refused, RULES)).toEqual({ kind: "refused", reason: "too-large" });
  // a file may hold `null`, which its import is there to refuse
  expect(await fetchDataFile(client(() => Response.json({ content: null })), RULES)).toEqual({ kind: "served", content: null });
});
