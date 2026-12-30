import { Hono, type Context } from "hono";
import {
  getOffering,
  importCrawl,
  listCatalogs,
  listOfferings,
  previewCrawl,
  readCourses,
  type CatalogRefused,
  type QueryWarning,
  type Workspace,
} from "@biu-cs-planner/app";
import { rawCrawlSchema, semesterSchema, type RawCrawl } from "@biu-cs-planner/core";
import { capped, hasDangerousKey, queries, yearSchema } from "./api.shared.ts";

/**
 * A Catalog query's answer when it has no Catalog to serve. A refusal is a conflict with the
 * state of the Workspace, a 409 carrying its own arm and no Warnings (#149); a Catalog that is
 * not there or could not be read as one is a plain 404 with the Warnings that say which, which
 * would otherwise claim a refused Catalog simply was not there.
 */
function catalogNotServed(c: Context, result: CatalogRefused | { kind: "read"; warnings: QueryWarning[] }) {
  if (result.kind === "refused") {
    return c.json({ kind: result.kind, reason: result.reason, sentence: result.sentence }, 409);
  }
  return c.json({ warnings: result.warnings }, 404);
}

/** Reads a request's year and Raw Crawls and answers with what `use` makes of them. */
async function answerCrawl(c: Context, workspace: Workspace, use: typeof importCrawl | typeof previewCrawl) {
  const year = yearSchema.safeParse(c.req.param("year"));
  if (!year.success) return c.json({ error: "bad-year" }, 400);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "body-not-json" }, 400);
  }

  // one Raw Crawl, or a list of them to be imported as one; a refusal says which it is about
  const sent: unknown[] = Array.isArray(body) ? body : [body];
  if (sent.length === 0) return c.json({ error: "not-a-raw-crawl" }, 400);
  const crawls: RawCrawl[] = [];
  for (const [crawl, part] of sent.entries()) {
    if (hasDangerousKey(part)) return c.json({ error: "unsafe-keys", crawl }, 400);
    const parsed = rawCrawlSchema.safeParse(part);
    // every part of a Raw Crawl is optional, so an object with none of them parses too: it is
    // another kind of file, and importing it would store a Catalog of nothing (#460)
    if (!parsed.success || !(parsed.data.rows ?? parsed.data.details ?? parsed.data.sections)) {
      return c.json({ error: "not-a-raw-crawl", crawl }, 400);
    }
    crawls.push(parsed.data);
  }

  const result = await use(workspace, crawls, { academicYear: year.data });
  if ("reason" in result) {
    // the reason alone leaves the student nothing to act on, so the Warnings
    // explaining what is wrong with the stored file travel with it
    return c.json(
      result.fileWarnings ? { reason: result.reason, warnings: result.fileWarnings } : { reason: result.reason },
      409,
    );
  }
  return c.json({
    summary: result.summary,
    warnings: result.warnings,
    ...(result.changes ? { changes: result.changes } : {}),
  });
}

/**
 * The Catalog routes: the years the Workspace holds a Catalog for, previewing and importing a year's Raw Crawls,
 * the Offerings of a Semester and of one Course, and the Courses the Plan and Progress screens name.
 */
export function catalogRoutes(workspace: Workspace) {
  return new Hono()
    /**
     * The Catalogs the Workspace holds, by Academic Year and never by a path (#460). A `catalogs/`
     * that is there and cannot be listed is the named 409, and never an empty list.
     */
    .get("/api/catalogs", async (c) => {
      const result = await listCatalogs(workspace);
      if (result.kind === "refused") return c.json({ reason: result.reason }, 409);
      return c.json({ catalogs: result.catalogs });
    })

    /**
     * What an import of these Raw Crawls would leave in the year's Catalog, with the Groups added, removed
     * and moved when the year already has one (#496), and nothing written (#478).
     * A path of its own rather than a flag on the import, so a request that gets it wrong writes nothing.
     */
    .post("/api/catalog/:year/preview", capped, (c) => answerCrawl(c, workspace, previewCrawl))

    .post("/api/catalog/:year/import", capped, (c) => answerCrawl(c, workspace, importCrawl))

    /**
     * The Courses the Plan and Progress screens name (#292, #462): each one's name and credits, from the
     * Requirements Files first and a name they lack from the most recent Catalog (`readCourses`).
     * A read and never a refusal — what cannot be read is only a Course less known. No path is named.
     */
    .get("/api/courses", async (c) => c.json(await readCourses(workspace)))

    .get("/api/catalog/:year/offerings", queries("semester"), async (c) => {
      const year = yearSchema.safeParse(c.req.param("year"));
      const semester = semesterSchema.safeParse(c.req.valid("query").semester);
      if (!year.success || !semester.success) return c.json({ error: "bad-query" }, 400);

      const result = await listOfferings(workspace, {
        academicYear: year.data,
        semester: semester.data,
      });
      if (result.kind === "refused" || !result.offerings) return catalogNotServed(c, result);

      return c.json({ offerings: result.offerings, warnings: result.warnings });
    })

    .get("/api/catalog/:year/offerings/:courseNumber", async (c) => {
      const year = yearSchema.safeParse(c.req.param("year"));
      if (!year.success) return c.json({ error: "bad-year" }, 400);

      const result = await getOffering(workspace, {
        academicYear: year.data,
        courseNumber: c.req.param("courseNumber"),
      });
      if (result.kind === "refused" || !result.offering) return catalogNotServed(c, result);

      return c.json({ offering: result.offering, warnings: result.warnings });
    });
}
