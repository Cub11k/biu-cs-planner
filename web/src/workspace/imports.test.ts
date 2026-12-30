import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createApiClient } from "../api.ts";
import { createWorkspace } from "./workspace.ts";
import { fetchDataFile } from "./dataUpdates.ts";
import {
  crawlsIn,
  fetchCatalogs,
  fetchRequirements,
  importCatalog,
  importPublished,
  importRequirements,
  previewCatalog,
  previewPublished,
  readJsonFile,
  requirementsName,
  statedYear,
  takenBy,
  type ListedRequirements,
} from "./imports.ts";

/** What the typed client sends for an import and makes of every answer (#460, #461). */
function client(answer: () => Response) {
  const sent: Request[] = [];
  const fetchImpl = (async (input, init) => {
    sent.push(new Request(new URL(String(input), "http://localhost:8900"), init));
    return answer();
  }) as typeof fetch;
  return { sent, api: createApiClient(() => "token", fetchImpl) };
}

it("imports a crawl into the year asked for, and reads the summary and the Warnings", async () => {
  const warnings = [{ kind: "provenance-missing" }];
  const { sent, api } = client(() =>
    Response.json({ summary: { offerings: 2, groups: 5, meetings: 9, exams: 0 }, warnings }),
  );

  expect(await importCatalog(api, 2027, [{ rows: [] }])).toEqual({ kind: "imported", offerings: 2, groups: 5, warnings });
  expect(`${sent[0]!.method} ${new URL(sent[0]!.url).pathname}`).toBe("POST /api/catalog/2027/import");
  expect(await sent[0]!.json()).toEqual([{ rows: [] }]);
});

it("previews a crawl for the year asked for, on the route that writes nothing", async () => {
  const { sent, api } = client(() => Response.json({ summary: { offerings: 2, groups: 5, meetings: 9, exams: 0 }, warnings: [] }));

  expect(await previewCatalog(api, 2027, [{ rows: [] }])).toEqual({ kind: "previewed", offerings: 2, groups: 5, warnings: [] });
  expect(`${sent[0]!.method} ${new URL(sent[0]!.url).pathname}`).toBe("POST /api/catalog/2027/preview");
  expect(await sent[0]!.json()).toEqual([{ rows: [] }]);
});

it("reads what an import would change, and calls an answer whose changes are no list unreadable", async () => {
  const summary = { offerings: 2, groups: 5, meetings: 9, exams: 0 };
  const served = client(() => Response.json({ summary, warnings: [], changes: [] }));
  expect(await previewCatalog(served.api, 2027, [{}])).toMatchObject({ kind: "previewed", changes: [] });
  const wrong = client(() => Response.json({ summary, warnings: [], changes: {} }));
  expect(await previewCatalog(wrong.api, 2027, [{}])).toEqual({ kind: "unreadable-answer" });
});

it("imports a Requirements File under its name, and reads its Program", async () => {
  const program = { id: "cs", name: { he: "מדעי המחשב" } };
  const { sent, api } = client(() => Response.json({ listed: { name: "cs", program, warnings: [] }, replaced: true }));

  expect(await importRequirements(api, "cs", { schemaVersion: 1 })).toEqual({
    kind: "imported",
    program,
    replaced: true,
    warnings: [],
  });
  expect(await sent[0]!.json()).toEqual({ name: "cs.json", file: { schemaVersion: 1 } });
});

it("reads a refusal by the use case's reason or the route's error, with its Warnings", async () => {
  const warnings = [{ kind: "file-unreadable" }];
  const stored = client(() => Response.json({ reason: "stored-catalog-unreadable", warnings }, { status: 409 }));
  expect(await importCatalog(stored.api, 2027, [{}])).toEqual({ kind: "refused", reason: "stored-catalog-unreadable", warnings });

  const body = client(() => Response.json({ error: "body-too-large" }, { status: 413 }));
  expect(await importCatalog(body.api, 2027, [{}])).toEqual({ kind: "refused", reason: "body-too-large", warnings: [] });
  expect(await importRequirements(body.api, "cs", {})).toEqual({ kind: "refused", reason: "body-too-large", warnings: [] });
});

/** `importRawCrawl` answers a stored Catalog of another year by leaving it as it is, on a 200. */
it("reads an import that left another year's stored Catalog as it was as refused", async () => {
  const warnings = [{ kind: "academic-year-mismatch", catalog: 2026, part: 2027 }];
  const { api } = client(() => Response.json({ summary: { offerings: 4, groups: 9, meetings: 0, exams: 0 }, warnings }));
  expect(await importCatalog(api, 2027, [{}])).toEqual({ kind: "refused", reason: "stored-catalog-other-year", warnings });
});

