import { describe, expect, it } from "vitest";
import type { AttemptFacts as Attempt, Pin, Status } from "../state/schema.ts";
import { evaluateProgress, type EvaluatedRequirement, type Placement } from "./evaluate.ts";
import { parseRequirementsFile } from "./file.ts";
import { CURRENT_REQUIREMENTS_SCHEMA_VERSION, type RequirementsFile } from "./schema.ts";
import { solveAssignment } from "./solve.ts";

// `surplusOf` (#457): a `credits` Requirement that takes only what is beyond another's quota.

function read(parts: Record<string, unknown>) {
  const { file, warnings } = parseRequirementsFile({
    schemaVersion: CURRENT_REQUIREMENTS_SCHEMA_VERSION,
    program: { id: "p", name: { he: "תכנית" } },
    ...parts,
  });
  if (!file) throw new Error("fixture is not a Requirements File");
  return { file, warnings };
}

const attempt = (courseNumber: string, status: Status = "passed"): Attempt => ({
  courseNumber,
  academicYear: 2027,
  semester: "fall",
  status,
});
const passed = (...courses: string[]) => courses.map((course) => attempt(course));
const planned = (...courses: string[]) => courses.map((course) => attempt(course, "planned"));

function nodesOf(requirements: readonly EvaluatedRequirement[]): EvaluatedRequirement[] {
  return requirements.flatMap((node) => [node, ...nodesOf(node.children)]);
}

/** Solves, evaluates what the solver returned, and says what each `credits` Requirement counts. */
function solve(file: RequirementsFile, attempts: Attempt[], pins: Pin[] = []) {
  const solution = solveAssignment({ programs: [{ file }], attempts, pins });
  const progress = evaluateProgress({ file, attempts, assignment: solution.assignments[0]! });
  const lens = (which: "completed" | "projected") =>
    Object.fromEntries(nodesOf(progress.requirements).map((n) => [n.id, n[which].credits?.counted]));
  return {
    completed: lens("completed"),
    projected: lens("projected"),
    warnings: [...solution.warnings, ...progress.warnings],
    assignment: solution.assignments[0]!,
    stoppedEarly: solution.stoppedEarly,
  };
}

// Two clusters and Completion, as the 89101 single major has them: 1xx, 2xx, and 3xx of its own.
const ONE = ["89-101", "89-102", "89-103", "89-104"];
const TWO = ["89-201", "89-202", "89-203"];
const OWN = ["89-301", "89-302"];
const credits = (id: string, min: number, pool: string, surplusOf?: unknown) => ({
  id,
  kind: "credits",
  min,
  pool,
  ...(surplusOf === undefined ? {} : { surplusOf }),
});
const degree = (surplusOf?: unknown, parts: Record<string, unknown> = {}) => ({
  courses: [...ONE, ...TWO, ...OWN].map((number) => ({ number, credits: 5 })),
  pools: [
    { id: "one", kind: "list", courses: ONE },
    { id: "two", kind: "list", courses: TWO },
    { id: "all", kind: "list", courses: [...ONE, ...TWO, ...OWN] },
  ],
  requirements: [
    credits("cluster-1", 15, "one"),
    credits("cluster-2", 10, "two"),
    credits("completion", 10, "all", surplusOf),
  ],
  ...parts,
});
const { file } = read(degree(["cluster-1", "cluster-2"]));

