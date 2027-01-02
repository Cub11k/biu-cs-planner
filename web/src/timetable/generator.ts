/**
 * Asking the API for the Generator's candidates for the Variant shown, and to make a Variant of one
 * (#445). Both routes declare what they take in `ApiType`, so neither request is cast.
 */
import type { InferRequestType, InferResponseType } from "hono/client";
import { askApi, askFor } from "../body.ts";
import type { ApiClient } from "./offerings.ts";
import { positionOf, timetable, type StateFileVersion, type TimetableQuery, type TimetableResult } from "./picks.ts";

type CandidatesRoute = ApiClient["api"]["timetable"][":year"][":semester"]["candidates"]["$get"];

/** What the Generator found for one Tray: the candidates best first, and what it could not do. */
export type Candidates = Extract<InferResponseType<CandidatesRoute>, { candidates: unknown }>;
export type Candidate = Candidates["candidates"][number];

/** What the candidates are ranked by, in the order it is compared (#582): each key once. */
export type Order = NonNullable<InferRequestType<CandidatesRoute>["query"]["order"]>;
export type OrderKey = Order[number];
/** What to suggest: the rest of the Variant beside its Picks (#583), a whole new week, or one for Fall and one for Spring (#584). */
export type Suggest = NonNullable<InferRequestType<CandidatesRoute>["query"]["suggest"]>;

const pathOf = (query: TimetableQuery) => ({ year: String(query.academicYear), semester: query.semester });

/** The candidates, ranked in `order` and for what the server says can be suggested unless `suggest` says, or `undefined` for *not had*, which is never an empty list in its place (#184). */
export function fetchCandidates(
  client: ApiClient,
  query: TimetableQuery,
  { order, suggest }: { order?: Order; suggest?: Suggest | undefined } = {},
): Promise<Candidates | undefined> {
  return askFor(
    () =>
      client.api.timetable[":year"][":semester"].candidates.$get({
        param: pathOf(query),
        query: {
          variant: query.variant,
          position: query.position === undefined ? undefined : String(query.position),
          order,
          suggest,
        },
      }),
    (body: Candidates) =>
      Array.isArray(body.candidates) && Array.isArray(body.leftOut) && Array.isArray(body.catalogWarnings)
        ? body
        : undefined,
  );
}

/** Every answer a Timetable edit can have, and one more: this candidate cannot be made any longer. */
export type GenerateAnswer = TimetableResult | { kind: "candidate-gone" };

/** The edits' answers, and that a candidate's Groups or its Variant are gone. */
const generated = {
  ...timetable,
  refused: (body: Parameters<typeof timetable.refused>[0], status: number): GenerateAnswer =>
    body.reason === "group-not-in-catalog" || body.reason === "variant-not-found"
      ? { kind: "candidate-gone" }
      : timetable.refused(body, status),
};

/** The candidate's Groups as Picks of the Variant `query` names, which it was worked out to fill in (#583). */
export function fillVariant(
  client: ApiClient,
  query: TimetableQuery,
  choices: Candidate["choices"],
  basedOn: StateFileVersion,
): Promise<GenerateAnswer> {
  return askApi(
    () =>
      client.api.timetable[":year"][":semester"].variants.filled.$post({
        param: pathOf(query),
        json: { variant: query.variant ?? "", ...positionOf(query), choices, basedOn },
      }),
    generated,
  );
}

/** A new Variant of the candidate, and one in the other Semester when it is for a year, beside the Variant `query` names, which it was generated for, and named with `word`. */
export function generateVariant(
  client: ApiClient,
  query: TimetableQuery,
  { choices, other }: Pick<Candidate, "choices" | "other">,
  word: string,
  basedOn: StateFileVersion,
): Promise<GenerateAnswer> {
  return askApi(
    () =>
      client.api.timetable[":year"][":semester"].variants.generated.$post({
        param: pathOf(query),
        json: { variant: query.variant ?? "", ...positionOf(query), choices, other, word, basedOn },
      }),
    generated,
  );
}
