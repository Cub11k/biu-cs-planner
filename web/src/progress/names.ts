import type { Language } from "../i18n/strings.ts";
import type { CourseFacts } from "../plan/plan.ts";
import type { ProgramNames } from "./progress.ts";

/**
 * What a Course, a Requirement and a Program are called on the Progress and Plan screens (#462): the
 * name when one is known, else the number, the id or the file name, and never a blank.
 */
export type Names = {
  /** Its number, and its name when one is known. */
  course: (courseNumber: string) => string;
  /** By its id in `requirementsFile`, or in whichever Program has it when a Warning names no file. */
  requirement: (requirementId: string, requirementsFile?: string) => string;
  /** By its Requirements File's name or, as the solver's Warnings name it, by its own id. */
  program: (key: string) => string;
};

/** Text a Requirements File or a Catalog carries, in the language shown when it has it; blank is none. */
export const localized = (
  language: Language,
  text: { he: string; en?: string | undefined } | undefined,
): string | undefined => [language === "en" ? text?.en : undefined, text?.he].find((said) => said?.trim());

/**
 * A name kept whole inside a sentence of the other direction. Characters (FSI and PDI) rather than
 * `<bdi>`, because names are also said in an `<option>` and in the values of a translated string.
 */
export const isolated = (name: string): string => `\u2068${name}\u2069`;

export function namesFor(
  language: Language,
  courses: readonly CourseFacts[],
  programs: readonly ProgramNames[],
): Names {
  const byNumber = new Map(courses.map((course) => [course.courseNumber, course.name]));
  const course: Names["course"] = (courseNumber) => {
    const name = localized(language, byNumber.get(courseNumber));
    return name === undefined ? courseNumber : isolated(`${courseNumber} ${name}`);
  };
  const programName = (program: ProgramNames): string | undefined => localized(language, program.program.name);
  return {
    course,
    requirement: (requirementId, requirementsFile) => {
      const said = new Set(
        programs
          .filter((program) => requirementsFile === undefined || program.requirementsFile === requirementsFile)
          .flatMap((program) => program.requirements.filter((requirement) => requirement.id === requirementId))
          .map((requirement) => {
            const name = localized(language, requirement.name);
            if (name !== undefined) return isolated(name);
            return requirement.course === undefined ? requirementId : course(requirement.course);
          }),
      );
      // an id two Programs use for different Requirements names neither
      return said.size === 1 ? [...said][0]! : requirementId;
    },
    program: (key) => {
      const program =
        programs.find((held) => held.requirementsFile === key) ?? programs.find((held) => held.program.id === key);
      const name = program && programName(program);
      if (program === undefined || name === undefined) return key;
      // two files of one Program, such as two Cohorts', are told apart by the file
      return programs.some((other) => other.requirementsFile !== program.requirementsFile && programName(other) === name)
        ? `${isolated(name)} (${program.requirementsFile})`
        : isolated(name);
    },
  };
}