describe("a surplus", () => {
  it("counts nothing toward Completion while the cluster is short", () => {
    const { completed, warnings } = solve(file, passed("89-101", "89-102"));

    expect(completed).toEqual({ "cluster-1": 10, "cluster-2": 0, completion: 0 });
    expect(warnings).toEqual([]);
  });

  it.each([
    ["cluster 1", ONE, { "cluster-1": 15, "cluster-2": 0, completion: 5 }],
    ["cluster 2", TWO, { "cluster-1": 0, "cluster-2": 10, completion: 5 }],
    ["both", [...ONE, ...TWO], { "cluster-1": 15, "cluster-2": 10, completion: 10 }],
    ["one of them alone", [...ONE, "89-201"], { "cluster-1": 15, "cluster-2": 5, completion: 5 }],
  ])("counts the Course beyond the quota of %s", (_, courses, counted) => {
    expect(solve(file, passed(...courses)).completed).toEqual(counted);
  });

  it("counts a Course no named Requirement accepts as usual", () => {
    expect(solve(file, passed("89-101", ...OWN)).completed).toEqual({
      "cluster-1": 5,
      "cluster-2": 0,
      completion: 10,
    });
  });

  it("is freed by a planned Course in the projected lens alone", () => {
    const { completed, projected } = solve(file, [...passed(...ONE.slice(0, 3)), ...planned("89-104")]);

    expect(completed).toMatchObject({ "cluster-1": 15, completion: 0 });
    expect(projected).toMatchObject({ "cluster-1": 15, completion: 5 });
  });

  it("does not depend on where in the file the Requirements stand", () => {
    const { file: reversed } = read(degree(undefined, {
      requirements: [
        credits("completion", 10, "all", ["cluster-1", "cluster-2"]),
        credits("cluster-2", 10, "two"),
        credits("cluster-1", 15, "one"),
      ],
    }));

    expect(solve(reversed, passed(...ONE)).completed).toMatchObject({ "cluster-1": 15, completion: 5 });
  });

  it("counts as before in a file without the field", () => {
    expect(solve(read(degree()).file, passed("89-101", "89-102")).completed).toMatchObject({ completion: 10 });
  });

  it("finishes the search for a student far into the degree", () => {
    expect(solve(file, passed(...ONE, ...TWO, ...OWN)).stoppedEarly).toBe(false);
    expect(solve(file, passed(...ONE, "89-201", "89-301")).stoppedEarly).toBe(false);
  });

  it("counts both ways where the file shares, for each Course the quota could spare", () => {
    const doubleCounting = { within: [{ requirements: ["cluster-1", "completion"] }] };
    const { file: sharing } = read(degree(["cluster-1"], { doubleCounting }));

    expect(solve(sharing, passed(...ONE.slice(0, 3))).completed).toMatchObject({ "cluster-1": 15, completion: 0 });
    expect(solve(sharing, passed(...ONE)).completed).toMatchObject({ "cluster-1": 20, completion: 20 });
  });
});

it("reports and does not count a placement that is not surplus, whoever made the Assignment", () => {
  const placements: Placement[] = [
    { courseNumber: "89-101", requirementIds: ["completion"] },
    { courseNumber: "89-301", requirementIds: ["completion"] },
  ];
  const progress = evaluateProgress({
    file,
    attempts: passed("89-101", "89-301"),
    assignment: { completed: placements, projected: placements },
  });

  const completion = nodesOf(progress.requirements).find((n) => n.id === "completion")!;
  expect(completion.completed).toMatchObject({ courses: ["89-301"], credits: { counted: 5 } });
  expect(progress.warnings).toEqual([
    { kind: "assignment-not-surplus", courseNumber: "89-101", requirementId: "completion" },
  ]);
});

it("does not let a refused Course use up an exclusive", () => {
  const exclusive = { id: "either", kind: "exclusive", courses: ["89-101", "89-301"] };
  const { file: limited } = read(degree(undefined, {
    requirements: [exclusive, credits("completion", 10, "all", ["cluster-1"]), credits("cluster-1", 15, "one")],
  }));
  const placements: Placement[] = passed("89-101", "89-301").map(({ courseNumber }) => ({
    courseNumber,
    requirementIds: ["completion"],
  }));
  const { requirements } = evaluateProgress({
    file: limited,
    attempts: passed("89-101", "89-301"),
    assignment: { completed: placements, projected: placements },
  });

  expect(requirements[0]!.completed.courses).toEqual(["89-301"]);
  expect(requirements[1]!.completed.courses).toEqual(["89-301"]);
});

it("counts a Course whose quota is met once a refused one stops using up an exclusive", () => {
  const { file: limited } = read(degree(undefined, {
    requirements: [
      { id: "either", kind: "exclusive", courses: ["89-101", "89-102"] },
      credits("completion", 10, "all", ["quota"]),
      credits("quota", 5, "one"),
    ],
  }));
  const on = (courseNumber: string, id: string) => ({ courseNumber, requirementIds: [id] });
  const completed = [on("89-101", "completion"), on("89-102", "quota"), on("89-103", "completion")];
  const { requirements, warnings } = evaluateProgress({
    file: limited,
    attempts: passed("89-101", "89-102", "89-103"),
    assignment: { completed, projected: completed },
  });

  expect(requirements.map((r) => r.completed.courses)).toEqual([["89-102"], ["89-103"], ["89-102"]]);
  expect(warnings).toEqual([
    { kind: "assignment-not-surplus", courseNumber: "89-101", requirementId: "completion" },
  ]);
});

