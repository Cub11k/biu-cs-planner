/**
 * What the Workspace screen says of an import (#460, #461) or a preview of one (#478): one sentence for how it came out, and
 * one for each Warning it raised. Exhaustive against the contract, so a refusal or a Warning added
 * to a route is a compile error here rather than one nobody is told of.
 */
import { unauthorizedSaid } from "../AppShell.tsx";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { localized } from "../progress/names.ts";
import { academicYearSpan } from "../timetable/calendar.ts";
import { lessonTypeName } from "../timetable/lessonType.ts";
import type {
  CatalogChanges,
  CatalogImport,
  CatalogImportRefusal,
  CatalogImportWarning,
  CatalogPreview,
  ListedRequirements,
  RequirementsImport,
  RequirementsImportRefusal,
  RequirementsImportWarning,
  StoredCatalogWarning,
} from "./imports.ts";

/** A file a Catalog import was made of, and the Academic Year it states, when it states one. */
export type CrawlFile = { name: string; year: number | undefined };

/** An import or a preview of one that was answered, and what it was of. */
export type Imported =
  | { of: "catalog-preview"; academicYear: number; files: CrawlFile[]; answer: CatalogPreview }
  | { of: "catalog"; academicYear: number; files: CrawlFile[]; answer: CatalogImport }
  | { of: "requirements"; name: string; answer: RequirementsImport };

const CATALOG_REFUSAL_STRING = {
  "workspace-not-ready": "workspaceImportNotReady",
  "stored-catalog-unreadable": "workspaceCatalogStoredUnreadable",
  "workspace-refused": "workspaceCatalogRefused",
  "bad-year": "workspaceCatalogBadYear",
  "body-not-json": "workspaceImportNotJson",
  "unsafe-keys": "workspaceImportUnsafe",
  "not-a-raw-crawl": "workspaceCatalogNotACrawl",
  "not-a-catalog": "workspaceCatalogNotOne",
  "other-academic-year": "workspaceCatalogOtherYear",
  "body-too-large": "workspaceImportTooLarge",
  "file-not-readable": "workspaceImportFileUnreadable",
  "stored-catalog-other-year": "workspaceImportNotDone",
  "academic-years-differ": "workspaceCatalogYearsDiffer",
  "catalog-not-alone": "workspaceCatalogNotAlone",
} as const satisfies Record<CatalogImportRefusal, StringKey>;

const REQUIREMENTS_REFUSAL_STRING = {
  "workspace-not-ready": "workspaceImportNotReady",
  "not-requirements": "workspaceRequirementsNotOne",
  "workspace-refused": "workspaceRequirementsRefused",
  "body-not-json": "workspaceImportNotJson",
  "unsafe-keys": "workspaceImportUnsafe",
  "not-a-requirements-import": "workspaceRequirementsBadName",
  "body-too-large": "workspaceImportTooLarge",
  "file-not-readable": "workspaceImportFileUnreadable",
  "not-listed": "workspaceRequirementsNotListed",
} as const satisfies Record<RequirementsImportRefusal, StringKey>;

const CATALOG_WARNING_STRING = {
  "hours-do-not-divide": "importWarnHoursDoNotDivide",
  "meeting-unreadable": "importWarnMeetingUnreadable",
  "hours-cell-not-one-range": "importWarnHoursCell",
  "semester-unreadable": "importWarnSemesterUnreadable",
  "group-meetings-overlap": "importWarnMeetingsOverlap",
  "meeting-occupies-no-time": "importWarnMeetingNoTime",
  "group-superseded": "importWarnGroupSuperseded",
  "unusual-course-number": "importWarnUnusualNumber",
  "course-number-unreadable": "importWarnNumberUnreadable",
  "detail-key-unreadable": "importWarnDetailKey",
  "detail-without-offering": "importWarnDetailWithoutOffering",
  "detail-before-offering": "importWarnDetailBeforeOffering",
  "weekly-hours-unreadable": "importWarnWeeklyHours",
  "detail-group-unknown": "importWarnDetailGroupUnknown",
  "detail-group-ambiguous": "importWarnDetailGroupAmbiguous",
  "detail-without-group": "importWarnDetailWithoutGroup",
  "lid-not-unique": "importWarnLidNotUnique",
  "exam-unreadable": "importWarnExamUnreadable",
  "academic-year-mismatch": "importWarnYearMismatch",
  "source-older": "importWarnSourceOlder",
  "provenance-missing": "importWarnProvenanceMissing",
  // the stored Catalog's own, which the Timetable says in the same words
  "file-unreadable": "warningFileUnreadable",
  "schema-version-too-new": "warningSchemaTooNew",
  "schema-version-unsupported": "warningSchemaUnsupported",
} as const satisfies Record<(CatalogImportWarning | StoredCatalogWarning)["kind"], StringKey>;

