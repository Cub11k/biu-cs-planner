import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MAX_DATA_FILE_BYTES, sha256Hex } from "@biu-cs-planner/core";
import { buildDataIndex } from "../../tools/data-index/data-index.ts";
import { createApi } from "./api.ts";
import type { DataSource } from "./data.api.ts";
import { fileSystemWorkspace } from "./workspace.fs.ts";

/**
 * "Check for data updates" (#538) over a real temporary folder, and a source that is a function: no
 * test here reaches the network, and everything published is invented.
 */
const TOKEN = "test-launch-token-long-enough-to-look-like-a-real-one";
const ADDRESS = "https://data.invalid/published/index.json";
const RULES = { schemaVersion: 1, program: { id: "invented", name: { he: "תוכנית מומצאת" } }, requirements: [] };

const offering = (courseNumber: string, more: object = {}) => ({
  courseNumber,
  nameHebrew: "קורס מומצא",
  credits: { known: false },
  semesters: ["fall"],
  groups: [{ number: "01", lessonType: "הרצאה", lecturers: [], meetings: [{ semester: "fall", day: "sunday", start: "10:00", end: "12:00" }] }],
  exams: { known: false, sittings: [] },
  ...more,
});
const catalog = (query: string, ...offerings: object[]) => ({
  schemaVersion: 1,
  academicYear: 2027,
  sources: [{ query, crawledAt: "2027-01-01T00:00:00.000Z" }],
  offerings,
});

let root: string;
let published: string;
/** What each address answers, and every request made. An address not here is a 404. */
let answers: Map<string, (init: RequestInit) => Response | Promise<Response>>;
let asked: { url: string; init: RequestInit }[];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "biu-data-api-"));
  published = await mkdtemp(join(tmpdir(), "biu-data-published-"));
  for (const part of ["catalogs", "requirements", ".backups"]) await mkdir(join(root, part));
  answers = new Map();
  asked = [];
});
afterEach(async () => {
  for (const folder of [root, published]) await rm(folder, { recursive: true, force: true });
});

const source = (): DataSource => ({
  address: ADDRESS,
  timeoutMs: 100,
  fetch: async (url, init) => {
    asked.push({ url, init });
    return (await answers.get(url)?.(init)) ?? new Response("no such file", { status: 404 });
  },
});

const request = (path: string, body?: unknown, data: DataSource | undefined = source(), token = TOKEN) =>
  createApi({ workspace: fileSystemWorkspace(root), token: TOKEN, changes: { changeCount: () => 0 }, data }).request(path, {
    headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
  });

/** Publishes files as they are given: in a folder, with the index the tool builds of it, served at `ADDRESS`. */
async function publish(files: Record<string, unknown>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(published, path, ".."), { recursive: true });
    await writeFile(join(published, path), JSON.stringify(content, null, 1));
  }
  const { index, problems } = await buildDataIndex(published);
  expect(problems).toEqual([]);
  serve("index.json", index!);
  for (const path of Object.keys(files)) serve(path, await readFile(join(published, path), "utf8"));
}
const serve = (path: string, body: string | Uint8Array<ArrayBuffer>): void => {
  answers.set(new URL(path, ADDRESS).href, () => new Response(body));
};

const RULES_ENTRY = { kind: "requirements", name: "invented" };
const redirect = (location: string) => () => new Response(null, { status: 302, headers: { location } });
const statuses = async () => {
  const { entries } = (await (await request("/api/data/updates")).json()) as { entries: { name: string; status: string }[] };
  return Object.fromEntries(entries.map(({ name, status }) => [name, status]));
};
const reasonOf = async (answer: Response) => {
  expect(answer.status).toBe(409);
  return ((await answer.json()) as { reason: string }).reason;
};