describe("a Pin to a Requirement that takes a surplus", () => {
  const pins: Pin[] = [{ courseNumber: "89-101", requirementId: "completion" }];
  const unmet = { kind: "pin-not-surplus", courseNumber: "89-101", requirementId: "completion" };

  it("does not count there while the quota is unmet, and says so", () => {
    const { completed, warnings } = solve(file, passed("89-101", "89-102", "89-103"), pins);

    expect(completed).toMatchObject({ "cluster-1": 15, completion: 0 });
    expect(warnings).toEqual([unmet]);
  });

  it("is honoured once the other Courses meet the quota", () => {
    const { assignment, warnings } = solve(file, passed(...ONE), pins);

    expect(assignment.completed).toContainEqual({ courseNumber: "89-101", requirementIds: ["completion"] });
    expect(warnings).toEqual([]);
  });

  it("is honoured in the projected lens alone when a planned Course meets the quota", () => {
    const { completed, projected, warnings } = solve(
      file,
      [...passed("89-101", "89-102", "89-103"), ...planned("89-104")],
      pins,
    );

    expect(completed).toMatchObject({ completion: 0 });
    expect(projected).toMatchObject({ completion: 5 });
    expect(warnings).toEqual([unmet]);
  });

  it("comes before satisfying more Requirements, as every Pin does", () => {
    // 89-104 alone could meet "other"; the Pin needs it in cluster 1.
    const base = degree(undefined);
    const { file: competing } = read({
      ...base,
      pools: [...base.pools, { id: "last", kind: "list", courses: ["89-103", "89-104"] }],
      requirements: [
        credits("cluster-1", 15, "one"),
        credits("other", 5, "last"),
        credits("another", 5, "last"),
        credits("completion", 10, "all", ["cluster-1"]),
      ],
    });

    const { completed, warnings } = solve(competing, passed(...ONE), pins);

    expect(completed).toEqual({ "cluster-1": 15, other: 0, another: 0, completion: 5 });
    expect(warnings).toEqual([]);
  });

  it("holds in a double major, and frees the Course for the other Program when it does not", () => {
    const { file: other } = read(degree(undefined, { requirements: [credits("elsewhere", 5, "one")] }));
    const attempts = passed("89-101");
    const solution = solveAssignment({ programs: [{ file }, { file: other }], attempts, pins });

    expect(solution.assignments[0]!.completed).toEqual([]);
    expect(solution.assignments[1]!.completed).toEqual([
      { courseNumber: "89-101", requirementIds: ["elsewhere"] },
    ]);
    expect(solution.warnings).toEqual([unmet]);
  });
});

describe("Pins on one Course in more than one place", () => {
  const { file: other } = read(degree(undefined, { requirements: [credits("elsewhere", 5, "one")] }));
  const surplusPin = { courseNumber: "89-101", requirementId: "completion", program: 0 };
  const plainPin = { courseNumber: "89-101", requirementId: "elsewhere", program: 1 };

  it.each([
    ["is unmet", passed("89-101")],
    ["is met", passed(...ONE)],
  ])("lets the Pin that waits on no quota win in a double major, when the quota %s", (_, attempts) => {
    const programs = [{ file }, { file: other }];
    const { assignments, warnings } = solveAssignment({ programs, attempts, pins: [surplusPin, plainPin] });

    expect(assignments[1]!.completed).toContainEqual({ courseNumber: "89-101", requirementIds: ["elsewhere"] });
    expect(warnings).toEqual([{ kind: "pin-conflict", courseNumber: "89-101", requirementId: "completion" }]);
  });

  it("says another Pin took the Course when both wait on a quota and one is honoured", () => {
    const both = [surplusPin, { ...surplusPin, program: 1 }];
    const { warnings } = solveAssignment({ programs: [{ file }, { file }], attempts: passed(...ONE), pins: both });

    expect(warnings).toEqual([{ kind: "pin-conflict", courseNumber: "89-101", requirementId: "completion" }]);
  });

  it("keeps a Course at its other Pin when the one that waits is refused", () => {
    const doubleCounting = { within: [{ requirements: ["cluster-1", "completion"] }] };
    const { file: sharing } = read(degree(["cluster-1"], { doubleCounting }));
    const pins = [surplusPin, { ...surplusPin, requirementId: "cluster-1" }];
    const { assignments, warnings } = solveAssignment({
      programs: [{ file: sharing }, { file: other }],
      attempts: passed("89-101"),
      pins,
    });

    expect(assignments.map((a) => a.completed)).toEqual([
      [{ courseNumber: "89-101", requirementIds: ["cluster-1"] }],
      [],
    ]);
    expect(warnings).toEqual([{ kind: "pin-not-surplus", courseNumber: "89-101", requirementId: "completion" }]);
  });

  it("does not blame the quota for a Pin an exclusive keeps out", () => {
    const base = degree();
    const { file: limited } = read({
      ...base,
      requirements: [
        { id: "either", kind: "exclusive", courses: ["89-101", "89-102"] },
        credits("cluster-1", 5, "one"),
        credits("completion", 10, "all", ["cluster-1"]),
      ],
    });
    const pins = ["89-101", "89-102"].map((courseNumber) => ({ courseNumber, requirementId: "completion" }));

    expect(solve(limited, passed("89-101", "89-102", "89-103"), pins).warnings).toEqual([]);
  });
});

