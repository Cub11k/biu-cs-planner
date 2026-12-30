import { Hono } from "hono";
import { expect, it } from "vitest";
import { createApi } from "./api.ts";
import { builtUiRoot, serveBuiltUi } from "./ui.ts";
import { fileSystemWorkspace } from "./workspace.fs.ts";

/**
 * The launch-token guard is mounted on `/api/*`, so it stands only as long as the router matches
 * that wildcard. Hono 4.13.15 and older skipped it for some paths holding an encoded line
 * terminator (GHSA-h7mg-cq63-vhpq, #530), so every route is asked with one, not a sample.
 */
const TERMINATORS = ["%0A", "%0D", "%E2%80%A8", "%E2%80%A9"];

// nothing here gets past the guard, so no folder is ever read
const api = createApi({
  workspace: fileSystemWorkspace("no-such-workspace"),
  token: "test-launch-token-long-enough-to-look-like-a-real-one",
  changes: { changeCount: () => 0 },
});
/** Under the UI's catch-all, as `bin.ts` serves it: other routes, so another matcher. */
const served = new Hono().route("/", api).get("*", serveBuiltUi(builtUiRoot()));

const VALUES: Readonly<Record<string, string>> = { year: "2027", semester: "fall", courseNumber: "89-110" };
const routes = api.routes.filter((route) => route.method !== "ALL" && route.path.startsWith("/api/"));

/** The path with the terminator after each segment under `/api/` in turn, the last one included. */
const withTerminator = (path: string, terminator: string): string[] => {
  const segments = path.split("/").map((part) => (part.startsWith(":") ? (VALUES[part.slice(1)] ?? "x") : part));
  return segments
    .map((_, at) => segments.map((part, index) => (index === at ? part + terminator : part)).join("/"))
    .slice(2);
};

it.each([
  ["the API alone", api],
  ["the API under the UI, as it is served", served],
])("asks for the launch token on every route of %s, whatever line terminator its path holds", async (_, app) => {
  const answers = await Promise.all(
    routes.flatMap(({ method, path }) =>
      TERMINATORS.flatMap((terminator) => withTerminator(path, terminator)).map(async (asked) => {
        const { status } = await app.request(asked, { method, headers: { "Content-Type": "application/json" } });
        return `${method} ${asked} ${status}`;
      }),
    ),
  );

  expect(answers.filter((answer) => !answer.endsWith(" 401"))).toEqual([]);
  // the routes were really listed: a plain one and one that ends in a parameter
  expect(answers).toContain("GET /api/workspace%0A 401");
  expect(answers).toContain("GET /api/catalog/2027/offerings/89-110%0A 401");
});