/** The table `server/src/pageRequests.test.ts` sends through the real guard (#456). */
it("builds the requests the shared table says the page sends", async () => {
  const { requests } = JSON.parse(
    readFileSync(new URL("../../../fixtures/page-requests.json", import.meta.url), "utf8"),
  ) as { requests: Record<string, { method: string; path: string; contentType: string; body: { file?: unknown } & unknown[] }> };
  const { sent, api } = client(() => Response.json({}));

  await createWorkspace(api);
  await importCatalog(api, 2027, requests.importCatalog!.body);
  await previewCatalog(api, 2027, requests.previewCatalog!.body);
  // an entry as the check serves it, with more than names it
  await fetchDataFile(api, { kind: "catalog", academicYear: 2027, name: "2027-invented", crawledAt: "2027-01-01T00:00:00.000Z", status: "new" });
  await previewPublished(api, 2027, requests.previewPublished!.body);
  await importPublished(api, 2027, requests.importPublished!.body);
  await importRequirements(api, "cs-2027", requests.importRequirements!.body.file);

  const built = await Promise.all(
    sent.map(async (request) => ({
      method: request.method,
      path: new URL(request.url).pathname,
      contentType: request.headers.get("Content-Type"),
      body: await request.text().then((text) => (text === "" ? undefined : JSON.parse(text))),
    })),
  );
  expect(built).toEqual([
    requests.createWorkspace,
    requests.importCatalog,
    requests.previewCatalog,
    requests.fetchDataFile,
    requests.previewPublished,
    requests.importPublished,
    requests.importRequirements,
  ]);
});

it("calls a served answer without the parts it draws unreadable, and a list it was refused refused", async () => {
  const empty = client(() => Response.json({}));
  expect(await importCatalog(empty.api, 2027, [{}])).toEqual({ kind: "unreadable-answer" });
  expect(await importRequirements(empty.api, "cs", {})).toEqual({ kind: "unreadable-answer" });
  expect(await fetchCatalogs(empty.api)).toEqual({ kind: "unreadable-answer" });
  expect(await fetchRequirements(empty.api)).toEqual({ kind: "unreadable-answer" });

  const refused = client(() => Response.json({ reason: "workspace-refused" }, { status: 409 }));
  expect(await fetchCatalogs(refused.api)).toEqual({ kind: "refused" });
  expect(await fetchRequirements(refused.api)).toEqual({ kind: "refused" });
});

it("tells a file that is not JSON from one that could not be read", async () => {
  expect(await readJsonFile(new File(['{"rows":[]}'], "crawl.json"))).toEqual({ ok: true, value: { rows: [] } });
  expect(await readJsonFile(new File(["rows"], "crawl.json"))).toEqual({ ok: false, reason: "body-not-json" });
  expect(await readJsonFile({ text: () => Promise.reject(new DOMException("gone", "NotReadableError")) })).toEqual({
    ok: false,
    reason: "file-not-readable",
  });
});

it("reads the Academic Year off a crawl's label, and none where there is none", () => {
  expect(statedYear({ meta: { label: "2027-cs" } })).toBe(2027);
  expect(statedYear({ meta: { label: "2027" } })).toBe(2027);
  for (const other of [{ meta: { label: "cs-2027" } }, { meta: { label: "20271-cs" } }, { meta: { label: 2027 } }, {}, null, []]) {
    expect(statedYear(other)).toBeUndefined();
  }
});

it("takes the crawls chosen together, and refuses them all for one that cannot be read or for two years", () => {
  const read = (label?: string) => ({ ok: true, value: { meta: { label } } }) as const;
  expect(crawlsIn([read("2027-cs"), read()])).toEqual({ crawls: [read("2027-cs").value, read().value] });
  expect(crawlsIn([read("2027-cs"), { ok: false, reason: "body-not-json" }, { ok: false, reason: "file-not-readable" }])).toEqual({
    refused: { kind: "refused", reason: "body-not-json", crawl: 1, warnings: [] },
  });
  expect(crawlsIn([read("2027-cs"), read(), read("2026-cs")])).toMatchObject({ refused: { reason: "academic-years-differ" } });
});

it("tells a Catalog from a Raw Crawl by its content, and takes it only alone (#550)", () => {
  const catalog = { ok: true, value: { schemaVersion: 1, academicYear: 2026, sources: [], offerings: [] } } as const;
  const crawl = { ok: true, value: { meta: { label: "2026-cs" }, rows: [] } } as const;
  expect(crawlsIn([catalog])).toEqual({ published: catalog.value });
  expect(statedYear(catalog.value)).toBe(2026);
  // one this version cannot read is the server's to refuse, as a Catalog
  expect(crawlsIn([{ ok: true, value: { offerings: null, academicYear: "2026" } }])).toEqual({ published: { offerings: null, academicYear: "2026" } });
  expect(statedYear({ offerings: null, academicYear: "2026" })).toBeUndefined();

  const refused = (crawl: number) => ({ refused: { kind: "refused", reason: "catalog-not-alone", crawl, warnings: [] } });
  expect(crawlsIn([crawl, catalog])).toEqual(refused(1));
  expect(crawlsIn([catalog, catalog])).toEqual(refused(0));
  // whatever else is wrong with the files beside it
  expect(crawlsIn([{ ok: false, reason: "body-not-json" }, catalog])).toEqual(refused(1));
});

it("keeps which of the crawls sent a refusal is about", async () => {
  const { api } = client(() => Response.json({ error: "not-a-raw-crawl", crawl: 1 }, { status: 400 }));
  expect(await previewCatalog(api, 2027, [{}, {}])).toEqual({ kind: "refused", reason: "not-a-raw-crawl", crawl: 1, warnings: [] });
});

it("finds the file an import would replace, whatever the case or Unicode form of its name", () => {
  const files = ["CS-2027", "caf\u00e9"].map((name): ListedRequirements => ({ name, status: "not-requirements", warnings: [] }));
  expect(requirementsName("cs-2027.JSON")).toBe("cs-2027");
  expect(takenBy("cs-2027", files)).toBe("CS-2027");
  expect(takenBy("cafe\u0301", files)).toBe("caf\u00e9");
  expect(takenBy("cs-2028", files)).toBeUndefined();
});