describe("a name that cannot be followed", () => {
  const two = passed("89-101", "89-102");

  it("is a Warning and asks nothing, when no Requirement has it", () => {
    const { file: dangling, warnings } = read(degree(["cluster-9"]));

    expect(warnings).toEqual([{ kind: "unknown-requirement", at: "requirements[2]", id: "cluster-9" }]);
    expect(solve(dangling, two).completed).toMatchObject({ completion: 10 });
  });

  it("is a Warning and asks nothing, when it names a Requirement with no quota of credits", () => {
    const parts = degree(["must", "cluster-1"]);
    const { file: mixed, warnings } = read({
      ...parts,
      requirements: [...parts.requirements, { id: "must", kind: "course", course: "89-301" }],
    });

    expect(warnings).toEqual([{ kind: "surplus-not-credits", at: "requirements[2]", id: "must" }]);
    expect(solve(mixed, two).completed).toMatchObject({ completion: 0 });
  });

  it("is a Warning when the field stands on a Requirement that is not a credits one", () => {
    const { file: misplaced, warnings } = read(degree(undefined, {
      requirements: [{ id: "all-of", kind: "allOf", of: [], surplusOf: ["cluster-1"] }],
    }));

    expect(warnings).toEqual([{ kind: "surplus-not-credits", at: "requirements[0]", id: "all-of" }]);
    expect(misplaced.requirements).toHaveLength(1);
  });

  it("is a Warning and asks nothing, when it leads back to itself", () => {
    const { file: self, warnings } = read(degree(["completion", "cluster-1"]));

    expect(warnings).toEqual([{ kind: "surplus-loop", at: "requirements[2]", id: "completion" }]);
    expect(solve(self, two).completed).toMatchObject({ "cluster-1": 10, completion: 0 });
  });

  it("is a Warning for each name in a loop, and leaves the names outside it", () => {
    const { file: looping, warnings } = read(degree(undefined, {
      requirements: [
        credits("cluster-1", 15, "one"),
        credits("a", 5, "all", ["b", "cluster-1"]),
        credits("b", 5, "all", ["c"]),
        credits("c", 5, "all", ["a"]),
      ],
    }));

    expect(warnings).toEqual([
      { kind: "surplus-loop", at: "requirements[1]", id: "b" },
      { kind: "surplus-loop", at: "requirements[2]", id: "c" },
      { kind: "surplus-loop", at: "requirements[3]", id: "a" },
    ]);
    expect(solve(looping, two).completed).toEqual({ "cluster-1": 0, a: 0, b: 5, c: 5 });
  });

  it("asks nothing when it names a Requirement of a Track that is not chosen", () => {
    const parts = degree(["of-track"]);
    const { file: tracked, warnings } = read({
      ...parts,
      tracks: [{ id: "ai", name: { he: "בינה" }, requirements: [credits("of-track", 15, "one")] }],
    });
    const counted = (track?: string) => {
      const chosen = track === undefined ? {} : { track };
      const { assignments } = solveAssignment({ programs: [{ file: tracked, ...chosen }], attempts: two });
      return assignments[0]!.completed.filter((p) => p.requirementIds.includes("completion")).length;
    };

    expect(warnings).toEqual([]);
    expect(counted()).toBe(2);
    expect(counted("ai")).toBe(0);
  });

  it("neither throws nor hangs on a chain far longer than any file has", () => {
    const long = Array.from({ length: 500 }, (_, i) => credits(`r${i}`, 5, i % 2 ? "one" : "all", [`r${i + 1}`]));

    const { file: chained, warnings } = read(degree(undefined, { requirements: long }));

    expect(warnings).toEqual([{ kind: "unknown-requirement", at: "requirements[499]", id: "r500" }]);
    expect(solve(chained, passed("89-101")).completed).toMatchObject({ r499: 5, r498: 0 });
  });
});

