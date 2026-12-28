/**
 * Asking the API for the Plan and sending the Plan screen's edits (#292): adding an Attempt,
 * changing its status or grade, moving it to another Semester, removing it, and New Plan from
 * Suggested Layout (#293). Beside it, the two reads the screen draws with but never edits through:
 * the student's Cohort and Programs, which is where the columns start and whose layouts the
 * action offers, and the Courses' names and credits.
 *
 * Beside the screen rather than inside it, as `../progress/progress.ts` is, so every answer the API
 * can give is testable against a fake fetch. The shapes are read off the contract and never
 * redeclared here: `web` reaches the domain through the typed client alone (CLAUDE.md).
 */
import type { InferRequestType, InferResponseType } from "hono/client";
import { askApi, askFor, type AnswerOf, type AnswerReaders } from "../body.ts";
import type { ApiClient } from "../changes.ts";

type PlanRoutes = ApiClient["api"]["plan"];
type ReadRoute = PlanRoutes["$get"];
type AddRoute = PlanRoutes["attempts"]["$post"];
type AttemptRoutes = PlanRoutes["attempts"][":id"];
type UpdateRoute = AttemptRoutes["$patch"];
type MoveRoute = AttemptRoutes["semester"]["$put"];
type RemoveRoute = AttemptRoutes["$delete"];
type LayoutRoute = PlanRoutes["suggested-layout"]["$post"];
type ProgramsRoute = ApiClient["api"]["programs"]["$get"];
type CoursesRoute = ApiClient["api"]["courses"]["$get"];
type RequirementsRoute = ApiClient["api"]["requirements"]["$get"];
type ListedRequirements = Extract<InferResponseType<RequirementsRoute>, { files: unknown }>["files"][number];

type Answer = InferResponseType<ReadRoute>;
type ServedPlan = Extract<Answer, { attempts: unknown }>;
type LayoutAnswer = InferResponseType<LayoutRoute>;
type ServedLayout = Extract<LayoutAnswer, { summary: unknown }>;
/** An edit that landed and whose Plan could not be built (#395): every edit route can answer it. */
type NoViewed = Extract<InferResponseType<AddRoute>, { noView: true }>;

/** One Attempt, named by its id. */
export type Attempt = ServedPlan["attempts"][number];
export type Status = Attempt["status"];
export type Grade = NonNullable<Attempt["grade"]>;
export type Semester = Attempt["semester"];
/** A Warning over the Attempts that needs no Requirements File. */
export type AttemptWarning = ServedPlan["attemptWarnings"][number];
/** A Plan check against a chosen Program's Requirements File. */
export type PlanWarning = ServedPlan["planWarnings"][number];
/** What reading the State File raised: an entry left out, a Cohort that could not be read. */
export type StateWarning = ServedPlan["warnings"][number];
/** That `requirements/` could not be listed, so the Plan was checked against no Program (#357). */
export type PlanProgramWarning = ServedPlan["programWarnings"][number];
/** What one Program and its Requirements are called (#462). */
type ProgramNames = ServedPlan["programNames"][number];
/** What one Semester adds up to in credits, as the credit-load check counts it (#352). */
export type SemesterCredits = ServedPlan["semesterCredits"][number];
/** What New Plan from Suggested Layout created and skipped. */
export type LayoutSummary = ServedLayout["summary"];

/** Why the API would not serve or edit the Plan: the State File's refusals. */
export type PlanRefusal = Extract<Answer, { reason: unknown }>["reason"];

/** What New Plan from Suggested Layout needs and does not have, so it made nothing (#293). */
export const LAYOUT_UNAVAILABLE = [
  "cohort-not-chosen",
  "program-not-chosen",
  "requirements-file-unavailable",
  "no-suggested-layout",
] as const;
export type LayoutUnavailable = (typeof LAYOUT_UNAVAILABLE)[number];

/** The revision the Plan was read from, and what an edit is based on. */
export type PlanVersion = ServedPlan["version"];