it("goes from a folder of files, through the tool, to a Catalog and a Requirements File in the Workspace (#540)", async () => {
  await publish({
    "catalogs/2027-cs.json": catalog("2027-cs", offering("89-100"), offering("89-200", { semesters: ["fall", "spring"] })),
    "catalogs/2027-maths.json": catalog("2027-maths", offering("88-100", { exams: { known: true, sittings: [{ moed: "א", date: "2027-02-02", time: "09:00" }] } })),
    "requirements/invented.json": RULES,
  });
  const checked = await request("/api/data/updates");
  expect(checked.status).toBe(200);
  const said = await checked.json();
  expect(said).toMatchObject({ source: ADDRESS, warnings: [], entries: [{ name: "2027-cs", status: "new" }, { name: "2027-maths", status: "new" }, { name: "invented", status: "new" }] });
  expect(JSON.stringify((said as { entries: unknown }).entries)).not.toContain(".json");

  for (const name of ["2027-maths", "2027-cs"]) {
    const { content } = (await (await request("/api/data/file", { kind: "catalog", academicYear: 2027, name })).json()) as { content: unknown };
    const before = await readdir(join(root, "catalogs"));
    const preview = await request("/api/catalog/2027/published/preview", content);
    expect(preview.status).toBe(200);
    expect(await readdir(join(root, "catalogs"))).toEqual(before);
    const imported = await request("/api/catalog/2027/published/import", content);
    expect(await imported.json()).toEqual({ ...((await preview.json()) as object), changedVariants: [] });
  }
  const { content } = (await (await request("/api/data/file", RULES_ENTRY)).json()) as { content: unknown };
  expect(await (await request("/api/requirements/import", { name: "invented", file: content })).json()).toMatchObject({ replaced: false });

  // one department's over the other's, and both are there, Exams and all
  const stored = JSON.parse(await readFile(join(root, "catalogs", "2027.json"), "utf8"));
  expect(stored.offerings.map((one: { courseNumber: string }) => one.courseNumber)).toEqual(["88-100", "89-100", "89-200"]);
  expect(stored.offerings[0].exams.known).toBe(true);
  expect(stored.sources).toHaveLength(2);
  expect(JSON.parse(await readFile(join(root, "requirements", "invented.json"), "utf8"))).toEqual(RULES);
  expect(await statuses()).toEqual({ "2027-cs": "had", "2027-maths": "had", invented: "had" });
});

it("answers no-source-configured where none is, and fetches nothing", async () => {
  const api = createApi({ workspace: fileSystemWorkspace(root), token: TOKEN, changes: { changeCount: () => 0 } });
  const headers = { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" };
  expect(await reasonOf(await api.request("/api/data/updates", { headers }))).toBe("no-source-configured");
  expect(await reasonOf(await api.request("/api/data/file", { method: "POST", headers, body: JSON.stringify(RULES_ENTRY) }))).toBe("no-source-configured");
});

it("fetches nothing for a request without the launch token, nor for one that names no entry, nor on its own", async () => {
  await publish({ "requirements/invented.json": RULES });
  expect((await request("/api/data/updates", undefined, source(), "wrong")).status).toBe(401);
  expect((await request("/api/data/file", RULES_ENTRY, source(), "wrong")).status).toBe(401);
  // an address is no name
  const refused = await request("/api/data/file", { kind: "requirements", path: "requirements/invented.json" });
  expect([refused.status, await refused.json()]).toEqual([400, { error: "not-a-data-entry" }]);
  await request("/api/workspace");
  await request("/api/requirements");
  expect(asked).toEqual([]);
});

it("sends the source no credentials, no header and not the launch token", async () => {
  await publish({ "requirements/invented.json": RULES });
  expect((await request("/api/data/file", RULES_ENTRY)).status).toBe(200);
  expect(asked.map(({ url }) => url)).toEqual([ADDRESS, "https://data.invalid/published/requirements/invented.json"]);
  for (const { url, init } of asked) {
    expect(init).toEqual({ redirect: "manual", credentials: "omit", signal: expect.any(AbortSignal) });
    expect(url).not.toContain(TOKEN);
  }
});

it("follows a redirect within the source, and reads the paths of the index from where it was found", async () => {
  await publish({ "requirements/invented.json": RULES });
  const index = answers.get(ADDRESS)!;
  const file = answers.get("https://data.invalid/published/requirements/invented.json")!;
  answers = new Map([
    [ADDRESS, redirect("/moved/index.json")],
    ["https://data.invalid/moved/index.json", index],
    ["https://data.invalid/moved/requirements/invented.json", file],
  ]);
  expect((await request("/api/data/file", RULES_ENTRY)).status).toBe(200);
});

it.each([
  ["http", "http://data.invalid/published/index.json"],
  ["another host", "https://elsewhere.invalid/index.json"],
  ["another port", "https://data.invalid:8443/index.json"],
  ["another host, with no scheme", "//elsewhere.invalid/index.json"],
  ["an address with a password", "https://name:secret@data.invalid/published/other.json"],
])("does not follow a redirect to %s, for the index or for a file", async (_, location) => {
  await publish({ "requirements/invented.json": RULES });
  const elsewhere = new URL(location, ADDRESS).href;
  const file = "https://data.invalid/published/requirements/invented.json";
  answers.set(elsewhere, answers.get(file)!);
  answers.set(file, redirect(location));
  expect(await reasonOf(await request("/api/data/file", RULES_ENTRY))).toBe("redirect-refused");
  answers.set(ADDRESS, redirect(location));
  expect(await reasonOf(await request("/api/data/updates"))).toBe("redirect-refused");
  expect(asked.map(({ url }) => url)).not.toContain(elsewhere);
});

it("gives up on redirects that go round", async () => {
  answers.set(ADDRESS, redirect(ADDRESS));
  expect(await reasonOf(await request("/api/data/updates"))).toBe("redirect-refused");
  expect(asked).toHaveLength(6);
});

/** A body that says nothing of its length and goes on until it is let go of. */
function endless(): { body: ReadableStream<Uint8Array>; sent: () => number; stopped: () => boolean } {
  let sent = 0;
  let stopped = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += 64 * 1024;
      controller.enqueue(new Uint8Array(64 * 1024));
    },
    cancel() {
      stopped = true;
    },
  });
  return { body, sent: () => sent, stopped: () => stopped };
}

