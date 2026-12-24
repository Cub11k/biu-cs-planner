// node planner.checks.js: the rules both prototypes lean on. Looks are a human job.
import assert from "node:assert";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const P = vm.runInThisContext(readFileSync(new URL("planner.js", import.meta.url), "utf8") + "; P");
const cross = (a, b) => a && b && a.day === b.day && a.from < b.to && b.from < a.to;

assert.deepEqual(P.clashes().map((c) => [c.n, c.other]), [["89-2511", "89-4410"]], "the seeded Clash is said once");
assert.deepEqual(P.missing("89-3312"), ["T"]);
const s = P.suggest();
assert.ok(s.length > 0);
for (const x of s) for (const a of x.groups) for (const b of x.groups) assert.ok(a === b || !cross(a.at, b.at), "a suggestion has no Clash");
assert.ok(s.every((x, i) => !i || s[i - 1].blocked <= x.blocked), "fewer blocked minutes come first");
assert.deepEqual(P.diffs().map((d) => d.kind + d.n), ["add89-4410", "drop89-7700"]);
const p = P.progress();
assert.equal(p.rows.find((r) => r.id === "y1").state, "done");
assert.equal(p.rows.flatMap((r) => r.courses).length, new Set(p.rows.flatMap((r) => r.courses.map((c) => c.id))).size, "a Course counts once");
console.log("ok");
