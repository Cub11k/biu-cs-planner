import {
  courseEntry,
  equivalentCourse,
  parseCatalogFile,
  requirementsAccepting,
  type CourseSet,
  type LocalizedText,
  type Offering,
  type OfferingPattern,
  type Prerequisite,
  type RequirementsFile,
  type RequirementsFileWarning,
  type StateFileWarning,
} from "@biu-cs-planner/core";
import { readStateFile, type EditRefused } from "./edit.ts";
import { programNames, type ProgramNames } from "./names.ts";
import { DEFAULT_STATE_FILE } from "./picks.ts";
import { loadRequirementsFiles } from "./requirements.ts";
import { WorkspaceRefusedError, type CatalogRef, type Workspace } from "./workspace.ts";

/**
 * What the Plan screen needs to draw a Course on a card (#292): its name and its credits, for any
 * year — a future one included, which has no Catalog (ADR-0008).
 *
 * **Requirements Files first**: the chosen Programs' own, in their order, then every other file in
 * the order the Workspace lists them, so a Course's credits are, for a Course a chosen Program's file
 * names, the ones the credit-load check reads (`checkPlan` takes them from the first Program whose
 * file gives them). Equivalences are not applied: a Course is known by the number its file uses.
 * **A card's credits, not a column's total**: the total is the Plan answer's `semesterCredits`
 * (#352), which applies Equivalences, reads only the chosen Programs' files and halves a Year-long
 * Course whose two halves share an Academic Year — so two such cards each print the year's credits
 * while their columns count half, and a Course only another file names has credits on its card and
 * counts as unknown in its column. **A name the files do not
 * give comes from the most recent Catalog** the Workspace holds and can read. A Catalog's credits
 * are never taken: they are a sum of weekly hours, not the Course's credits, and the Plan is checked
 * against the Requirements File alone (`docs/design.md`, "Plan").
 *
 * **A read, and never a refusal.** A file or folder the Workspace will not read, or a State File it
 * cannot parse, only means fewer Courses are known; the card then shows the course number alone.
 * Nothing here writes, and no path goes in or out.
 */
export type CourseFacts = { courseNumber: string; name?: LocalizedText; credits?: number };

export type CoursesView = { courses: CourseFacts[] };

export type CoursesOptions = {
  /** Defaults to `DEFAULT_STATE_FILE`; a State File is named, never a path. */
  stateFile?: string;
};

/** The readable Requirements Files, the chosen Programs' before the rest. */
async function filesInOrder(workspace: Workspace, stateFile: string): Promise<RequirementsFile[]> {
  const loaded = await loadRequirementsFiles(workspace);
  if (loaded.kind === "refused") return [];
  const read = await readStateFile(workspace, stateFile);
  const chosen = "refused" in read ? [] : read.state.programs.map((program) => program.requirementsFile);
  const rank = (name: string): number => {
    const at = chosen.indexOf(name);
    return at < 0 ? chosen.length : at;
  };
  return loaded.files
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => rank(a.entry.listed.name) - rank(b.entry.listed.name) || a.index - b.index)
    .flatMap(({ entry }) => (entry.file === undefined ? [] : [entry.file]));
}

/** The Offerings of the most recent Catalog that can be read, or none. */
async function latestOfferings(workspace: Workspace): Promise<Offering[]> {
  let refs;
  try {
    refs = await workspace.list("catalog");
  } catch (error) {
    if (error instanceof WorkspaceRefusedError) return [];
    throw error;
  }
  const years = refs
    .filter((ref): ref is CatalogRef => ref.kind === "catalog")
    .sort((a, b) => b.academicYear - a.academicYear);
  for (const ref of years) {
    let stored: unknown;
    try {
      stored = await workspace.read(ref);
    } catch (error) {
      if (error instanceof WorkspaceRefusedError) continue;
      throw error;
    }
    const parsed = parseCatalogFile(stored);
    if (parsed.catalog !== undefined) return parsed.catalog.offerings;
  }
  return [];
}

/** Every Course the Requirements Files or the most recent Catalog know, with what they say of it. */
export async function readCourses(workspace: Workspace, options: CoursesOptions = {}): Promise<CoursesView> {
  const known = new Map<string, CourseFacts>();
  const facts = (courseNumber: string): CourseFacts => {
    let held = known.get(courseNumber);
    if (held === undefined) {
      held = { courseNumber };
      known.set(courseNumber, held);
    }
    return held;
  };

  for (const file of await filesInOrder(workspace, options.stateFile ?? DEFAULT_STATE_FILE)) {
    for (const course of file.courses) {
      const held = facts(course.number);
      if (held.name === undefined && course.name !== undefined) held.name = course.name;
      if (held.credits === undefined && course.credits !== undefined) held.credits = course.credits;
    }
  }

  for (const offering of await latestOfferings(workspace)) {
    const held = facts(offering.courseNumber);
    if (held.name === undefined) {
      held.name =
        offering.nameEnglish === undefined
          ? { he: offering.nameHebrew }
          : { he: offering.nameHebrew, en: offering.nameEnglish };
    }
  }

  return { courses: [...known.values()] };
}

/** A Prerequisite as the Requirements File has it, each named Course set with its name and its Courses. */
export type CoursePrerequisite =
  | Extract<Prerequisite, { kind: "passed" | "manual" }>
  /** A set the file does not define has no Courses here, as the Plan checks read it. */
  | (Extract<Prerequisite, { kind: "set" }> & Pick<CourseSet, "name" | "courses">)
  | { kind: "allOf" | "anyOf"; of: CoursePrerequisite[] };

