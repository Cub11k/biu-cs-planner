import { expect, it } from "vitest";
import { createApiClient } from "../api.ts";
import {
  chooseCohort,
  choosePrograms,
  fetchProgress,
  fetchRequirementsFiles,
  nameTickCourses,
  pinCourse,
  tickManual,
  unpinCourse,
  untickManual,
  creditsOf,
  standingOf,
  unplacedCourses,
  whatIfChanges,
  type EvaluatedProgram,
} from "./progress.ts";

/**
 * The half of Progress that lives in `web` (#288): what the typed client sends, and what it makes
 * of every answer the API can give. The Program is invented (ADR-0006).
 */
const TOKEN = "Zm9vYmFyLXRoaXMtaXMtd2hhdC1hLXJlYWwtdG9rZW4tbG9va3MtbGlrZQ";

const SERVED = {
  cohort: { academicYear: 2026, semester: "fall" },
  programs: [],
  stoppedEarly: false,
  solverWarnings: [],
  programWarnings: [],
  pinWarnings: [
    { kind: "pin-file-not-chosen", courseNumber: "89-110", requirementId: "intro", requirementsFile: "math" },
  ],
  programNames: [{ requirementsFile: "math", program: { id: "math", name: { he: "מתמטיקה" } }, requirements: [] }],
  version: "a".repeat(64),
  warnings: [{ kind: "cohort-unreadable" }],
};

function client(answer: (request: Request) => Response | Promise<Response>) {
  const sent: Request[] = [];
  const fetchImpl = (async (input, init) => {
    const request = new Request(new URL(String(input), "http://localhost:8900"), init);
    sent.push(request);
    return answer(request);
  }) as typeof fetch;
  return { sent, api: createApiClient(() => TOKEN, fetchImpl) };
}

it("asks for Progress with the launch token, and reads what is served", async () => {
  const { sent, api } = client(() => Response.json(SERVED));

  const result = await fetchProgress(api);

  expect(new URL(sent[0]!.url).pathname).toBe("/api/progress");
  expect(sent[0]!.headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
  expect(result).toEqual({
    kind: "served",
    cohort: { academicYear: 2026, semester: "fall" },
    programs: [],
    stoppedEarly: false,
    solverWarnings: [],
    programWarnings: [],
    pinWarnings: SERVED.pinWarnings,
    stateWarnings: [{ kind: "cohort-unreadable" }],
    programNames: SERVED.programNames,
    version: "a".repeat(64),
  });
});

it("sends each edit to its route with the revision it was based on", async () => {
  const { sent, api } = client(() => Response.json(SERVED));
  const pin = { courseNumber: "89-110", requirementsFile: "cs-2027", requirementId: "intro" };
  const tick = { requirementsFile: "cs-2027", requirementId: "hebrew" };

  await pinCourse(api, pin, "v1");
  await unpinCourse(api, pin, "v2");
  await tickManual(api, tick, "v3");
  await untickManual(api, tick, "v4");
  await nameTickCourses(api, tick, ["89-110"], "v5");

  expect(sent.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
    "POST /api/progress/pins",
    "DELETE /api/progress/pins",
    "POST /api/progress/ticks",
    "DELETE /api/progress/ticks",
    "PUT /api/progress/ticks/courses",
  ]);
  expect(await Promise.all(sent.map((request) => request.json()))).toEqual([
    { ...pin, basedOn: "v1" },
    { ...pin, basedOn: "v2" },
    { ...tick, basedOn: "v3" },
    { ...tick, basedOn: "v4" },
    { ...tick, courseNumbers: ["89-110"], basedOn: "v5" },
  ]);
});

it("reads a refusal, a 401, an unreadable body and no server apart", async () => {
  const refused = client(() => Response.json({ reason: "state-file-changed", warnings: [] }, { status: 409 }));
  expect(await fetchProgress(refused.api)).toEqual({ kind: "refused", reason: "state-file-changed" });

  const unauthorized = client(() => Response.json({ error: "unauthorized" }, { status: 401 }));
  expect(await fetchProgress(unauthorized.api)).toEqual({ kind: "unauthorized" });

  const html = client(() => new Response("<html>", { status: 500 }));
  expect(await fetchProgress(html.api)).toEqual({ kind: "unreadable-answer" });
  const notJson = client(() => new Response("nope", { status: 200 }));
  expect(await fetchProgress(notJson.api)).toEqual({ kind: "unreadable-answer" });

  const gone = client(() => {
    throw new TypeError("fetch failed");
  });
  expect(await fetchProgress(gone.api)).toEqual({ kind: "unreachable" });
});

