import type { AttemptFacts, Status } from "../state/schema.ts";
import { semesterIndex } from "../state/semester-order.ts";
import type { Policies, Pool, Requirement, RequirementsFile } from "./schema.ts";

/**
 * The engine the Progress evaluation and the Assignment solver share: one Program's Requirement
 * tree compiled into a flat list, and the one function that says what a set of placements adds
 * up to. Evaluation calls it once per lens; the solver calls it once per Assignment it weighs,
 * so the two can never disagree about what an Assignment satisfies.
 *
 * Nothing here executes anything from the file. A Pool is matched by string comparison (a list,
 * a prefix) or by comparing whole numbers (a range), and the one regular expression in this
 * module is a literal (ADR-0007).
 */

export type RequirementStatus = "satisfied" | "partial" | "missing";

export type Lens = "completed" | "projected";

export type Lenses<T> = { completed: T; projected: T };

/**
 * One node of the compiled tree. Nodes are in preorder with the Program itself at index 0, so a
 * node's subtree is the contiguous run of indices from its own up to `end`.
 */
export interface CompiledNode {
  index: number;
  /** `undefined` for the Program itself, which is an all-of of its top-level Requirements. */
  requirement: Requirement | undefined;
  parent: number;
  children: number[];
  end: number;
}

/** A within-Program double-counting permission, its Requirement ids resolved to nodes. */
interface Permission {
  nodes: number[];
  pool: string | undefined;
}

export interface CompiledProgram {
  file: RequirementsFile;
  nodes: CompiledNode[];
  byId: ReadonlyMap<string, number>;
  /** `undefined` when no Track was asked for, or the file has no Track by that id. */
  track: string | undefined;
  /** Node indices of every `cap` and `exclusive`, in preorder. */
  caps: number[];
  exclusives: number[];
  permissions: Permission[];
  /** Node indices of the leaves that take Courses, each after those whose surplus it takes, else in preorder. */
  leaves: number[];
  /** By `credits` leaf, the leaves its `surplusOf` names, without the names that are ignored. */
  surplusOf: ReadonlyMap<number, readonly number[]>;
  canonical: (courseNumber: string) => string;
  /** Credits of a canonical course number, or `undefined` when the file does not give them. */
  credits: (course: string) => number | undefined;
  /** Whether the Course table has an entry for a canonical course number. */
  inTable: (course: string) => boolean;
  /** Pool membership of a canonical course number. A Pool that is not defined holds nothing. */
  poolHas: (poolId: string, course: string) => boolean;
}

/** The Program root, plus each Requirement in preorder. */
function flatten(top: readonly Requirement[]): CompiledNode[] {
  const nodes: CompiledNode[] = [];
  const visit = (requirement: Requirement | undefined, parent: number): number => {
    const index = nodes.length;
    const node: CompiledNode = { index, requirement, parent, children: [], end: index + 1 };
    nodes.push(node);
    const children =
      requirement === undefined
        ? top
        : requirement.kind === "allOf" || requirement.kind === "nOf"
          ? requirement.of
          : [];
    for (const child of children) node.children.push(visit(child, index));
    node.end = nodes.length;
    return index;
  };
  visit(undefined, -1);
  return nodes;
}

/**
 * The course number an Equivalence chain ends at. A chain that loops is a mistake in the file,
 * which the reader reports as `equivalence-loop`; every member of the loop is then
 * read as its smallest member, which is at least the same answer from wherever the loop is
 * entered.
 */
function canonicalizer(file: RequirementsFile): (courseNumber: string) => string {
  const next = new Map(file.equivalences.map((e) => [e.from, e.to]));
  return (courseNumber) => {
    const visited: string[] = [];
    let current = courseNumber;
    while (next.has(current)) {
      if (visited.includes(current)) {
        const loop = visited.slice(visited.indexOf(current));
        return [...loop].sort()[0]!;
      }
      visited.push(current);
      current = next.get(current)!;
    }
    return current;
  };
}

/** A literal pattern, never built from data (ADR-0007): the number part of a course number. */
const DIGITS = /^\d+$/;