const REQUIREMENTS_WARNING_STRING = {
  "file-unreadable": "requirementsWarnFileUnreadable",
  "schema-version-too-new": "requirementsWarnTooNew",
  "schema-version-unsupported": "requirementsWarnUnsupported",
  "unsafe-key": "requirementsWarnUnsafeKey",
  "entry-dropped": "requirementsWarnEntryDropped",
  "list-unreadable": "requirementsWarnListUnreadable",
  "section-unreadable": "requirementsWarnSection",
  "nested-too-deep": "requirementsWarnTooDeep",
  "duplicate-id": "requirementsWarnDuplicateId",
  "unknown-pool": "requirementsWarnUnknownPool",
  "unknown-course-set": "requirementsWarnUnknownSet",
  "unknown-requirement": "requirementsWarnUnknownRequirement",
  "surplus-not-credits": "requirementsWarnSurplusNotCredits",
  "surplus-loop": "requirementsWarnSurplusLoop",
  "equivalence-loop": "requirementsWarnEquivalenceLoop",
  "course-credits-missing": "requirementsWarnCreditsMissing",
} as const satisfies Record<RequirementsImportWarning["kind"], StringKey>;

const SEMESTER_STRING = { fall: "semesterFall", spring: "semesterSpring", summer: "semesterSummer" } as const;

/** Own keys only, because the word came off the wire: `constructor` must not find an inherited member. */
const keyOf = (table: Readonly<Record<string, StringKey>>, word: string | undefined, otherwise: StringKey): StringKey =>
  word !== undefined && Object.hasOwn(table, word) ? table[word]! : otherwise;

/** A code, a path or a time range, kept left to right inside a Hebrew sentence. */
export const ltr = (text: string): string => `\u2066${text}\u2069`;

/** A file's name, which may be Hebrew: isolated, and read in its own direction. */
export const nameSaid = (name: string): string => `\u2068${name}\u2069`;

export const yearSaid = (language: Language, academicYear: number): string =>
  t(language, "academicYear", academicYearSpan(academicYear));

export const programSaid = (
  language: Language,
  program: Extract<ListedRequirements, { status: "read" }>["program"],
): string => localized(language, program.name) ?? program.id;

/** How an import or its preview came out, in one sentence. */
export function importSaid(language: Language, imported: Imported, tokenHeld: boolean): string {
  const { answer } = imported;
  switch (answer.kind) {
    case "previewed":
    case "imported":
    case "refused":
      return imported.of === "requirements" ? requirementsSaid(language, imported) : catalogSaid(language, imported);
    case "unauthorized":
      return unauthorizedSaid(language, tokenHeld);
    case "unreadable-answer":
      return imported.of === "catalog-preview"
        ? t(language, "workspacePreviewAnswerUnreadable")
        : `${t(language, "workspaceImportAnswerUnreadable")}${togetherSaid(language, imported)}`;
    // the connection may have failed after an import was written, and a preview writes nothing
    case "unreachable":
      return `${t(language, "apiUnreachable")}. ${
        imported.of === "catalog-preview"
          ? t(language, "workspaceImportNotDone")
          : `${t(language, "workspaceImportUnconfirmed")}${togetherSaid(language, imported)}`
      }`;
  }
}

/** Of several files that may have gone in: they are written at once, so it is all of them or none. */
function togetherSaid(language: Language, imported: Imported): string {
  if (imported.of !== "catalog" || imported.files.length < 2) return "";
  return ` ${t(language, "workspaceCatalogTogether", { files: listSaid(language, imported.files.map(({ name }) => nameSaid(name))) })}`;
}

