import { expect, it } from "vitest";
import { createApiClient } from "../api.ts";
import { fetchCandidates, fillVariant, generateVariant } from "./generator.ts";

/** The Generator's two requests (#445): the route and body each sends, and what each answer is read as. */
const FALL_2027 = { academicYear: 2027, semester: "fall" } as const;
const VERSION = "a".repeat(64);
const CHOICES = [{ courseNumber: "89-110", lessonType: "הרצאה", groupNumber: "01" }];

function client(answer: () => Response) {
  const sent: Request[] = [];
  const fetchImpl = (async (input, init) => {
    sent.push(new Request(new URL(String(input), "http://localhost:8900"), init));
    return answer();
  }) as typeof fetch;
  return { sent, api: createApiClient(() => "test-token", fetchImpl) };
}
const routeOf = (request: Request) => {
  const { pathname, search } = new URL(request.url);
  return [request.method, pathname + search];
};

it("asks for the candidates of the Variant named, or of the primary", async () => {
  const found = { candidates: [], leftOut: [], catalogWarnings: [] };
  const { sent, api } = client(() => Response.json(found));

  expect(await fetchCandidates(api, { ...FALL_2027, variant: "B", position: 1 })).toEqual(found);
  await fetchCandidates(api, FALL_2027);
  await fetchCandidates(api, { ...FALL_2027, variant: "B" }, {
    order: ["gaps", "start", "free-days", "blocked-time"],
    suggest: "new",
  });

  expect(sent.map(routeOf)).toEqual([
    ["GET", "/api/timetable/2027/fall/candidates?variant=B&position=1"],
    ["GET", "/api/timetable/2027/fall/candidates"],
    ["GET", "/api/timetable/2027/fall/candidates?variant=B&order=gaps&order=start&order=free-days&order=blocked-time&suggest=new"],
  ]);
});

it("reads a refusal, or an answer without its lists, as not had and never as no candidate", async () => {
  const refused = client(() => Response.json({ reason: "state-file-unreadable", warnings: [] }, { status: 409 }));
  const other = client(() => Response.json({ leftOut: [], catalogWarnings: [] }));

  expect(await fetchCandidates(refused.api, FALL_2027)).toBeUndefined();
  expect(await fetchCandidates(other.api, FALL_2027)).toBeUndefined();
});

it("sends the candidate with the Variant it was generated for and the revision", async () => {
  const { sent, api } = client(() => Response.json({ variantName: "B (generated 1)", picks: [], clashes: [] }));

  const answer = await generateVariant(api, { ...FALL_2027, variant: "B", position: 1 }, { choices: CHOICES }, "generated", VERSION);

  expect(answer).toMatchObject({ kind: "served", variantName: "B (generated 1)" });
  expect(routeOf(sent[0]!)).toEqual(["POST", "/api/timetable/2027/fall/variants/generated"]);
  await expect(sent[0]!.json()).resolves.toEqual({ variant: "B", position: 1, choices: CHOICES, word: "generated", basedOn: VERSION });
});

it("sends the candidate that fills in a Variant to that Variant", async () => {
  const { sent, api } = client(() => Response.json({ variantName: "B", picks: [], clashes: [] }));

  expect(await fillVariant(api, { ...FALL_2027, variant: "B", position: 1 }, CHOICES, VERSION)).toMatchObject({ kind: "served" });
  expect(routeOf(sent[0]!)).toEqual(["POST", "/api/timetable/2027/fall/variants/filled"]);
  await expect(sent[0]!.json()).resolves.toEqual({ variant: "B", position: 1, choices: CHOICES, basedOn: VERSION });
});

it.each([
  ["group-not-in-catalog", { kind: "candidate-gone" }],
  ["variant-not-found", { kind: "candidate-gone" }],
  ["state-file-changed", { kind: "refused", reason: "state-file-changed", warnings: [] }],
])("reads %s", async (reason, expected) => {
  const { api } = client(() => Response.json({ reason, warnings: [] }, { status: 409 }));

  expect(await generateVariant(api, { ...FALL_2027, variant: "A" }, { choices: CHOICES }, "generated", VERSION)).toEqual(expected);
  expect(await fillVariant(api, { ...FALL_2027, variant: "A" }, CHOICES, VERSION)).toEqual(expected);
});