function poolMatcher(pool: Pool, canonical: (c: string) => string): (course: string) => boolean {
  switch (pool.kind) {
    case "list": {
      const members = new Set(pool.courses.map(canonical));
      return (course) => members.has(course);
    }
    case "prefix":
      return (course) => course.startsWith(pool.prefix);
    case "range":
      return (course) => {
        const hyphen = course.indexOf("-");
        if (hyphen < 0) return false;
        const digits = course.slice(hyphen + 1);
        if (course.slice(0, hyphen) !== pool.department || !DIGITS.test(digits)) return false;
        const number = Number(digits);
        return number >= pool.from && number <= pool.to;
      };
  }
}

/**
 * Everything reachable from `starts`, each after what it leads to, visiting each once. It keeps a
 * stack of its own: a file may chain more Requirements than the call stack holds.
 */
function postorder<T>(starts: Iterable<T>, next: (at: T) => readonly T[], visited = new Set<T>()): T[] {
  const ordered: T[] = [];
  for (const start of starts) {
    if (visited.has(start)) continue;
    visited.add(start);
    const pending = [{ at: start, rest: next(start).values() }];
    while (pending.length > 0) {
      const { at, rest } = pending.at(-1)!;
      const step = rest.next();
      if (step.done) {
        ordered.push(at);
        pending.pop();
      } else if (!visited.has(step.value)) {
        visited.add(step.value);
        pending.push({ at: step.value, rest: next(step.value).values() });
      }
    }
  }
  return ordered;
}

/** One name in a `surplusOf`, and why it is ignored when it is. */
export interface SurplusLink {
  from: Requirement;
  to: string;
  ignored?: "unknown" | "not-credits" | "loop";
}

/**
 * Every name in every `surplusOf` of the file, its Tracks included (#457). A name is ignored when no
 * Requirement has it, when that Requirement is not a `credits` one and so has no quota to be beyond,
 * and when it leads back to where it stands, itself included: neither end of a loop could be
 * settled first. The reader warns about exactly the names the engine ignores, since both ask here.
 */
export function surplusLinks(file: RequirementsFile): SurplusLink[] {
  const everything = [...file.requirements, ...file.tracks.flatMap((t) => t.requirements)];
  const requirements = flatten(everything).flatMap((node) => node.requirement ?? []);
  const byId = new Map(requirements.map((r) => [r.id, r]));
  const namesOf = (id: string): readonly string[] => {
    const requirement = byId.get(id);
    return requirement?.kind === "credits" ? (requirement.surplusOf ?? []) : [];
  };
  // Names lead back to each other exactly within one strongly connected component (Kosaraju), found
  // in one pass each way, so a file of many names costs no more than its length.
  const namedBy = new Map<string, string[]>();
  for (const id of byId.keys()) {
    for (const name of namesOf(id)) {
      const names = namedBy.get(name);
      if (names === undefined) namedBy.set(name, [id]);
      else names.push(id);
    }
  }
  const component = new Map<string, string>();
  const visited = new Set<string>();
  for (const root of postorder(byId.keys(), namesOf).reverse()) {
    for (const id of postorder([root], (at) => namedBy.get(at) ?? [], visited)) component.set(id, root);
  }
  return requirements.flatMap((from) =>
    [...new Set(from.kind === "credits" ? from.surplusOf : [])].map((to): SurplusLink => {
      const named = byId.get(to);
      if (named === undefined) return { from, to, ignored: "unknown" };
      if (named.kind !== "credits") return { from, to, ignored: "not-credits" };
      return component.get(to) === component.get(from.id) ? { from, to, ignored: "loop" } : { from, to };
    }),
  );
}

/**
 * Compiles one Program with its Track. The Track's Requirements sit beside the base rule set's,
 * as siblings under the Program. A Track the file does not have is reported by the caller and
 * the base rule set is compiled alone.
 */