it("reads a file of many names in about the time its length takes", () => {
  // Each names every earlier one: 45,000 names, no loop. Following each name on its own took minutes.
  const dense = Array.from({ length: 300 }, (_, i) =>
    credits(`r${i}`, 5, "one", Array.from({ length: i }, (_, j) => `r${j}`)),
  );

  const { file: many, warnings } = read(degree(undefined, { requirements: dense }));

  expect(warnings).toEqual([]);
  expect(solve(many, passed("89-101")).completed).toMatchObject({ r0: 5, r1: 0, r299: 0 });
});

it("asks what a capped quota would count without the Course, whichever Course that is", () => {
  const { file: capped } = read(degree(undefined, {
    requirements: [
      { id: "both", kind: "allOf", of: [{ id: "cap", kind: "cap", max: 5, pool: "one" }, credits("quota", 5, "one")] },
      credits("completion", 10, "all", ["quota"]),
    ],
    doubleCounting: { within: [{ requirements: ["quota", "completion"] }] },
  }));

  expect(solve(capped, passed("89-101", "89-102")).completed).toMatchObject({ quota: 5, completion: 10 });
});

it("counts in a double major without the field as it did before (#457)", () => {
  const list = (id: string, ...courses: string[]) => ({ id, kind: "list", courses });
  const { file: first } = read({
    courses: ["89-1", "89-2", "89-3"].map((number) => ({ number, credits: 1 })),
    pools: [list("d", "89-1", "89-2"), list("a", "89-3")],
    requirements: [credits("d", 2, "d"), credits("a", 7, "a")],
  });
  const { file: second } = read({
    courses: [{ number: "89-1", credits: 4 }, { number: "89-2", credits: 2 }, { number: "89-3", credits: 1 }],
    pools: [list("a", "89-2"), list("d", "89-1")],
    requirements: [credits("a", 1, "a"), credits("d", 8, "d"), { id: "m", kind: "course", course: "89-3" }],
  });
  const { assignments } = solveAssignment({
    programs: [{ file: first }, { file: second }],
    attempts: [...planned("89-1", "89-3"), ...passed("89-2")],
    pins: [{ courseNumber: "89-3", requirementId: "a", program: 0 }],
  });

  expect(assignments[1]!.projected).toEqual([
    { courseNumber: "89-1", requirementIds: ["d"] },
    { courseNumber: "89-2", requirementIds: ["a"] },
  ]);
});

