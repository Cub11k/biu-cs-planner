import type { LocalizedText, Requirement, RequirementsFile } from "@biu-cs-planner/core";
import type { LoadedRequirements } from "./requirements.ts";

/**
 * What a student reads in place of the ids of one Requirements File (#462): its Program's name, and
 * each Requirement's own — or, for a `course` Requirement, the Course it asks for, which the page
 * names from `GET /api/courses`. Every Requirement is listed, the Tracks' too, and one nobody has
 * named comes with its id alone.
 */
export type ProgramNames = {
  requirementsFile: string;
  program: { id: string; name: LocalizedText };
  requirements: { id: string; name?: LocalizedText; course?: string }[];
};

const named = (requirements: readonly Requirement[]): ProgramNames["requirements"] =>
  requirements.flatMap((requirement) => [
    {
      id: requirement.id,
      ...(requirement.name === undefined ? {} : { name: requirement.name }),
      ...(requirement.kind === "course" ? { course: requirement.course } : {}),
    },
    ...("of" in requirement ? named(requirement.of) : []),
  ]);

export const programNames = (requirementsFile: string, file: RequirementsFile): ProgramNames => ({
  requirementsFile,
  program: { id: file.program.id, name: file.program.name },
  requirements: named([...file.requirements, ...file.tracks.flatMap((track) => track.requirements)]),
});

/** The names in each of these files that the Workspace holds and could read, each file once. */
export const namesIn = (
  requirementsFiles: readonly string[],
  loaded: ReadonlyMap<string, LoadedRequirements>,
): ProgramNames[] =>
  [...new Set(requirementsFiles)].flatMap((name) => {
    const file = loaded.get(name)?.file;
    return file === undefined ? [] : [programNames(name, file)];
  });