export function compileProgram(file: RequirementsFile, track?: string): CompiledProgram {
  const chosen = track === undefined ? undefined : file.tracks.find((t) => t.id === track);
  const nodes = flatten([...file.requirements, ...(chosen?.requirements ?? [])]);
  const byId = new Map<string, number>();
  const caps: number[] = [];
  const exclusives: number[] = [];
  for (const node of nodes) {
    if (node.requirement === undefined) continue;
    byId.set(node.requirement.id, node.index);
    if (node.requirement.kind === "cap") caps.push(node.index);
    if (node.requirement.kind === "exclusive") exclusives.push(node.index);
  }

  const canonical = canonicalizer(file);
  const table = new Map(file.courses.map((c) => [canonical(c.number), c]));
  const pools = new Map(file.pools.map((p) => [p.id, poolMatcher(p, canonical)]));
  const permissions = file.doubleCounting.within.map((permission) => ({
    nodes: permission.requirements.flatMap((id) => {
      const index = byId.get(id);
      return index === undefined ? [] : [index];
    }),
    pool: permission.pool,
  }));

  // A name in a Track the student has not chosen is no Requirement of theirs, so it asks nothing.
  const surplusOf = new Map<number, number[]>();
  for (const { from, to, ignored } of surplusLinks(file)) {
    const leaf = byId.get(from.id);
    const named = byId.get(to);
    if (ignored !== undefined || leaf === undefined || named === undefined) continue;
    const names = surplusOf.get(leaf);
    if (names === undefined) surplusOf.set(leaf, [named]);
    else names.push(named);
  }

  return {
    file,
    nodes,
    byId,
    track: chosen?.id,
    caps,
    exclusives,
    permissions,
    leaves: postorder(
      nodes.filter(({ requirement: r }) => r?.kind === "credits" || r?.kind === "course").map((n) => n.index),
      (leaf) => surplusOf.get(leaf) ?? [],
    ),
    surplusOf,
    canonical,
    credits: (course) => table.get(course)?.credits,
    inTable: (course) => table.has(course),
    poolHas: (poolId, course) => pools.get(poolId)?.(course) ?? false,
  };
}

/** Whether a node is in the subtree rooted at `root`, itself included. */
export function within(program: CompiledProgram, root: number, node: number): boolean {
  return node >= root && node < program.nodes[root]!.end;
}

/** Whether a leaf takes this canonical course: its own Course, or a member of its Pool. */
export function accepts(program: CompiledProgram, node: number, course: string): boolean {
  const requirement = program.nodes[node]!.requirement;
  if (requirement?.kind === "course") return program.canonical(requirement.course) === course;
  if (requirement?.kind === "credits") return program.poolHas(requirement.pool, course);
  return false;
}

/** The leaves that must be satisfied without this course before it counts at `leaf` (`surplusOf`). */
export function quotasBefore(program: CompiledProgram, leaf: number, course: string): number[] {
  return (program.surplusOf.get(leaf) ?? []).filter((named) => accepts(program, named, course));
}

/** Every leaf that takes this canonical course, in preorder. */
export function leavesAccepting(program: CompiledProgram, course: string): number[] {
  return program.nodes.filter((node) => accepts(program, node.index, course)).map((n) => n.index);
}

/**
 * Whether one Course may count toward both of two different leaves. By default it may not: a
 * Course counts once among sibling Requirements, and any two leaves lie below two different
 * children of the node where their paths meet. A permission lifts that when the two leaves lie
 * below two different Requirements it names, and the Course is in its Pool when it has one.
 */
export function mayShare(program: CompiledProgram, a: number, b: number, course: string): boolean {
  if (a === b) return false;
  return program.permissions.some((permission) => {
    if (permission.pool !== undefined && !program.poolHas(permission.pool, course)) return false;
    return permission.nodes.some(
      (first, i) =>
        within(program, first, a) &&
        permission.nodes.some((second, j) => i !== j && within(program, second, b)),
    );
  });
}

/**
 * Whether a cap or an exclusive could stop this course counting at this leaf. Only then can
 * leaving the course off the leaf ever be better than placing it, which is what the solver asks.
 */
export function constrained(program: CompiledProgram, leaf: number, course: string): boolean {
  const scopeHolds = (limit: number) => within(program, program.nodes[limit]!.parent, leaf);
  return (
    program.caps.some((cap) => {
      const requirement = program.nodes[cap]!.requirement;
      return (
        requirement?.kind === "cap" && scopeHolds(cap) && program.poolHas(requirement.pool, course)
      );
    }) ||
    program.exclusives.some((exclusive) => {
      const requirement = program.nodes[exclusive]!.requirement;
      return (
        requirement?.kind === "exclusive" &&
        scopeHolds(exclusive) &&
        requirement.courses.some((c) => program.canonical(c) === course)
      );
    })
  );
}

// --- Attempts ---------------------------------------------------------------------------------

const DECIDED = new Set(["passed", "failed", "exempt", "credited"]);
const PENDING = new Set(["planned", "registered"]);