it("stops reading an index at its limit, whatever Content-Length says", async () => {
  const { body, sent, stopped } = endless();
  answers.set(ADDRESS, () => new Response(body as never, { headers: { "content-length": "10" } }));
  expect(await reasonOf(await request("/api/data/updates"))).toBe("too-large");
  expect(stopped()).toBe(true);
  expect(sent()).toBeLessThan(2 * 1024 * 1024);
});

it("stops reading a file at the length the index gives, and does not ask for one no import would take", async () => {
  await publish({ "requirements/invented.json": RULES });
  const { body, sent, stopped } = endless();
  const file = "https://data.invalid/published/requirements/invented.json";
  answers.set(file, () => new Response(body as never));
  expect(await reasonOf(await request("/api/data/file", RULES_ENTRY))).toBe("content-mismatch");
  expect(stopped()).toBe(true);
  expect(sent()).toBeLessThan(1024 * 1024);

  const index = JSON.parse(await (await answers.get(ADDRESS)!({})).text());
  index.files[0].bytes = MAX_DATA_FILE_BYTES + 1;
  serve("index.json", JSON.stringify(index));
  asked = [];
  expect(await reasonOf(await request("/api/data/file", RULES_ENTRY))).toBe("too-large");
  expect(asked.map(({ url }) => url)).toEqual([ADDRESS]);
});

it.each([
  ["never answers", (init: RequestInit) => new Promise<Response>((_, fail) => init.signal!.addEventListener("abort", () => fail(init.signal!.reason)))],
  ["stops half way", (init: RequestInit) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("{"));
      init.signal!.addEventListener("abort", () => controller.error(init.signal!.reason));
    },
  }) as never)],
])("gives up on a source that %s", async (_, answer) => {
  answers.set(ADDRESS, answer);
  expect(await reasonOf(await request("/api/data/updates"))).toBe("source-timed-out");
});

it("names a source that cannot be reached, and one that answers with an error", async () => {
  expect(await reasonOf(await request("/api/data/updates"))).toBe("source-answered-error");
  answers.set(ADDRESS, () => {
    throw new TypeError("fetch failed");
  });
  expect(await reasonOf(await request("/api/data/updates"))).toBe("source-unreachable");
});