export type PlanResult =
  | {
      kind: "served";
      attempts: Attempt[];
      attemptWarnings: AttemptWarning[];
      planWarnings: PlanWarning[];
      /** Each Semester's credit total, served beside the checks so the screen adds nothing up. */
      semesterCredits: SemesterCredits[];
      /** `requirements-unlisted` when the folder could not be listed and a Program was chosen. */
      programWarnings: PlanProgramWarning[];
      stateWarnings: StateWarning[];
      programNames: ProgramNames[];
      version: PlanVersion;
      /** New Plan from Suggested Layout's account of what it did, on its own answer only. */
      summary?: LayoutSummary;
    }
  | { kind: "refused"; reason: PlanRefusal | undefined }
  /** The edit was saved at `version` and no Plan came with it, so the screen reads it again (#414). */
  | { kind: "no-view"; version: NoViewed["version"]; stateWarnings: NoViewed["warnings"] }
  /** New Plan from Suggested Layout could not run, and why; nothing was written (#293). */
  | { kind: "unavailable"; reason: LayoutUnavailable }
  /** This page has no launch token, so the server will not talk to it (ADR-0004). */
  | { kind: "unauthorized" }
  /** An answer arrived whose body this page cannot read; nothing is known about the file. */
  | { kind: "unreadable-answer" }
  /** The request never arrived. */
  | { kind: "unreachable" };

const isUnavailable = (reason: unknown): reason is LayoutUnavailable =>
  (LAYOUT_UNAVAILABLE as readonly unknown[]).includes(reason);

/** Every Plan answer read the same way: its refusal by `reason`, and a served Plan. */
const plan: AnswerReaders<PlanResult, { reason?: unknown; error?: unknown }, ServedPlan & { summary?: LayoutSummary }, NoViewed> = {
  // by `reason`, never the status: a stale revision is a 409 as well (#293)
  refused: ({ reason }) =>
    isUnavailable(reason) ? { kind: "unavailable", reason } : { kind: "refused", reason: reason as PlanRefusal | undefined },
  served: (body) =>
    // the columns loop over the Attempts, and the layout's sentence over what it created and
    // skipped: an answer without them is not a Plan (#382)
    Array.isArray(body.attempts) &&
    (body.summary === undefined || (Array.isArray(body.summary.created) && Array.isArray(body.summary.skipped)))
      ? {
          kind: "served",
          attempts: body.attempts,
          attemptWarnings: body.attemptWarnings ?? [],
          planWarnings: body.planWarnings ?? [],
          semesterCredits: Array.isArray(body.semesterCredits) ? body.semesterCredits : [],
          programWarnings: Array.isArray(body.programWarnings) ? body.programWarnings : [],
          stateWarnings: body.warnings ?? [],
          programNames: Array.isArray(body.programNames) ? body.programNames : [],
          version: body.version,
          ...(body.summary === undefined ? {} : { summary: body.summary }),
        }
      : undefined,
  noView: (body) => ({ kind: "no-view", version: body.version, stateWarnings: body.warnings ?? [] }),
};

const ask = (send: () => Promise<AnswerOf<ReadRoute | AddRoute | LayoutRoute>>): Promise<PlanResult> => askApi(send, plan);

/** The Plan: every Attempt, with the Warnings over them. */
export function fetchPlan(client: ApiClient): Promise<PlanResult> {
  return ask(() => client.api.plan.$get());
}

/** A Semester of an Academic Year, as an Attempt names one. */
export type SemesterAt = { academicYear: number; semester: Semester };

/** What a new Attempt is: a Course, where, and its status; a grade when it has one. */
export type NewAttempt = SemesterAt & { courseNumber: string; status: Status; grade?: Grade };

export function addAttempt(client: ApiClient, attempt: NewAttempt, basedOn: PlanVersion): Promise<PlanResult> {
  const request = { json: { ...attempt, basedOn } } as InferRequestType<AddRoute>;
  return ask(() => client.api.plan.attempts.$post(request));
}

/** A change to an Attempt's result: a field left out is left alone, and `grade: null` clears it. */
export type AttemptChange = { status?: Status; grade?: Grade | null };

/**
 * The routes read the Attempt's id with `c.req.param()` and the body through `bodyAs`, so the
 * contract types the path and not the body, as `../timetable/picks.ts` says of its routes. The body
 * is still what the route parses, so it is sent.
 */
const naming = (id: string) => ({ param: { id } });