/** Whether one Attempt is a pass under the file's passing grade. Planned and registered never are. */
export function passes(attempt: AttemptFacts, passingGrade: number): boolean {
  if (attempt.status === "exempt" || attempt.status === "credited") return true;
  if (attempt.status !== "passed") return false;
  if (attempt.grade?.kind === "numeric") return attempt.grade.value >= passingGrade;
  if (attempt.grade?.kind === "pass-fail") return attempt.grade.passed;
  return true;
}

/**
 * The passing Attempts whose grade counts, out of one Course's Attempts, under the file's
 * `gradeAttempt` policy (#327, ruled A). `best`: every passing Attempt, since the best of them is
 * whichever meets a bar if any does. `latest`: the passing Attempts of the most recent Semester
 * that holds one, by Academic Year and then Semester; two in that Semester are both kept, which
 * keeps the answer independent of the order the Attempts are listed in.
 *
 * Only passing Attempts are ever in the answer, so a failed retake after a pass changes nothing:
 * the policy chooses *which passing grade* counts, never *whether* the Course was passed.
 */
export function countingAttempts<A extends AttemptFacts>(attempts: readonly A[], policies: Policies): A[] {
  const passing = attempts.filter((a) => DECIDED.has(a.status) && passes(a, policies.passingGrade));
  if (policies.gradeAttempt === "best" || passing.length === 0) return passing;
  const latest = Math.max(...passing.map(semesterIndex));
  return passing.filter((a) => semesterIndex(a) === latest);
}

/** Which status stands for a Course whose Attempts have several, so their order never decides it. */
const STATUS_ORDER = ["passed", "exempt", "credited", "registered", "planned"] as const;

/** Where a student stands with one Course, by its canonical course number. */
export interface Standing {
  completed: boolean;
  projected: boolean;
  /**
   * What the lenses go by, as one status: the pass that counts, else the Attempt still to come, else
   * `failed`, which a grade under the file's passing grade is too, whatever its Attempt says (#490).
   */
  status: Status;
  /** The course numbers the student's Attempts were written with, before Equivalences. */
  origins: string[];
}

/**
 * Each attempted Course, by canonical course number, and whether it counts in each lens.
 *
 * `completed`: some decided Attempt passed, under the file's passing grade. The `gradeAttempt`
 * policy does not enter into it: `latest` is the latest *passing* Attempt, as ADR-0009 words it,
 * so a pass followed by a failed retake is still a pass under either policy (#327). A planned or
 * registered Attempt decides nothing in this lens.
 *
 * `projected`: completed, or a planned or registered Attempt says the plan will complete it.
 */
export function standings(program: CompiledProgram, attempts: readonly AttemptFacts[]): Map<string, Standing> {
  const byCourse = new Map<string, AttemptFacts[]>();
  for (const attempt of attempts) {
    const course = program.canonical(attempt.courseNumber);
    byCourse.set(course, [...(byCourse.get(course) ?? []), attempt]);
  }

  const result = new Map<string, Standing>();
  for (const [course, list] of byCourse) {
    const counting = countingAttempts(list, program.file.policies);
    const completed = counting.length > 0;
    const pending = list.filter((a) => PENDING.has(a.status));
    const decisive = completed ? counting : pending;
    const origins = [...new Set(list.map((a) => a.courseNumber))].sort();
    result.set(course, {
      completed,
      projected: completed || pending.length > 0,
      status: STATUS_ORDER.find((status) => decisive.some((a) => a.status === status)) ?? "failed",
      origins,
    });
  }
  return result;
}

// --- Scoring ----------------------------------------------------------------------------------

/** Which courses count at each leaf: node index to canonical course numbers. */
export type Placements = ReadonlyMap<number, readonly string[]>;

/** What one node adds up to under one set of placements. */
export interface NodeOutcome {
  status: RequirementStatus;
  /** Courses counting anywhere in the node's subtree, sorted. */
  courses: string[];
  /**
   * `credits` and `total`: the credits counted. `cap`: the credits of its Pool counted below its
   * parent.
   */
  counted: number;
  /** `cap` only: the credits of its Pool its limit kept from counting. */
  cut: number;
  /** `credits`: courses placed here that do not count, a quota `surplusOf` names being unmet without them. */
  refused: string[];
  /** `allOf` and `nOf`: children met, and how many are needed. */
  met: number;
  needed: number;
}

/** A cap or exclusive limits; it never demands. These are left out of their parent's count. */
function isLimit(requirement: Requirement | undefined): boolean {
  return requirement?.kind === "cap" || requirement?.kind === "exclusive";
}

