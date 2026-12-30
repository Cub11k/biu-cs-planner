import { Hono } from "hono";
import { dataUpdates, type Workspace } from "@biu-cs-planner/app";
import { dataEntryKey, MAX_DATA_FILE_BYTES, parseDataIndex, sha256Hex, type DataIndex, type DataIndexWarning } from "@biu-cs-planner/core";
import { z } from "zod";
import { bodyAs, capped } from "./api.shared.ts";

/**
 * "Check for data updates" (#538, `docs/design.md`, "Data repo"): the app's only outgoing requests.
 * They are made while answering one of the two routes below and at no other time.
 */

/** Where the data comes from, and the port it is fetched through, so that no test reaches the network. */
export type DataSource = {
  /** The address of the Data Index, as `dataIndexAddress` in `./cli.ts` lets it through. */
  address: string;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
};

const TIMEOUT_MS = 20_000;
const MAX_INDEX_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 5;

/** Why nothing was had from the source. The page has a sentence for each. */
export type DataRefusal =
  | "no-source-configured"
  | "source-unreachable"
  | "source-timed-out"
  /** An answer that is neither the file nor a redirect, such as a 404. */
  | "source-answered-error"
  /** A redirect to another origin, to anything but `https:`, or one too many. */
  | "redirect-refused"
  | "too-large"
  /** Not the length or not the SHA-256 the index gives. */
  | "content-mismatch"
  | "index-unreadable"
  | "index-too-new"
  | "entry-not-found"
  | "file-not-json";

type Refused = { refused: DataRefusal };

/**
 * One file of the source, held to the rules whatever the source answers: every address asked for,
 * after a redirect too, is of the index's own origin — which is `https:`, so nothing else passes —
 * the whole takes `timeoutMs` at most, and reading stops at `limit` whatever `Content-Length` said.
 * Nothing of the student's is sent: no credentials, no cookie and not the launch token.
 */
async function fetchFile(source: DataSource, from: URL, limit: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; url: URL } | Refused> {
  const { origin } = new URL(source.address);
  const signal = AbortSignal.timeout(source.timeoutMs ?? TIMEOUT_MS);
  let url = from;
  try {
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      if (url.origin !== origin || url.username !== "" || url.password !== "") return { refused: "redirect-refused" };
      const answer = await source.fetch(url.href, { redirect: "manual", credentials: "omit", signal });
      const location = answer.headers.get("location");
      if (answer.status >= 300 && answer.status < 400 && location !== null) {
        drop(answer.body);
        if (!URL.canParse(location, url.href)) return { refused: "source-answered-error" };
        url = new URL(location, url);
        continue;
      }
      if (!answer.ok) {
        drop(answer.body);
        return { refused: "source-answered-error" };
      }
      const bytes = await readAtMost(answer, limit);
      return bytes === undefined ? { refused: "too-large" } : { bytes, url };
    }
    return { refused: "redirect-refused" };
  } catch {
    return { refused: signal.aborted ? "source-timed-out" : "source-unreachable" };
  }
}

/** Lets go of a body nobody will read, without waiting on the source for it. */
function drop(body: { cancel(): Promise<void> } | null): void {
  void body?.cancel().catch(() => {});
}

async function readAtMost(answer: Response, limit: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const reader = answer.body?.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  while (reader !== undefined) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      drop(reader);
      return undefined;
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

/** `undefined` for bytes that are not JSON: no JSON text reads as `undefined`. */
function jsonOf(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}

async function fetchIndex(source: DataSource): Promise<{ index: DataIndex; warnings: DataIndexWarning[]; url: URL } | Refused> {
  const fetched = await fetchFile(source, new URL(source.address), MAX_INDEX_BYTES);
  if ("refused" in fetched) return fetched;
  const { index, warnings } = parseDataIndex(jsonOf(fetched.bytes));
  if (index === undefined) {
    return { refused: warnings.some(({ kind }) => kind === "schema-version-too-new") ? "index-too-new" : "index-unreadable" };
  }
  return { index, warnings, url: fetched.url };
}

/** The content of the file the index calls `key`, checked against what the index says of it. */
async function fetchEntry(source: DataSource, key: string): Promise<{ content: unknown } | Refused> {
  const listed = await fetchIndex(source);
  if ("refused" in listed) return listed;
  const entry = listed.index.files.find((file) => dataEntryKey(file) === key);
  if (entry === undefined) return { refused: "entry-not-found" };
  if (entry.bytes > MAX_DATA_FILE_BYTES) return { refused: "too-large" };

  const fetched = await fetchFile(source, new URL(entry.path, listed.url), entry.bytes);
  // longer than the index says is not the file it lists, however small that is
  if ("refused" in fetched) return { refused: fetched.refused === "too-large" ? "content-mismatch" : fetched.refused };
  if (fetched.bytes.byteLength !== entry.bytes || (await sha256Hex(fetched.bytes)) !== entry.sha256) return { refused: "content-mismatch" };
  const content = jsonOf(fetched.bytes);
  return content === undefined ? { refused: "file-not-json" } : { content };
}

const nameSchema = z.string().min(1).max(200);

/** An entry by what the index calls it, and never by an address (`docs/design.md`, "API and data rules"). */
const namedEntrySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("catalog"), academicYear: z.number().int(), name: nameSchema }),
  z.object({ kind: z.literal("requirements"), name: nameSchema }),
]);

type CheckRefusal = DataRefusal | "workspace-refused";

export function dataRoutes(workspace: Workspace, source: DataSource | undefined) {
  return new Hono()
    /** What the source lists, each entry `new`, `changed` or `had`. */
    .get("/api/data/updates", async (c) => {
      const refuse = (reason: CheckRefusal) => c.json({ reason }, 409);
      if (source === undefined) return refuse("no-source-configured");
      const listed = await fetchIndex(source);
      if ("refused" in listed) return refuse(listed.refused);
      const updates = await dataUpdates(workspace, listed.index);
      if (updates.kind === "refused") return refuse(updates.reason);
      return c.json({ source: source.address, entries: updates.entries, warnings: listed.warnings });
    })

    /**
     * One listed file's content, for its import. It writes nothing, and whether the content is a
     * Catalog or a Requirements File is that import's to judge.
     */
    .post("/api/data/file", capped, async (c) => {
      const refuse = (reason: DataRefusal) => c.json({ reason }, 409);
      const body = await bodyAs(c, namedEntrySchema, "not-a-data-entry");
      if (!body.ok) return c.json({ error: body.error }, 400);
      if (source === undefined) return refuse("no-source-configured");
      const file = await fetchEntry(source, dataEntryKey(body.value));
      if ("refused" in file) return refuse(file.refused);
      return c.json({ content: file.content as object });
    });
}