export function updateAttempt(
  client: ApiClient,
  id: string,
  change: AttemptChange,
  basedOn: PlanVersion,
): Promise<PlanResult> {
  const request = { ...naming(id), json: { ...change, basedOn } } as unknown as InferRequestType<UpdateRoute>;
  return ask(() => client.api.plan.attempts[":id"].$patch(request));
}

export function moveAttempt(client: ApiClient, id: string, to: SemesterAt, basedOn: PlanVersion): Promise<PlanResult> {
  const request = { ...naming(id), json: { ...to, basedOn } } as unknown as InferRequestType<MoveRoute>;
  return ask(() => client.api.plan.attempts[":id"].semester.$put(request));
}

export function removeAttempt(client: ApiClient, id: string, basedOn: PlanVersion): Promise<PlanResult> {
  const request = { ...naming(id), json: { basedOn } } as unknown as InferRequestType<RemoveRoute>;
  return ask(() => client.api.plan.attempts[":id"].$delete(request));
}

/**
 * New Plan from Suggested Layout (#293): planned Attempts for the Courses the student does not have
 * yet, one save and one undo step. The layout is that of the Program `requirementsFile` names — a
 * double major chooses (#352) — or of the student's first Program when it names none.
 */
export function planFromSuggestedLayout(
  client: ApiClient,
  basedOn: PlanVersion,
  requirementsFile?: string,
): Promise<PlanResult> {
  const request = {
    json: { ...(requirementsFile === undefined ? {} : { requirementsFile }), basedOn },
  } as InferRequestType<LayoutRoute>;
  return ask(() => client.api.plan["suggested-layout"].$post(request));
}

/** The Academic Year and Semester the student started in, or `null` when none is chosen. */
export type Cohort = SemesterAt | null;

/** A Program's own name, as its Requirements File gives it. */
export type ProgramName = Extract<ListedRequirements, { status: "read" }>["program"]["name"];

/**
 * What the student chose on the Progress screen: their Cohort, which the columns start at, and
 * their Programs by Requirements File name, in order, which New Plan from Suggested Layout chooses
 * among (#352). `names` holds each readable file's own Program name, by file name, for that choice
 * (#361); a file missing from it is shown by its file name.
 */
export type Choices = { cohort: Cohort; programs: string[]; names?: Record<string, ProgramName> };

/**
 * The student's Cohort and Programs, or `undefined` when they could not be had. A read the screen
 * draws by and never edits through: both are set on the Progress screen (#331). Only a double major
 * has a Program to choose, so only then is `requirements/` listed for the Programs' names (#361).
 */
export async function fetchChoices(client: ApiClient): Promise<Choices | undefined> {
  const choices = await fetchProgramChoices(client);
  if (choices === undefined || choices.programs.length < 2) return choices;
  const files = await askFor(
    () => client.api.requirements.$get(),
    (body: Extract<InferResponseType<RequirementsRoute>, { files: unknown }>) =>
      Array.isArray(body.files) ? body.files : undefined,
  );
  const names = Object.fromEntries(
    (files ?? []).flatMap((file) => (file.status === "read" ? [[file.name, file.program.name] as const] : [])),
  );
  return { ...choices, names };
}

function fetchProgramChoices(client: ApiClient): Promise<Choices | undefined> {
  return askFor(
    () => client.api.programs.$get(),
    (body: Extract<InferResponseType<ProgramsRoute>, { programs: unknown }>) => ({
      cohort: body.cohort ?? null,
      programs: Array.isArray(body.programs)
        ? body.programs.flatMap((program) =>
            typeof program?.requirementsFile === "string" ? [program.requirementsFile] : [],
          )
        : [],
    }),
  );
}

/** One Course's name and credits, as far as the Workspace knows them. */
export type CourseFacts = InferResponseType<CoursesRoute>["courses"][number];

/** Every Course the Workspace knows, or `undefined` when they could not be had. */
export function fetchCourses(client: ApiClient): Promise<CourseFacts[] | undefined> {
  return askFor(() => client.api.courses.$get(), (body: InferResponseType<CoursesRoute>) =>
    Array.isArray(body.courses) ? body.courses : undefined,
  );
}