it("chooses the Programs as a whole list, and reads what became of it", async () => {
  const saved = client(() => Response.json({ cohort: null, programs: [], programWarnings: [], warnings: [] }));
  expect(await choosePrograms(saved.api, [{ requirementsFile: "cs-2027", track: "ai" }], "v1")).toEqual({
    kind: "saved",
  });
  expect(saved.sent[0]!.method).toBe("PUT");
  expect(await saved.sent[0]!.json()).toEqual({
    programs: [{ requirementsFile: "cs-2027", track: "ai" }],
    basedOn: "v1",
  });

  const refused = client(() => Response.json({ reason: "workspace-not-ready", warnings: [] }, { status: 409 }));
  expect(await choosePrograms(refused.api, [], undefined)).toEqual({
    kind: "refused",
    reason: "workspace-not-ready",
  });
  const unauthorized = client(() => Response.json({ error: "unauthorized" }, { status: 401 }));
  expect(await choosePrograms(unauthorized.api, [], undefined)).toEqual({ kind: "unauthorized" });
  const gone = client(() => {
    throw new TypeError("fetch failed");
  });
  expect(await choosePrograms(gone.api, [], undefined)).toEqual({ kind: "unreachable" });
});

it("lists the Requirements Files, or nothing when they cannot be had", async () => {
  const files = [{ name: "notes", status: "not-requirements", warnings: [] }];
  expect(await fetchRequirementsFiles(client(() => Response.json({ files })).api)).toEqual(files);
  expect(
    await fetchRequirementsFiles(client(() => Response.json({ reason: "workspace-refused" }, { status: 409 })).api),
  ).toBeUndefined();
});

it("reads a server that sends no Cohort as having none", async () => {
  const { cohort: _left, ...older } = SERVED;
  const result = await fetchProgress(client(() => Response.json(older)).api);
  expect(result).toMatchObject({ kind: "served", cohort: null });
});

it("sets the Cohort, clears it with null, and reads a refusal and a missing server apart (#331)", async () => {
  const saved = client(() => Response.json({ cohort: null, programs: [], programWarnings: [], warnings: [] }));
  expect(await chooseCohort(saved.api, { academicYear: 2026, semester: "spring" }, "v1")).toEqual({ kind: "saved" });
  expect(await chooseCohort(saved.api, null, "v2")).toEqual({ kind: "saved" });
  expect(saved.sent.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
    "PUT /api/cohort",
    "PUT /api/cohort",
  ]);
  expect(await Promise.all(saved.sent.map((request) => request.json()))).toEqual([
    { cohort: { academicYear: 2026, semester: "spring" }, basedOn: "v1" },
    { cohort: null, basedOn: "v2" },
  ]);

  const refused = client(() => Response.json({ reason: "state-file-changed", warnings: [] }, { status: 409 }));
  expect(await chooseCohort(refused.api, null, "v1")).toEqual({ kind: "refused", reason: "state-file-changed" });
  const unreadable = client(() => new Response("<html>", { status: 500 }));
  expect(await chooseCohort(unreadable.api, null, "v1")).toEqual({ kind: "unreadable-answer" });
  const gone = client(() => {
    throw new TypeError("fetch failed");
  });
  expect(await chooseCohort(gone.api, null, "v1")).toEqual({ kind: "unreachable" });
});

it("asks for a what-if's Progress with the Programs as JSON in the query, and nothing else (#289)", async () => {
  const { sent, api } = client(() => Response.json(SERVED));

  const result = await fetchProgress(api, [{ requirementsFile: "cs-2027", track: "ai" }]);

  expect(sent[0]!.method).toBe("GET");
  const url = new URL(sent[0]!.url);
  expect(url.pathname).toBe("/api/progress");
  expect(JSON.parse(url.searchParams.get("whatIf")!)).toEqual([{ requirementsFile: "cs-2027", track: "ai" }]);
  expect(result).toMatchObject({ kind: "served", version: "a".repeat(64) });
  // and a plain read carries no what-if at all
  await fetchProgress(api);
  expect(new URL(sent[1]!.url).search).toBe("");
});

/** A Program evaluated with these nodes, each `[id, completed, projected, children]`. */
type Node = [string, string, string, Node[]?];
function program(nodes: Node[]): EvaluatedProgram {
  const node = ([id, completed, projected, children = []]: Node): unknown => ({
    id,
    kind: "course",
    completed: { status: completed, courses: [] },
    projected: { status: projected, courses: [] },
    children: children.map(node),
  });
  return { progress: { requirements: nodes.map(node) } } as unknown as EvaluatedProgram;
}

