import { Hono, type Context } from "hono";
import {
  getOffering,
  importCatalog,
  importCrawl,
  listCatalogs,
  listOfferings,
  previewCatalog,
  previewCrawl,
  readCourse,
  readCourses,
  type CatalogRefused,
  type ImportPreview,
  type ImportResult,
  type QueryWarning,
  type Workspace,
} from "@biu-cs-planner/app";
import { parseCatalogFile, rawCrawlSchema, semesterSchema, type RawCrawl } from "@biu-cs-planner/core";
import { z } from "zod";
import { answer, bodyAs, capped, hasDangerousKey, queries, yearSchema } from "./api.shared.ts";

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

/** A course number as an import spells it (`parseCourseNumber`): two characters, a hyphen, and the rest as it stood. */
const courseNumberSchema = z.string().max(200).regex(/^\S{2}-\S+$/);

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

  return importSaid(c, await use(workspace, crawls, { academicYear: year.data }));
}

/**
 * Reads a request's year and published Catalog (#538) and answers with what `use` makes of it. A
 * Catalog says its own year, and one of another year than the path's is refused rather than filed
 * under either.
 */
async function answerCatalog(c: Context, workspace: Workspace, use: typeof importCatalog | typeof previewCatalog) {
  const year = yearSchema.safeParse(c.req.param("year"));
  if (!year.success) return c.json({ error: "bad-year" }, 400);
  const body = await bodyAs(c, z.unknown(), "not-a-catalog");
  if (!body.ok) return c.json({ error: body.error }, 400);
  const { catalog } = parseCatalogFile(body.value);
  if (catalog === undefined) return c.json({ error: "not-a-catalog" }, 400);
  if (catalog.academicYear !== year.data) return c.json({ error: "other-academic-year" }, 400);
  return importSaid(c, await use(workspace, catalog));
}

/** An import or a preview of one, as its answer. */
function importSaid(c: Context, result: ImportResult | ImportPreview) {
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
    // an import's alone: a preview leaves every Pick compared with the Catalog there is (#586)
    ...("changedVariants" in result ? { changedVariants: result.changedVariants } : {}),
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

    /** The same two for one published Catalog (#538), which is merged into the stored one and never replaces it whole. */
    .post("/api/catalog/:year/published/preview", capped, (c) => answerCatalog(c, workspace, previewCatalog))

    .post("/api/catalog/:year/published/import", capped, (c) => answerCatalog(c, workspace, importCatalog))

    /**
     * The Courses the Plan and Progress screens name (#292, #462): each one's name and credits, from the
     * Requirements Files first and a name they lack from the most recent Catalog (`readCourses`).
     * A read and never a refusal — what cannot be read is only a Course less known. No path is named.
     */
    .get("/api/courses", async (c) => c.json(await readCourses(workspace)))

    /**
     * What the student's Programs say of one Course (#563): Prerequisites, credits, Offering Pattern and
     * the Requirements it can count toward. A Course no file knows is a 200 that says so.
     */
    .get("/api/courses/:courseNumber", async (c) => {
      const courseNumber = courseNumberSchema.safeParse(c.req.param("courseNumber"));
      if (!courseNumber.success) return c.json({ error: "bad-course-number" }, 400);
      return answer(c, await readCourse(workspace, courseNumber.data), ({ view, warnings }) => ({ ...view, warnings }));
    })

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