/** The sum of some courses' credits, one of them left out. */
function sumWithout(credits: ReadonlyMap<string, number>, left?: string): number {
  let sum = 0;
  for (const [course, amount] of credits) if (course !== left) sum += amount;
  return sum;
}

/**
 * What a set of placements adds up to, node by node, in preorder.
 *
 * Placements are trusted: the caller has already checked that each leaf accepts its courses and
 * that no course counts twice where it may not. Then, in order:
 *
 * 1. Each `exclusive` keeps one of its Courses below its parent, the first it meets walking the
 *    leaves in preorder and each leaf's courses in course-number order, and takes the others off
 *    every leaf there.
 * 2. Each `credits` leaf, in preorder but after the ones it takes the surplus of, counts its
 *    courses' credits in course-number order. A course in the Pool of a `cap` whose parent holds the
 *    leaf counts only as much as every such cap has left, so a Course can count in part. A course
 *    that a leaf named by `surplusOf` also accepts is refused unless that leaf reaches its minimum
 *    without the course (#457). If the Course an
 *    `exclusive` kept was refused, everything is scored again without that placement, so that one
 *    which does not count never keeps out one which would.
 * 3. Each `total` counts the credits of every course in `counted`, or of those in its Pool, each
 *    once and in full: it takes no placement, so neither the Assignment nor a cap nor an
 *    exclusive changes it (#328).
 * 4. Statuses are settled from the leaves up.
 *
 * `relaxed` skips step 1, and in step 2 lets each leaf count capped credits up to the sum of the
 * maxima over it, as if no other leaf had used any. A `surplusOf` is then held to those larger
 * counts, so it refuses only what every Assignment would. More placements then never mean fewer
 * satisfied nodes, and no Assignment counts more at any leaf than this does, which is what makes
 * the result an upper bound the solver can prune against.
 */