function catalogSaid(language: Language, { academicYear, files, answer }: Exclude<Imported, { of: "requirements" }>): string {
  const year = yearSaid(language, academicYear);
  if (answer.kind === "refused") {
    const about = answer.crawl === undefined ? undefined : files[answer.crawl];
    const stated = files.flatMap((file) => (file.year === undefined ? [] : [`${nameSaid(file.name)} (${yearSaid(language, file.year)})`]));
    const said = t(language, keyOf(CATALOG_REFUSAL_STRING, answer.reason, "workspaceImportNotDone"), {
      year,
      files: listSaid(language, stated),
    });
    return about === undefined ? said : `${nameSaid(about.name)}: ${said}`;
  }
  if (answer.kind !== "imported" && answer.kind !== "previewed") return "";
  const key = answer.kind === "previewed" ? "workspaceCatalogPreviewed" : "workspaceCatalogImported";
  const names = listSaid(language, files.map(({ name }) => nameSaid(name)));
  return t(language, key, { year, offerings: answer.offerings, groups: answer.groups, files: names });
}

function requirementsSaid(language: Language, { name, answer }: Extract<Imported, { of: "requirements" }>): string {
  if (answer.kind === "refused") {
    return t(language, keyOf(REQUIREMENTS_REFUSAL_STRING, answer.reason, "workspaceImportNotDone"), { name: nameSaid(name) });
  }
  if (answer.kind !== "imported") return "";
  return t(language, answer.replaced ? "workspaceRequirementsReplaced" : "workspaceRequirementsImported", {
    name: nameSaid(name),
    program: programSaid(language, answer.program),
  });
}

/** Each Warning an import raised, or the refusal of one, as its own sentence, after its file's name when there were several. */
export function importWarningsSaid(language: Language, imported: Imported): string[] {
  const { answer } = imported;
  if (answer.kind !== "imported" && answer.kind !== "previewed" && answer.kind !== "refused") return [];
  if (imported.of === "requirements") {
    return answer.warnings.map((warning) => requirementsWarningSaid(language, warning as RequirementsImportWarning));
  }
  const { files } = imported;
  return (answer.warnings as CatalogImportWarning[]).map((warning) => {
    const said = catalogWarningSaid(language, warning);
    const from = files.length > 1 && warning.crawl !== undefined ? files[warning.crawl] : undefined;
    return from === undefined ? said : `${nameSaid(from.name)}: ${said}`;
  });
}

type AnyMeeting = Extract<CatalogImportWarning, { meeting: unknown }>["meeting"];

const hoursSaid = (language: Language, { day, start, end }: AnyMeeting): string => `${t(language, day)} ${ltr(`${start}–${end}`)}`;

const meetingSaid = (language: Language, meeting: AnyMeeting): string =>
  `${t(language, SEMESTER_STRING[meeting.semester])}, ${hoursSaid(language, meeting)}`;

const listSaid = (language: Language, said: string[]): string =>
  new Intl.ListFormat(language, { type: "conjunction" }).format(said);

const semestersSaid = (language: Language, semesters: AnyMeeting["semester"][]): string =>
  listSaid(language, semesters.map((semester) => t(language, SEMESTER_STRING[semester])));

/** One Course an import changes, and a sentence for each of its Offerings that goes entirely, and each of its Groups that is removed, moved or added. */
export type CourseChanges = { courseNumber: string; name: string; groups: string[] };

/** The Courses an import changes, those that lose or move a Group first: a new one costs nobody a Pick. */
export function courseChanges(language: Language, changes: CatalogChanges): CourseChanges[] {
  const loses = ({ removed, moved }: CatalogChanges[number]): boolean => removed.length + moved.length > 0;
  const courses = new Map<string, CourseChanges>();
  for (const change of [...changes.filter(loses), ...changes.filter((change) => !loses(change))]) {
    const { courseNumber, nameHebrew, nameEnglish } = change;
    const name = localized(language, { he: nameHebrew, en: nameEnglish }) ?? "";
    const course = courses.get(courseNumber) ?? { courseNumber, name, groups: [] };
    course.groups.push(...groupChangesSaid(language, change));
    courses.set(courseNumber, course);
  }
  return [...courses.values()];
}