describe("against every Assignment there is", () => {
  /** Mulberry32: a small generator whose seed makes every run the same. */
  function random(seed: number) {
    let state = seed;
    const next = () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const below = (n: number) => Math.floor(next() * n);
    const chance = (p: number) => next() < p;
    const some = <T>(from: readonly T[], p: number) => from.filter(() => chance(p));
    return { below, chance, some };
  }

  const COURSES = ["89-1", "89-2", "89-3", "89-4"];

  /**
   * One generated Program, and what the brute force needs to know of it in its own words. A
   * Requirement only names earlier ones of a shuffled order, so no name is in a loop; the
   * names that must be ignored are added on top, and `quotas` leaves them out.
   */
  function generated(seed: number) {
    const { below, chance, some } = random(seed);
    const courses = COURSES.slice(0, 3 + below(2));
    const worth = new Map(courses.map((number) => [number, 1 + below(4)]));
    const leaves = ["a", "b", "c", "d"].slice(0, 2 + below(3)).map((id) => ({
      id,
      min: 1 + below(7),
      courses: some(courses, 0.7),
      quotas: [] as string[],
    }));
    const rank = new Map(leaves.map(({ id }) => [id, below(1000)]));
    for (const leaf of leaves) {
      const earlier = leaves.filter((other) => rank.get(other.id)! < rank.get(leaf.id)!);
      leaf.quotas = some(earlier.map(({ id }) => id), 0.6);
    }
    const nodes: unknown[] = leaves.map(({ id, min, quotas }) =>
      credits(id, min, `pool-${id}`, [...quotas, ...(chance(0.1) ? [id, "nobody", "must"] : [])]),
    );
    if (chance(0.3)) nodes.push({ id: "must", kind: "course", course: courses[0] });
    const limits = [
      { id: "cap", kind: "cap", max: 1 + below(6), pool: "pool-a" },
      { id: "cap-2", kind: "cap", max: 1 + below(6), pool: "pool-b" },
      { id: "only", kind: "exclusive", courses: courses.slice(0, 2) },
    ].filter(() => chance(0.3));
    // Limits over a group hold for it alone, so a quota can be capped and what takes its surplus not.
    const inside = chance(0.5) ? limits.splice(0) : [];
    const grouped = inside.length > 0 || chance(0.3)
      ? [...limits, { id: "some", kind: "nOf", n: 1 + below(2), of: [...inside, ...nodes.splice(0, 2)] }, ...nodes]
      : [...limits, ...nodes];
    const { file: built } = read({
      courses: courses.map((number) => ({ number, credits: worth.get(number) })),
      pools: leaves.map((leaf) => ({ id: `pool-${leaf.id}`, kind: "list", courses: leaf.courses })),
      requirements: grouped,
      doubleCounting: { within: chance(0.3) ? [{ requirements: ["a", "b"] }] : [] },
    });
    const target = leaves[below(leaves.length)]!;
    const pins: Pin[] = chance(0.5) && target.courses.length > 0
      ? some(target.courses, 0.6).map((courseNumber) => ({ courseNumber, requirementId: target.id }))
      : [];
    return { file: built, courses, worth, leaves, pins, limited: limits.length + inside.length > 0 };
  }
  type Case = ReturnType<typeof generated>;

  /** Every set of Requirements each Course may be on, by the file's own words. */
  function placesOf({ file: built, courses, leaves }: Case): string[][][] {
    const shares = built.doubleCounting.within.length > 0;
    const must = built.requirements.find((r) => r.kind === "course");
    return courses.map((course) => {
      const single = leaves.filter((leaf) => leaf.courses.includes(course)).map((leaf) => leaf.id);
      if (must?.kind === "course" && must.course === course) single.push(must.id);
      const both = shares && single.includes("a") && single.includes("b") ? [["a", "b"]] : [];
      return [[], ...single.map((id) => [id]), ...both];
    });
  }

  /** The ruling as it is worded, with no order of evaluation: every Course is where it may be. */
  function followsTheRule({ courses, worth, leaves }: Case, places: string[][]): boolean {
    return leaves.every((leaf) =>
      courses.every((course, c) => {
        if (!places[c]!.includes(leaf.id)) return true;
        return leaf.quotas.every((name) => {
          const quota = leaves.find(({ id }) => id === name)!;
          if (!quota.courses.includes(course)) return true;
          const others = courses.filter((_, o) => o !== c && places[o]!.includes(name));
          return others.reduce((sum, other) => sum + worth.get(other)!, 0) >= quota.min;
        });
      }),
    );
  }

  function* everyWay(places: string[][][], from = 0): Generator<string[][]> {
    if (from === places.length) return yield [];
    for (const rest of everyWay(places, from + 1)) for (const place of places[from]!) yield [place, ...rest];
  }

  /** What an Assignment is worth: Pins that wait on a quota and count, then satisfied nodes. */
  function worthOf(example: Case, placements: Placement[]) {
    const { file: built, courses, pins } = example;
    const progress = evaluateProgress({
      file: built,
      attempts: passed(...courses),
      assignment: { completed: placements, projected: [] },
    });
    const nodes = nodesOf(progress.requirements);
    const satisfied = [...nodes, { completed: { status: progress.status.completed } }];
    const waiting = pins.filter((pin) => waits(example, pin));
    const counting = waiting.filter(({ courseNumber, requirementId }) =>
      nodes.find(({ id }) => id === requirementId)!.completed.courses.includes(courseNumber),
    );
    return {
      refused: progress.warnings.filter((w) => w.kind === "assignment-not-surplus"),
      pins: counting.length,
      missed: waiting.filter((pin) => !counting.includes(pin)).map((pin) => `${pin.courseNumber} ${pin.requirementId}`),
      satisfied: satisfied.filter((node) => node.completed.status === "satisfied").length,
    };
  }

  const waits = ({ leaves }: Case, { courseNumber, requirementId }: Pin): boolean =>
    leaves
      .find(({ id }) => id === requirementId)!
      .quotas.some((name) => leaves.find(({ id }) => id === name)!.courses.includes(courseNumber));

  /** Solves the Programs together and compares with every Assignment they have. */
  function check(seed: number, programs: Case[]) {
    let best = { pins: -1, satisfied: -1 };
    const total = (reached: { pins: number; satisfied: number }[]) => ({
      pins: reached.reduce((sum, r) => sum + r.pins, 0),
      satisfied: reached.reduce((sum, r) => sum + r.satisfied, 0),
    });
    const allowed = programs.map((example) => {
      const { courses, pins, limited } = example;
      return [...everyWay(placesOf(example))].flatMap((places) => {
        const held = pins.every((pin) => {
          const place = places[courses.indexOf(pin.courseNumber)]!;
          return waits(example, pin) || (place.length === 1 && place[0] === pin.requirementId);
        });
        if (!held) return [];
        const placements = courses.map((courseNumber, c) => ({ courseNumber, requirementIds: places[c]! }));
        const reached = worthOf(example, placements);
        // A cap or an exclusive changes what a quota counts, which the wording above leaves out.
        if (!limited) expect(reached.refused.length === 0, `seed ${seed}`).toBe(followsTheRule(example, places));
        return reached.refused.length > 0 ? [] : [{ places, reached }];
      });
    });
    const weigh = (reached: { pins: number; satisfied: number }[]) => {
      const sum = total(reached);
      if (sum.pins > best.pins || (sum.pins === best.pins && sum.satisfied > best.satisfied)) best = sum;
    };
    for (const first of allowed[0]!) {
      if (allowed[1] === undefined) weigh([first.reached]);
      for (const second of allowed[1] ?? []) {
        const twice = first.places.some((place, c) => place.length > 0 && (second.places[c]?.length ?? 0) > 0);
        if (!twice) weigh([first.reached, second.reached]);
      }
    }

    const solution = solveAssignment({
      programs: programs.map((example) => ({ file: example.file })),
      attempts: passed(...COURSES.slice(0, Math.max(...programs.map((p) => p.courses.length)))),
      pins: programs.flatMap(({ pins }, program) => pins.map((pin) => ({ ...pin, program }))),
    });
    const found = programs.map((example, p) => worthOf(example, solution.assignments[p]!.completed));

    expect(solution.stoppedEarly, `seed ${seed}`).toBe(false);
    expect(found.flatMap((f) => f.refused), `seed ${seed}`).toEqual([]);
    expect(total(found), `seed ${seed}`).toEqual(best);
    // Both Programs use the same ids here, and two Warnings that read the same are given once.
    const missed = new Set(found.flatMap((f) => f.missed)).size;
    // A Pin an exclusive keeps out is not the quota's doing, so it raises no Warning.
    if (programs.some(({ limited }) => limited)) expect(solution.warnings.length).toBeLessThanOrEqual(missed);
    else expect(solution.warnings, `seed ${seed}`).toHaveLength(missed);
  }

  it("finds the most Pins and then the most satisfied Requirements, by the ruling's own words", () => {
    for (let seed = 1; seed <= 200; seed++) check(seed, [generated(seed)]);
    // The first case where a waiting Pin that an exclusive drops would break the bound if it counted.
    check(329, [generated(329)]);
  }, 30_000);

  it("does so across the two Programs of a double major, where a Course counts in one", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const [first, second] = [generated(seed), generated(seed + 1_000_000)];
      // Two Pins that wait on nothing cannot both hold one Course: "Pins" in solve.test.ts has that.
      const held = first.pins.filter((pin) => !waits(first, pin)).map((pin) => pin.courseNumber);
      const pins = second.pins.filter((pin) => waits(second, pin) || !held.includes(pin.courseNumber));
      check(seed, [first, { ...second, pins }]);
    }
  }, 30_000);
});
