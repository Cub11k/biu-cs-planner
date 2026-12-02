import { expect, it } from "vitest";
import { fileWarningsSaid } from "./fileWarnings.ts";

it("says each kind once, in the order first met, and leaves the shell's and a refusal's to them (#172)", () => {
  expect(
    fileWarningsSaid([
      { kind: "timetable-not-unique" },
      { kind: "settings-unreadable" },
      { kind: "entry-dropped" },
      { kind: "file-unreadable" },
      { kind: "entry-dropped" },
      { kind: "a-kind-from-a-newer-server" },
      // a kind off the wire that names an inherited member is no kind this build knows
      { kind: "constructor" },
      { kind: "toString" },
    ]),
  ).toEqual(["fileWarningTimetableNotUnique", "fileWarningEntryDropped"]);
});
