import { Hono, type Context, type MiddlewareHandler } from "hono";
import { validator } from "hono/validator";
import { generateVariantOf, readCandidates, type TimetableRef } from "@biu-cs-planner/app";
import { generatorOrderSchema, groupPickSchema, semesterSchema } from "@biu-cs-planner/core";
import { z } from "zod";
import { answer, basedOnSchema, bodyAs, capped, yearSchema, type RouteDependencies } from "./api.shared.ts";

/** A Variant's name and its position among those sharing it (#322), as the Timetable routes take them. */
const nameSchema = z.string().min(1).max(200).regex(/\S/);

const candidatesQuerySchema = z.object({
  variant: nameSchema.optional(),
  position: z.string().regex(/^\d{1,4}$/).optional(),
  // one `order` for each of the four keys, in the order they are compared
  order: generatorOrderSchema.optional(),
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
  semesters: z.array(semesterSchema).max(3).optional(),
});
const candidateSchema = z.object({
  variant: nameSchema,
  // the word the new name says of it, in the page's language (#517): short, so that the source's name has room
  word: z.string().max(40).regex(/\S/),
  position: z.number().int().min(0).max(10_000).optional(),
  choices: z
    .array(choiceSchema)
    .min(1)
    .max(500)
    // a Variant holds one Pick per Lesson Type of a Course
    .refine((choices) => new Set(choices.map((c) => JSON.stringify([c.courseNumber, c.lessonType]))).size === choices.length),
  basedOn: basedOnSchema,
});
type CandidateBody = z.infer<typeof candidateSchema>;

/** `bodyAs`, as a middleware that puts the body's type in `ApiType`, so the client sends it uncast. */
const candidateBody: MiddlewareHandler<
  object,
  string,
  { in: { json: CandidateBody }; out: { json: CandidateBody } }
> = async (c, next) => {
  const body = await bodyAs(c, candidateSchema, "not-a-candidate");
  if (!body.ok) return c.json({ error: body.error }, 400);
  c.req.addValidatedData("json", body.value);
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

/** The Generator's routes (#444): the ranked candidates of one Variant's Tray, and a Variant made of one. */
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
        const error = parsed.error.issues.some(({ path }) => path[0] === "order") ? "bad-order" : "bad-variant";
        return c.json({ error } as const, 400);
      }),
      async (c) => {
        const ref = semesterRef(c);
        if (!ref.ok) return c.json({ error: ref.error }, 400);
        const { variant, position, order } = c.req.valid("query");
        const at = { ...ref.at, variant, position: position === undefined ? undefined : Number(position) };
        const result = await readCandidates(workspace, at, order);
        return answer(c, result, ({ kind: _served, ...read }) => read);
      },
    )

    /**
     * Makes a new Variant of one candidate: one save and one undo step, answered with the Timetable
     * about the Variant made. A Group the Catalog does not hold is refused `group-not-in-catalog`,
     * and a Variant the file does not hold `variant-not-found`; neither writes anything.
     */
    .post("/api/timetable/:year/:semester/variants/generated", capped, candidateBody, async (c) => {
      const ref = semesterRef(c);
      if (!ref.ok) return c.json({ error: ref.error }, 400);
      const { basedOn, choices, variant, position, word } = c.req.valid("json");
      const result = await generateVariantOf(workspace, { ...ref.at, variant, position }, choices, word, {
        basedOn,
        history: into,
      });
      if (result.kind === "group-not-in-catalog") {
        return c.json({ reason: result.kind, version: result.version, warnings: result.warnings }, 409);
      }
      if (result.kind === "variant-not-found") {
        return c.json({ reason: result.kind, version: result.version, warnings: result.warnings }, 404);
      }
      return answer(c, result, (made) => ({ ...made.view, version: made.version, warnings: made.warnings }));
    });
}