export function score(
  program: CompiledProgram,
  placements: Placements,
  ticked: ReadonlySet<string>,
  counted: readonly string[],
  relaxed = false,
): NodeOutcome[] {
  const { nodes } = program;
  const placed = new Map<number, string[]>();
  for (const [leaf, courses] of placements) placed.set(leaf, [...courses].sort());

  const outcomes: NodeOutcome[] = nodes.map(() => ({
    status: "missing",
    courses: [],
    counted: 0,
    cut: 0,
    refused: [],
    met: 0,
    needed: 0,
  }));

  if (!relaxed) {
    for (const exclusive of program.exclusives) {
      const requirement = nodes[exclusive]!.requirement;
      if (requirement?.kind !== "exclusive") continue;
      const listed = new Set(requirement.courses.map(program.canonical));
      const scope = nodes[nodes[exclusive]!.parent]!;
      let kept: string | undefined;
      for (let leaf = scope.index; leaf < scope.end; leaf++) {
        const courses = placed.get(leaf);
        if (!courses) continue;
        placed.set(
          leaf,
          courses.filter((course) => {
            if (!listed.has(course)) return true;
            kept ??= course;
            return course === kept;
          }),
        );
      }
      if (kept !== undefined) outcomes[exclusive]!.courses = [kept];
    }
  }

  const remaining = new Map<number, number>();
  for (const cap of program.caps) {
    const requirement = nodes[cap]!.requirement;
    if (requirement?.kind === "cap") remaining.set(cap, requirement.max);
  }

  /** By `credits` leaf already counted, what it counts leaving one course out. */
  const countedWithout = new Map<number, (course: string) => number>();
  const mayCount = (leaf: number, course: string): boolean =>
    quotasBefore(program, leaf, course).every((quota) => {
      const named = nodes[quota]!.requirement;
      return named?.kind === "credits" && countedWithout.get(quota)!(course) >= named.min;
    });

  for (const leaf of program.leaves) {
    const node = nodes[leaf]!;
    if (node.requirement?.kind !== "credits") continue;
    const outcome = outcomes[leaf]!;
    const here: string[] = [];
    for (const course of placed.get(leaf) ?? []) (mayCount(leaf, course) ? here : outcome.refused).push(course);
    placed.set(leaf, here);
    const capsHere = program.caps.filter((cap) => within(program, nodes[cap]!.parent, node.index));
    const limitsOf = (course: string) =>
      capsHere.filter((cap) => {
        const capRequirement = nodes[cap]!.requirement;
        return capRequirement?.kind === "cap" && program.poolHas(capRequirement.pool, course);
      });

    if (relaxed) {
      // However the caps' budgets are shared out, the credits of capped courses that count at
      // this one leaf never exceed the sum of the maxima of the caps over it. Free courses count
      // in full. Both only grow with more placements, so the bound stays a bound.
      const free = new Map<string, number>();
      const capped = new Map<string, number>();
      for (const course of here) {
        (limitsOf(course).length === 0 ? free : capped).set(course, program.credits(course) ?? 0);
      }
      const ceiling = capsHere.reduce((sum, cap) => {
        const capRequirement = nodes[cap]!.requirement;
        return sum + (capRequirement?.kind === "cap" ? capRequirement.max : 0);
      }, 0);
      const without = (course?: string) =>
        sumWithout(free, course) + Math.min(sumWithout(capped, course), ceiling);
      outcome.counted = without();
      countedWithout.set(leaf, without);
      continue;
    }

    const allow = (course: string, budgets: Map<number, number>): number => {
      const limits = limitsOf(course);
      const allowed = Math.min(program.credits(course) ?? 0, ...limits.map((cap) => budgets.get(cap)!));
      for (const cap of limits) budgets.set(cap, budgets.get(cap)! - allowed);
      return allowed;
    };
    const before = new Map(remaining);
    for (const course of here) {
      const allowed = allow(course, remaining);
      for (const cap of limitsOf(course)) {
        outcomes[cap]!.counted += allowed;
        outcomes[cap]!.cut += (program.credits(course) ?? 0) - allowed;
      }
      outcome.counted += allowed;
    }
    countedWithout.set(leaf, (left) => {
      if (!here.includes(left)) return outcome.counted;
      const budgets = new Map(before);
      return here.reduce((sum, course) => (course === left ? sum : sum + allow(course, budgets)), 0);
    });
  }

  const held = new Set(program.exclusives.flatMap((exclusive) => outcomes[exclusive]!.courses));
  for (const leaf of program.leaves) {
    const idle = outcomes[leaf]!.refused.find((course) => held.has(course));
    if (idle === undefined) continue;
    // One at a time: the Course this lets in may meet the quota another was refused for.
    const others = placements.get(leaf)!.filter((course) => course !== idle);
    const settled = score(program, new Map([...placements, [leaf, others]]), ticked, counted, relaxed);
    settled[leaf]!.refused.push(idle);
    return settled;
  }

  for (const node of nodes) {
    const requirement = node.requirement;
    if (requirement?.kind !== "total") continue;
    const outcome = outcomes[node.index]!;
    outcome.courses = counted.filter(
      (course) => requirement.pool === undefined || program.poolHas(requirement.pool, course),
    );
    outcome.counted = outcome.courses.reduce((sum, course) => sum + (program.credits(course) ?? 0), 0);
  }

  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index]!;
    const requirement = node.requirement;
    const outcome = outcomes[index]!;
    const courses = new Set<string>([...outcome.courses, ...(placed.get(index) ?? [])]);

    if (requirement === undefined || requirement.kind === "allOf" || requirement.kind === "nOf") {
      const demands = node.children.filter((child) => !isLimit(nodes[child]!.requirement));
      outcome.met = demands.filter((child) => outcomes[child]!.status === "satisfied").length;
      outcome.needed = requirement?.kind === "nOf" ? requirement.n : demands.length;
      const progressing = demands.some((child) => outcomes[child]!.status !== "missing");
      outcome.status =
        outcome.met >= outcome.needed ? "satisfied" : progressing ? "partial" : "missing";
      for (const child of node.children) for (const c of outcomes[child]!.courses) courses.add(c);
    } else if (requirement.kind === "course") {
      outcome.status = courses.size > 0 ? "satisfied" : "missing";
    } else if (requirement.kind === "credits" || requirement.kind === "total") {
      outcome.status =
        outcome.counted >= requirement.min
          ? "satisfied"
          : outcome.counted > 0
            ? "partial"
            : "missing";
    } else if (requirement.kind === "manual") {
      outcome.status = ticked.has(requirement.id) ? "satisfied" : "missing";
    } else {
      outcome.status = "satisfied";
    }
    outcome.courses = [...courses].sort();
  }

  return outcomes;
}
