import type { InferResponseType } from "hono/client";
import { askApi, type Transport } from "../body.ts";
import type { ApiClient } from "../timetable/offerings.ts";

/**
 * Asking the API what the student's Programs say of one Course (#565, `readCourse` in `app`): its
 * Prerequisites and the Requirements it can count toward, by Program, with the names of what is mentioned.
 */
type CourseRoute = ApiClient["api"]["courses"][":courseNumber"]["$get"];
type ServedCourse = Extract<InferResponseType<CourseRoute>, { programs: unknown }>;

export type CourseInProgram = ServedCourse["programs"][number];
export type ReadProgram = Extract<CourseInProgram, { status: "read" }>;
export type Prerequisite = NonNullable<ReadProgram["prerequisites"]>;

export type CourseKnown =
  | { kind: "served"; programs: CourseInProgram[]; courses: ServedCourse["courses"] }
  /** The State File would not be read, so which Programs are chosen is not known. */
  | { kind: "refused" }
  | Transport;

export function fetchCourse(client: ApiClient, courseNumber: string): Promise<CourseKnown> {
  return askApi(() => client.api.courses[":courseNumber"].$get({ param: { courseNumber } }), {
    refused: (): CourseKnown => ({ kind: "refused" }),
    served: ({ programs, courses }: ServedCourse): CourseKnown | undefined =>
      Array.isArray(programs) && Array.isArray(courses) ? { kind: "served", programs, courses } : undefined,
  });
}
