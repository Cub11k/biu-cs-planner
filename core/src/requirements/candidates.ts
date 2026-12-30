import type { AttemptFacts, Status } from "../state/schema.ts";
import { compileProgram, leavesAccepting, standings } from "./program.ts";
import type { RequirementsCourse, RequirementsFile } from "./schema.ts";

/**
 * Which Requirements a Course can count toward, by id, in tree order (#288): every `course` leaf
 * naming it and every `credits` leaf whose Pool holds it, in the base rule set and the chosen
 * Track, with the Course read through the file's Equivalences first.
 *
 * It is what the Progress screen offers to Pin a Course to, so the screen invents no candidate: the
 * same `accepts` the solver and the evaluation use decides it, and a Pin to anything else would be
 * dropped by the solver with a Warning anyway. A cap, an exclusive and a Manual Requirement take no
 * Course, so none is ever named.
 */
export function requirementsAccepting(
  file: RequirementsFile,
  track: string | undefined,
  courseNumber: string,
): string[] {
  const program = compileProgram(file, track);
  return leavesAccepting(program, program.canonical(courseNumber)).map(
    (leaf) => program.nodes[leaf]!.requirement!.id,
  );
}

/** The course number the file's Equivalences read this one as, which is what the evaluation lists it under. */
export function equivalentCourse(file: RequirementsFile, courseNumber: string): string {
  return compileProgram(file).canonical(courseNumber);
}

/**
 * What the file says of one Course, read through its Equivalences (#563): of two entries for one
 * Course the later, which is the one the Plan checks read (`../plan/checks.ts`).
 */
export function courseEntry(file: RequirementsFile, courseNumber: string): RequirementsCourse | undefined {
  const { canonical } = compileProgram(file);
  const course = canonical(courseNumber);
  return file.courses.findLast((entry) => canonical(entry.number) === course);
}

/** Each attempted Course's one status under the file's policies (#490), by `equivalentCourse`'s number. */
export function courseStatuses(file: RequirementsFile, attempts: readonly AttemptFacts[]): Map<string, Status> {
  return new Map([...standings(compileProgram(file), attempts)].map(([course, { status }]) => [course, status]));
}