function groupChangesSaid(language: Language, change: CatalogChanges[number]): string[] {
  const { semesters, added, removed, moved, offeringRemoved, examsRemoved } = change;
  const given = semesters.length === 0 ? t(language, "importChangeNoSemester") : semestersSaid(language, semesters);
  const group = ({ number, lessonType }: { number: string; lessonType: string }) => ({
    group: number,
    lesson: lessonTypeName(lessonType, language),
    semesters: given,
  });
  const times = (meetings: AnyMeeting[]): string => {
    if (meetings.length === 0) return t(language, "importChangeNoMeetings");
    const hours = [...new Set(meetings.map((meeting) => hoursSaid(language, meeting)))];
    // a Year-long Group says the Semester of each time only when it does not meet alike in both
    const alike = hours.length * semesters.length === meetings.length;
    return listSaid(language, alike ? hours : meetings.map((meeting) => meetingSaid(language, meeting)));
  };
  const gone = t(language, examsRemoved ? "importChangeOfferingAndExamsGone" : "importChangeOfferingGone", { semesters: given });
  return [
    ...(offeringRemoved ? [gone] : []),
    ...removed.map((one) => t(language, "importChangeRemoved", { ...group(one), times: times(one.meetings) })),
    ...moved.map((one) => t(language, "importChangeMoved", { ...group(one), before: times(one.before), after: times(one.after) })),
    ...added.map((one) => t(language, "importChangeAdded", { ...group(one), times: times(one.meetings) })),
  ];
}

/** How many Groups an import adds, removes and moves, in one sentence. */
export function changesCounted(language: Language, changes: CatalogChanges): string {
  if (changes.length === 0) return t(language, "importChangesNone");
  const count = (of: "added" | "removed" | "moved"): number => changes.reduce((sum, change) => sum + change[of].length, 0);
  return t(language, "importChangesCounted", { added: count("added"), removed: count("removed"), moved: count("moved") });
}

export function catalogWarningSaid(language: Language, warning: CatalogImportWarning | StoredCatalogWarning): string {
  const values: Record<string, string> = {};
  if ("courseNumber" in warning) values.course = ltr(warning.courseNumber);
  if ("group" in warning) values.group = warning.group;
  if ("lessonType" in warning) values.lesson = lessonTypeName(warning.lessonType, language);
  if ("semesters" in warning) values.semesters = semestersSaid(language, warning.semesters);
  if ("cell" in warning) values.cell = ltr(warning.cell);
  if ("code" in warning) values.code = ltr(warning.code);
  if ("key" in warning) values.key = ltr(warning.key);
  if ("lid" in warning) values.lid = ltr(warning.lid);
  if ("meeting" in warning) values.meeting = meetingSaid(language, warning.meeting);
  if ("first" in warning) {
    values.first = meetingSaid(language, warning.first);
    values.second = meetingSaid(language, warning.second);
  }
  if ("catalog" in warning) {
    values.catalog = yearSaid(language, warning.catalog);
    values.part = yearSaid(language, warning.part);
  }
  if ("query" in warning) {
    const crawls = [warning.crawledAt, warning.stored].map((at) => new Date(at));
    const days = crawls.map((at) => at.toLocaleDateString(language, { dateStyle: "medium" }));
    // two crawls of one day are told apart by the hour
    const [date, stored] = days[0] === days[1] ? crawls.map((at) => at.toLocaleString(language, { dateStyle: "medium", timeStyle: "medium" })) : days;
    Object.assign(values, { query: nameSaid(warning.query), date, stored });
  }
  return t(language, keyOf(CATALOG_WARNING_STRING, warning.kind, "importWarnUnknown"), values);
}

export function requirementsWarningSaid(language: Language, warning: RequirementsImportWarning): string {
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(warning)) values[name] = ltr(String(value));
  const field = "field" in warning ? warning.field : undefined;
  if (warning.kind === "entry-dropped" && field !== undefined) return t(language, "requirementsWarnEntryDroppedField", values);
  if (warning.kind === "section-unreadable" && field !== undefined) return t(language, "requirementsWarnSectionField", values);
  return t(language, keyOf(REQUIREMENTS_WARNING_STRING, warning.kind, "importWarnUnknown"), values);
}
