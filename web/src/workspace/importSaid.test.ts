import { expect, it } from "vitest";
import { LANGUAGES, t } from "../i18n/strings.ts";
import type { CatalogImportWarning, RequirementsImportWarning, StoredCatalogWarning } from "./imports.ts";
import { catalogWarningSaid, importSaid, importWarningsSaid, requirementsWarningSaid, type Imported } from "./importSaid.ts";

const MEETING = { semester: "fall", day: "monday", start: "10:00", end: "12:00" } as const;
const GROUP = { courseNumber: "89-110", semesters: ["fall"], group: "01", lessonType: "הרצאה" } as const;

/** One of every kind, keyed by it, so a kind added to the contract is a compile error here. */
const CATALOG_WARNINGS: { [K in (CatalogImportWarning | StoredCatalogWarning)["kind"]]: object } = {
  "hours-do-not-divide": { courseNumber: "89-110", group: "01" },
  "meeting-unreadable": { courseNumber: "89-110", group: "01" },
  "hours-cell-not-one-range": { courseNumber: "89-110", group: "01", cell: "16:00 - 16:00 - 17:00" },
  "semester-unreadable": { courseNumber: "89-110", group: "01" },
  "group-meetings-overlap": { ...GROUP, first: MEETING, second: MEETING },
  "meeting-occupies-no-time": { ...GROUP, meeting: MEETING, shape: "does-not-advance" },
  "group-superseded": GROUP,
  "unusual-course-number": { courseNumber: "89-1" },
  "course-number-unreadable": { code: "8" },
  "detail-key-unreadable": { key: "89110|?" },
  "detail-without-offering": { courseNumber: "89-110", semesters: ["fall", "spring"] },
  "weekly-hours-unreadable": { courseNumber: "89-110" },
  "detail-group-unknown": { courseNumber: "89-110" },
  "detail-group-ambiguous": { courseNumber: "89-110", group: "01" },
  "detail-without-group": { lid: "808655" },
  "lid-not-unique": { lid: "808655" },
  "exam-unreadable": { courseNumber: "89-110" },
  "academic-year-mismatch": { catalog: 2026, part: 2027 },
  "provenance-missing": {},
  "file-unreadable": {},
  "schema-version-too-new": { found: 9 },
  "schema-version-unsupported": { found: 0 },
};

const AT = { at: "requirements[0]" };
const REQUIREMENTS_WARNINGS: { [K in RequirementsImportWarning["kind"]]: object } = {
  "file-unreadable": {},
  "schema-version-too-new": { found: 9 },
  "schema-version-unsupported": { found: 0 },
  "unsafe-key": { ...AT, key: "__proto__" },
  "entry-dropped": AT,
  "list-unreadable": AT,
  "section-unreadable": { at: "policies" },
  "nested-too-deep": AT,
  "duplicate-id": { ...AT, namespace: "pool", id: "core", first: "pools[0]" },
  "unknown-pool": { ...AT, pool: "electives" },
  "unknown-course-set": { ...AT, set: "maths" },
  "unknown-requirement": { ...AT, id: "core" },
  "surplus-not-credits": { ...AT, id: "core" },
  "surplus-loop": { ...AT, id: "core" },
  "equivalence-loop": { ...AT, course: "89-110" },
  "course-credits-missing": { ...AT, course: "89-110" },
};

it.each(LANGUAGES)("says every Warning of either import in a sentence of its own with nothing left to fill in, in %s", (language) => {
  const said = [
    ...Object.entries(CATALOG_WARNINGS).map(([kind, rest]) =>
      catalogWarningSaid(language, { kind, ...rest } as CatalogImportWarning),
    ),
    ...Object.entries(REQUIREMENTS_WARNINGS).map(([kind, rest]) =>
      requirementsWarningSaid(language, { kind, ...rest } as RequirementsImportWarning),
    ),
    requirementsWarningSaid(language, { kind: "entry-dropped", at: "courses[2]", field: "credits" }),
    requirementsWarningSaid(language, { kind: "section-unreadable", at: "policies", field: "passMark" }),
  ];
  expect(new Set(said).size).toBe(said.length);
  for (const sentence of said) expect(sentence).not.toMatch(/[{}]/);
  // a Warning this build does not know, one named like an inherited member included
  const unknown = catalogWarningSaid(language, { kind: "constructor" } as unknown as CatalogImportWarning);
  expect(said).not.toContain(unknown);
  expect(unknown).toBe(requirementsWarningSaid(language, { kind: "newer" } as unknown as RequirementsImportWarning));
});

it("names what a Warning is about", () => {
  const superseded = catalogWarningSaid("en", { kind: "group-superseded", ...GROUP } as unknown as CatalogImportWarning);
  for (const part of ["89-110", "01", "Lecture", "Semester A"]) expect(superseded).toContain(part);
  expect(requirementsWarningSaid("en", { kind: "duplicate-id", namespace: "pool", id: "core", at: "pools[3]", first: "pools[0]" }))
    .toMatch(/pools\[3\].*core.*pools\[0\]/);
});

it("says an import refused for a stored Catalog of another year was not made, and why", () => {
  const imported: Imported = {
    of: "catalog",
    academicYear: 2027,
    answer: {
      kind: "refused",
      reason: "stored-catalog-other-year",
      warnings: [{ kind: "academic-year-mismatch", catalog: 2026, part: 2027 }],
    },
  };
  expect(importSaid("en", imported, true)).toBe("The file was not imported.");
  expect(importWarningsSaid("en", imported)[0]).toContain("2025-26");
});

it("never says a preview that got no answer may have imported the file", () => {
  for (const language of LANGUAGES) {
    for (const kind of ["unreachable", "unreadable-answer"] as const) {
      const preview = importSaid(language, { of: "catalog-preview", academicYear: 2027, answer: { kind } }, true);
      expect(preview).not.toBe(importSaid(language, { of: "catalog", academicYear: 2027, answer: { kind } }, true));
      expect(preview).not.toContain(t(language, "workspaceImportUnconfirmed"));
    }
  }
});