/** What one chosen Program knows of a Course, or why its file could not be asked. */
export type CourseInProgram =
  | (ProgramNames & {
      track?: string;
      status: "read";
      /** Whether the file has an entry for the Course, without which its Prerequisites are not known. */
      listed: boolean;
      /** Set when the reader left something out of the file, so that what is not here may be in it. */
      incomplete?: true;
      /** The number the Program knows it by, when an Equivalence makes that another one. */
      countsAs?: string;
      credits?: number;
      offeringPattern?: OfferingPattern;
      prerequisites?: CoursePrerequisite;
      /** The Requirements it can count toward, in the file's order; the names of no other are given. */
      requirements: ProgramNames["requirements"];
    })
  /** As `ProgramProgress` says it of a file that cannot be evaluated. */
  | { requirementsFile: string; track?: string; status: "missing" | "not-requirements" | "refused" };

export type CourseView = {
  /** Each chosen Program, in the order the student chose them. Empty when none is chosen. */
  programs: CourseInProgram[];
  /** The Course and every Course named above, as far as `readCourses` knows them. */
  courses: CourseFacts[];
};

export type CourseResult = { kind: "served"; view: CourseView; warnings: StateFileWarning[] } | EditRefused;

function withSets(file: RequirementsFile, prerequisite: Prerequisite): CoursePrerequisite {
  if (prerequisite.kind === "set") {
    const set = file.courseSets.find((held) => held.id === prerequisite.set);
    return { ...prerequisite, ...(set?.name === undefined ? {} : { name: set.name }), courses: set?.courses ?? [] };
  }
  if (!("of" in prerequisite)) return prerequisite;
  return { kind: prerequisite.kind, of: prerequisite.of.map((child) => withSets(file, child)) };
}

/** The Warnings of a Requirements File that say a part of it was not read. */
const LEFT_OUT: ReadonlySet<string> = new Set<RequirementsFileWarning["kind"]>(["entry-dropped", "list-unreadable", "nested-too-deep"]);

function coursesIn(prerequisite: CoursePrerequisite): string[] {
  if (prerequisite.kind === "passed") return [prerequisite.course];
  if (prerequisite.kind === "set") return prerequisite.courses;
  return "of" in prerequisite ? prerequisite.of.flatMap(coursesIn) : [];
}

/**
 * What the student's Programs say of one Course (#563): its credits, Offering Pattern and Prerequisites
 * where the Requirements File gives them, and the Requirements it can count toward, each Program for
 * itself and through its own Equivalences.
 *
 * **It checks nothing against the Attempts**: whether a Prerequisite is met is the Plan's to say. A
 * Program whose file cannot be read is listed as that beside the others. A State File that cannot be
 * read is refused, because which Programs are chosen is then not known, and none would be a claim.
 */
export async function readCourse(
  workspace: Workspace,
  courseNumber: string,
  options: CoursesOptions = {},
): Promise<CourseResult> {
  const stateFile = options.stateFile ?? DEFAULT_STATE_FILE;
  const state = await readStateFile(workspace, stateFile);
  if ("refused" in state) return { kind: "refused", reason: state.refused, warnings: state.warnings };
  const loaded = await loadRequirementsFiles(workspace);

  const programs = state.state.programs.map(({ requirementsFile, track }): CourseInProgram => {
    const chosen = { requirementsFile, ...(track === undefined ? {} : { track }) };
    // a folder that would not be listed says nothing of what is in it, so no file is called missing
    if (loaded.kind === "refused") return { ...chosen, status: "refused" };
    const entry = loaded.files.find(({ listed }) => listed.name === requirementsFile);
    if (entry === undefined) return { ...chosen, status: "missing" };
    const { file } = entry;
    if (file === undefined) {
      return { ...chosen, status: entry.listed.status === "refused" ? "refused" : "not-requirements" };
    }
    const course = courseEntry(file, courseNumber);
    const countsAs = equivalentCourse(file, courseNumber);
    const names = programNames(requirementsFile, file);
    return {
      ...chosen,
      status: "read",
      program: names.program,
      listed: course !== undefined,
      ...("warnings" in entry.listed && entry.listed.warnings.some(({ kind }) => LEFT_OUT.has(kind)) ? { incomplete: true as const } : {}),
      ...(countsAs === courseNumber ? {} : { countsAs }),
      ...(course?.credits === undefined ? {} : { credits: course.credits }),
      ...(course?.offeringPattern === undefined ? {} : { offeringPattern: course.offeringPattern }),
      ...(course?.prerequisites === undefined ? {} : { prerequisites: withSets(file, course.prerequisites) }),
      requirements: requirementsAccepting(file, track, courseNumber).flatMap((id) =>
        names.requirements.filter((requirement) => requirement.id === id),
      ),
    };
  });

  const mentioned = new Set([
    courseNumber,
    ...programs.flatMap((program) =>
      program.status !== "read"
        ? []
        : [
            ...(program.countsAs === undefined ? [] : [program.countsAs]),
            ...(program.prerequisites === undefined ? [] : coursesIn(program.prerequisites)),
            ...program.requirements.flatMap(({ course }) => (course === undefined ? [] : [course])),
          ],
    ),
  ]);
  const { courses } = await readCourses(workspace, { stateFile });
  return {
    kind: "served",
    view: { programs, courses: courses.filter((course) => mentioned.has(course.courseNumber)) },
    warnings: state.warnings,
  };
}