it("pairs a what-if's Requirements with the real ones by id, never by position", () => {
  const real = program([
    ["intro", "satisfied", "satisfied"],
    ["electives", "missing", "satisfied"],
    ["robotics", "partial", "satisfied"],
  ]);
  // the same base in another order, the robotics Track swapped for the AI one
  const whatIf = program([
    ["electives", "satisfied", "satisfied"],
    ["ai", "missing", "missing", [["ml", "satisfied", "satisfied"]]],
    ["intro", "missing", "satisfied"],
  ]);

  // a nested Requirement only the what-if has, already met, is neither gained nor lost, and
  // `electives`, which the Plan would meet, is met on both sides
  expect(whatIfChanges(real, whatIf)).toEqual({ satisfied: [], missing: ["ai"], dropped: ["robotics"] });
  expect(whatIfChanges(whatIf, real)).toEqual({ satisfied: [], missing: [], dropped: ["ai", "ml"] });
  expect(whatIfChanges(program([["core", "partial", "partial"]]), program([["core", "missing", "satisfied"]]))).toEqual({
    satisfied: ["core"],
    missing: [],
    dropped: [],
  });
  expect(whatIfChanges(real, real)).toEqual({ satisfied: [], missing: [], dropped: [] });
});

it("reads a Requirement's standing over both lenses, what is completed first (#483)", () => {
  const standing = (completed: string, projected: string) => standingOf(program([["one", completed, projected]]).progress.requirements[0]!);
  expect(standing("satisfied", "satisfied")).toBe("done");
  expect(standing("partial", "satisfied")).toBe("planned");
  expect(standing("missing", "partial")).toBe("missing");
});

it("says what a degree still asks for, never below nothing, and leaves it out when the file has no total (#483)", () => {
  const credits = (completed: number, projected: number, degreeCredits?: number) =>
    creditsOf({ progress: { totalCredits: { completed, projected }, degreeCredits } } as unknown as EvaluatedProgram);
  expect(credits(40, 60, 100)).toEqual({ done: 40, planned: 20, degree: { needed: 100, left: 40 } });
  expect(credits(90, 110, 100)).toEqual({ done: 90, planned: 20, degree: { needed: 100, left: 0 } });
  expect(credits(40, 60)).toEqual({ done: 40, planned: 20 });
});

it("takes the credits from the Pool the degree's total names, never from every Course (#489)", () => {
  const progress = {
    totalCredits: { completed: 60, projected: 90 },
    degreeCredits: 100,
    degreePool: { id: "department", credits: { completed: 40, projected: 55 } },
  };
  expect(creditsOf({ progress } as unknown as EvaluatedProgram)).toEqual({ done: 40, planned: 15, degree: { needed: 100, left: 45 } });
});

it("finds the Courses no Requirement counts, by the number they count under and past a total (#483)", () => {
  const node = (kind: string, completed: string[], projected: string[], children: unknown[] = []) => ({
    id: kind,
    kind,
    completed: { courses: completed },
    projected: { courses: projected },
    children,
  });
  const evaluated = {
    progress: {
      requirements: [
        node("allOf", ["89-110"], ["89-110"], [node("course", ["89-110"], ["89-110"])]),
        node("credits", [], ["89-320"]),
        node("total", ["10-001", "89-110"], ["10-001", "89-110", "89-320"]),
      ],
    },
    candidates: [
      { courseNumber: "10-001", requirementIds: [] },
      { courseNumber: "89-109", requirementIds: ["course"], countsAs: "89-110" },
      { courseNumber: "89-320", requirementIds: ["credits"] },
    ],
  } as unknown as EvaluatedProgram;
  expect(unplacedCourses(evaluated)).toEqual(["10-001"]);
});

/** The screen loops over the Programs and the chooser over the files, so neither may be missing (#382). */
it("reads a served answer with no Programs as unreadable, and one with no files as nothing had", async () => {
  expect(await fetchProgress(client(() => Response.json({})).api)).toEqual({ kind: "unreadable-answer" });
  expect(await fetchRequirementsFiles(client(() => Response.json({})).api)).toBeUndefined();
  expect(await fetchRequirementsFiles(client(() => Response.json({ files: "notes" })).api)).toBeUndefined();
});