it.each([
  ["other bytes of the same length", (text: string) => text.replace("invented", "inventeD")],
  ["fewer bytes", (text: string) => text.slice(0, -1)],
  ["more bytes", (text: string) => `${text} `],
])("refuses a file of %s than the index gives", async (_, change) => {
  await publish({ "requirements/invented.json": RULES });
  serve("requirements/invented.json", change(await readFile(join(published, "requirements/invented.json"), "utf8")));
  expect(await reasonOf(await request("/api/data/file", RULES_ENTRY))).toBe("content-mismatch");
});

it("refuses a file shorter than the index gives, though its SHA-256 is the one given", async () => {
  await publish({ "requirements/invented.json": RULES });
  const index = JSON.parse(await (await answers.get(ADDRESS)!({})).text());
  index.files[0].bytes += 1;
  serve("index.json", JSON.stringify(index));
  expect(await reasonOf(await request("/api/data/file", RULES_ENTRY))).toBe("content-mismatch");
});

it.each([
  ["that is not JSON", "<html>", "index-unreadable"],
  ["of another kind", JSON.stringify(RULES), "index-unreadable"],
  ["of a newer version", JSON.stringify({ schemaVersion: 2, files: [] }), "index-too-new"],
])("refuses an index %s", async (_, text, reason) => {
  serve("index.json", text);
  expect(await reasonOf(await request("/api/data/updates"))).toBe(reason);
});

it("names an entry that is not listed, and a listed file that is not JSON", async () => {
  await publish({ "requirements/invented.json": RULES });
  expect(await reasonOf(await request("/api/data/file", { ...RULES_ENTRY, name: "other" }))).toBe("entry-not-found");
  expect(await reasonOf(await request("/api/data/file", { kind: "catalog", academicYear: 2027, name: "invented" }))).toBe("entry-not-found");

  const text = new TextEncoder().encode("{");
  serve("index.json", JSON.stringify({ schemaVersion: 1, files: [{ ...RULES_ENTRY, path: "a.json", bytes: 1, sha256: await sha256Hex(text) }] }));
  serve("a.json", text);
  expect(await reasonOf(await request("/api/data/file", RULES_ENTRY))).toBe("file-not-json");
});

it("refuses by name to import a published file that is not what the index calls it, and writes nothing", async () => {
  const published = (year: number, what: string, content: unknown) => request(`/api/catalog/${year}/published/${what}`, content);
  for (const what of ["preview", "import"]) {
    for (const [content, error] of [
      [RULES, "not-a-catalog"],
      [{ rows: [] }, "not-a-catalog"],
      [{ ...catalog("2026-cs"), academicYear: 2026 }, "other-academic-year"],
    ] as const) {
      const answer = await published(2027, what, content);
      expect([answer.status, await answer.json()]).toEqual([400, { error }]);
    }
  }
  const rules = await request("/api/requirements/import", { name: "invented", file: catalog("2027-cs") });
  expect(await rules.json()).toMatchObject({ reason: "not-requirements" });
  expect(await readdir(join(root, "catalogs"))).toEqual([]);
  expect(await readdir(join(root, "requirements"))).toEqual([]);
});

it("does not overwrite a stored Catalog it cannot read, nor one that says it is another year's", async () => {
  const path = join(root, "catalogs", "2027.json");
  const unreadable = '{"schemaVersion":99,"mine":true}';
  await writeFile(path, unreadable);
  for (const what of ["preview", "import"]) {
    expect(await reasonOf(await request(`/api/catalog/2027/published/${what}`, catalog("2027-cs", offering("89-100"))))).toBe("stored-catalog-unreadable");
  }
  expect(await readFile(path, "utf8")).toBe(unreadable);

  const other = { ...catalog("2026-cs", offering("89-200")), academicYear: 2026 };
  await writeFile(path, JSON.stringify(other));
  const answer = await request("/api/catalog/2027/published/import", catalog("2027-cs", offering("89-100")));
  expect(await answer.json()).toMatchObject({ warnings: [{ kind: "academic-year-mismatch", catalog: 2026, part: 2027 }] });
  expect(JSON.parse(await readFile(path, "utf8"))).toEqual(other);
});

it("says what is new is not known when a file in the Workspace cannot be read", async () => {
  await publish({ "requirements/invented.json": RULES });
  await mkdir(join(root, "requirements", "invented.json"));
  expect(await reasonOf(await request("/api/data/updates"))).toBe("workspace-refused");
});
