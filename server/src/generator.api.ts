import { Hono, type Context, type MiddlewareHandler } from "hono";
import { validator } from "hono/validator";
import { fillVariantWith, generateVariantOf, readCandidates, type GenerateVariantResult, type TimetableRef } from "@biu-cs-planner/app";
import { generatorOrderSchema, groupPickSchema, offeringSemestersSchema, semesterSchema } from "@biu-cs-planner/core";
import { z } from "zod";
import { answer, basedOnSchema, bodyAs, capped, yearSchema, type RouteDependencies } from "./api.shared.ts";

/** A Variant's name and its position among those sharing it (#322), as the Timetable routes take them. */
const nameSchema = z.string().min(1).max(200).regex(/\S/);

const candidatesQuerySchema = z.object({
  variant: nameSchema.optional(),
  position: z.string().regex(/^\d{1,4}$/).optional(),
  // one `order` for each of the four keys, in the order they are compared
  order: generatorOrderSchema.optional(),
  suggest: z.enum(["fill", "new", "year"]).optional(),
});

/**
 * One candidate to make a Variant of: the Variant it was generated for, and a Group for each Lesson
 * Type. A Group is named and its Meetings are not sent: the snapshot is taken from the Catalog. Of a
 * Course with several Offerings, `semesters` says which one the Group is of.
 */
const choiceSchema = z.object({
  courseNumber: groupPickSchema.shape.courseNumber,
  lessonType: groupPickSchema.shape.lessonType,
  groupNumber: groupPickSchema.shape.groupNumber,
  semesters: offeringSemestersSchema.optional(),
});
const choicesSchema = z
  .array(choiceSchema)
  .max(500)
  // a Variant holds one Pick per Lesson Type of a Course
  .refine((choices) => new Set(choices.map((c) => JSON.stringify([c.courseNumber, c.lessonType]))).size === choices.length);
const fillSchema = z.object({
  variant: nameSchema,
  position: z.number().int().min(0).max(10_000).optional(),
  choices: choicesSchema.min(1),
  basedOn: basedOnSchema,
});
const candidateSchema = fillSchema.extend({
  /** What is chosen in the other Semester of the year (#584). With nothing to choose in this one, `choices` is empty. */
  choices: choicesSchema,
  other: choicesSchema.min(1).optional(),
  // the word the new name says of it, in the page's language (#517): short, so that the source's name has room
  word: z.string().max(40).regex(/\S/),
}).refine(({ choices, other }) => choices.length > 0 || other !== undefined);

/** `bodyAs`, as a middleware that puts the body's type in `ApiType`, so the client sends it uncast. */
const candidateBody =
  <Body>(schema: z.ZodType<Body>): MiddlewareHandler<object, string, { in: { json: Body }; out: { json: Body } }> =>
  async (c, next) => {
    const body = await bodyAs(c, schema, "not-a-candidate");
    if (!body.ok) return c.json({ error: body.error }, 400);
    c.req.addValidatedData("json", body.value as object);
    await next();
    return undefined;
  };

/** Which Semester of which Academic Year, off the path. */
function semesterRef(c: Context): { ok: true; at: TimetableRef } | { ok: false; error: "bad-year" | "bad-semester" } {
  const year = yearSchema.safeParse(c.req.param("year"));
  if (!year.success) return { ok: false, error: "bad-year" };
  const semester = semesterSchema.safeParse(c.req.param("semester"));
  if (!semester.success) return { ok: false, error: "bad-semester" };
  return { ok: true, at: { academicYear: year.data, semester: semester.data } };
}

/** The Timetable a candidate was put in, or why it was not. */
function made(c: Context, result: GenerateVariantResult) {
  if (result.kind === "group-not-in-catalog") {
    return c.json({ reason: result.kind, version: result.version, warnings: result.warnings }, 409);
  }
  if (result.kind === "variant-not-found") {
    return c.json({ reason: result.kind, version: result.version, warnings: result.warnings }, 404);
  }
  return answer(c, result, ({ view, version, warnings }) => ({ ...view, version, warnings }));
}

/** The Generator's routes (#444): the ranked candidates of one Variant's Tray, a Variant made of one, and one filled in. */
export function generatorRoutes({ workspace, into }: RouteDependencies) {
  return new Hono()
    /**
     * The ranked candidates, computed for this answer and never stored. A Catalog that cannot be
     * served is not a refusal: it comes back as `catalogWarnings` or `catalogRefused`, as the exam
     * period's does, and the candidates are then none.
     */
    .get(
      "/api/timetable/:year/:semester/candidates",
      validator("query", (query, c) => {
        const parsed = candidatesQuerySchema.safeParse(query);
        if (parsed.success) return parsed.data;
        const wrong = new Set(parsed.error.issues.map(({ path }) => path[0]));
        const error = wrong.has("order") ? "bad-order" : wrong.has("suggest") ? "bad-suggest" : "bad-variant";
        return c.json({ error } as const, 400);
      }),
      async (c) => {
        const ref = semesterRef(c);
        if (!ref.ok) return c.json({ error: ref.error }, 400);
        const { variant, position, order, suggest } = c.req.valid("query");
        const at = { ...ref.at, variant, position: position === undefined ? undefined : Number(position) };
        const result = await readCandidates(workspace, at, { order, suggest });
        return answer(c, result, ({ kind: _served, ...read }) => read);
      },
    )

    /**
     * Makes a new Variant of one candidate: one save and one undo step, answered with the Timetable
     * about the Variant made. A Group the Catalog does not hold is refused `group-not-in-catalog`,
     * and a Variant the file does not hold `variant-not-found`; neither writes anything. With `other`, a
     * Variant is made in the other Semester of the year too, in the same save.
     */
    .post("/api/timetable/:year/:semester/variants/generated", capped, candidateBody(candidateSchema), async (c) => {
      const ref = semesterRef(c);
      if (!ref.ok) return c.json({ error: ref.error }, 400);
      const { basedOn, choices, other, variant, position, word } = c.req.valid("json");
      // Summer is in no such year
      if (other !== undefined && ref.at.semester === "summer") return c.json({ error: "not-a-candidate" } as const, 400);
      const result = await generateVariantOf(workspace, { ...ref.at, variant, position }, { choices, other }, word, {
        basedOn,
        history: into,
      });
      return made(c, result);
    })

    /**
     * Fills in the Variant named with one candidate (#583): its choices become Picks beside the ones
     * there, in one save and one undo step. Refused as the route above refuses, and also for a choice
     * of a Lesson Type that is not missing.
     */
    .post("/api/timetable/:year/:semester/variants/filled", capped, candidateBody(fillSchema), async (c) => {
      const ref = semesterRef(c);
      if (!ref.ok) return c.json({ error: ref.error }, 400);
      const { basedOn, choices, variant, position } = c.req.valid("json");
      const at = { ...ref.at, variant, position };
      return made(c, await fillVariantWith(workspace, at, choices, { basedOn, history: into }));
    });
}
