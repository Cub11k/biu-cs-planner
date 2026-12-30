import { canonicalSemesters, groupKey, offeringChanges, offeringKey, semesterSpelling } from "../shoham/changes.ts";
import { creditsOf, summarise, type Imported, type Warning } from "../shoham/import.ts";
import { CURRENT_CATALOG_SCHEMA_VERSION, type Catalog, type Group, type Offering, type Provenance } from "./schema.ts";

/**
 * A published Catalog merged into the stored one of its Academic Year (#538), with what a Raw Crawl's
 * merge answers. It is a part like a crawl (ADR-0010): an Offering it holds replaces the stored one of
 * the same Course and Semesters, and one it does not hold stays, so another department's are never lost.
 *
 * What it does not know does not replace what is known: Exams, Groups when it has none, a Group's weekly
 * hours, an English name.
 *
 * **A Course that moved to other Semesters** leaves a stored Offering the part does not hold. ADR-0011
 * takes it out when the part covered its Semesters, and that is read off one crawl's own rows. So it is
 * done here only for a Catalog whose sources are all of one query. One made of several shows which
 * Semesters it covered for some Course and not for this one, and there the stored Offering stays.
 *
 * An Offering does not say which crawl it came from, so a part with an older crawl of a query replaces what
 * a newer one gave, and a Warning says so (#544).
 *
 * Neither Catalog handed in is changed.
 */
export function mergeCatalog(part: Catalog, { into }: { into?: Catalog } = {}): Imported<Warning> {
  if (into && into.academicYear !== part.academicYear) {
    const warnings: Warning[] = [{ kind: "academic-year-mismatch", catalog: into.academicYear, part: part.academicYear }];
    return { catalog: into, warnings, summary: summarise(into), changes: [] };
  }

  const key = ({ courseNumber, semesters }: Offering): string => offeringKey(courseNumber, semesters);
  const before = into?.offerings ?? [];
  const offerings = new Map(before.map((offering) => [key(offering), offering]));
  const stored = new Map(offerings);

  const queries = new Set(part.sources.map((source) => source.query));
  if (queries.size === 1 && !queries.has(undefined)) {
    const held = new Set(part.offerings.map(key));
    // an Offering with no Group speaks for nothing, and a Course with one in no Semester is superseded from none (ADR-0011)
    const unread = new Set(part.offerings.filter(({ semesters }) => semesters.length === 0).map(({ courseNumber }) => courseNumber));
    const speaking = part.offerings.filter(({ groups, courseNumber }) => groups.length > 0 && !unread.has(courseNumber));
    const courses = new Set(speaking.map(({ courseNumber }) => courseNumber));
    const covered = new Set(speaking.map(({ semesters }) => semesterSpelling(semesters)));
    for (const [its, offering] of stored) {
      const { courseNumber, semesters, groups } = offering;
      // one that already held no Group had nothing taken from it, and stays (ADR-0011)
      if (groups.length > 0 && !held.has(its) && courses.has(courseNumber) && covered.has(semesterSpelling(semesters))) offerings.delete(its);
    }
  }
  for (const offering of part.offerings) offerings.set(key(offering), over(stored.get(key(offering)), offering));

  const catalog: Catalog = {
    schemaVersion: CURRENT_CATALOG_SCHEMA_VERSION,
    academicYear: part.academicYear,
    sources: [...(into?.sources ?? []), ...part.sources],
    offerings: [...offerings.values()],
  };
  const changes = offeringChanges(before, catalog.offerings);
  const superseded = changes.flatMap(({ courseNumber, semesters, removed }) =>
    removed.map(({ number, lessonType }): Warning => ({ kind: "group-superseded", courseNumber, semesters: canonicalSemesters(semesters), group: number, lessonType })),
  );
  // the older sources first: there can be a Group removed for every line of a long list
  const warnings = [...olderSources(part, into), ...superseded];
  return { catalog, warnings, summary: summarise(catalog), changes };
}

/**
 * One Warning per query the part has older than the stored Catalog does. The newest crawl of a query counts
 * on both sides: a Catalog names every crawl it was merged from, so one that was brought up to date names an old one too.
 */
function olderSources(part: Catalog, stored: Catalog | undefined): Warning[] {
  const held = newestCrawls(stored?.sources ?? []);
  return [...newestCrawls(part.sources)].flatMap(([query, crawledAt]): Warning[] => {
    const other = held.get(query);
    return other !== undefined && Date.parse(other) > Date.parse(crawledAt) ? [{ kind: "source-older", query, crawledAt, stored: other }] : [];
  });
}

/** When each query was last crawled, of the sources that name one and a date that can be read. */
function newestCrawls(sources: readonly Provenance[]): Map<string, string> {
  const newest = new Map<string, string>();
  for (const { query, crawledAt } of sources) {
    if (query === undefined || crawledAt === undefined || Number.isNaN(Date.parse(crawledAt))) continue;
    const other = newest.get(query);
    if (other === undefined || Date.parse(crawledAt) > Date.parse(other)) newest.set(query, crawledAt);
  }
  return newest;
}

/** An Offering as a part gives it, with what only the stored one knows. */
function over(stored: Offering | undefined, offering: Offering): Offering {
  if (stored === undefined) return offering;
  const id = (group: Group): string => groupKey(group.number, group.lessonType);
  const hours = new Map(stored.groups.map((group) => [id(group), group.weeklyHours]));
  // a part that has no Group of it yet, only its Exams say, takes none away (ADR-0011)
  const groups = (offering.groups.length === 0 ? stored : offering).groups.map((group) => {
    const weeklyHours = group.weeklyHours ?? hours.get(id(group));
    return weeklyHours === undefined ? group : { ...group, weeklyHours };
  });
  const nameEnglish = offering.nameEnglish ?? stored.nameEnglish;
  const merged = { ...offering, groups, ...(nameEnglish === undefined ? {} : { nameEnglish }) };
  return {
    ...merged,
    credits: offering.credits.known ? offering.credits : creditsOf(merged),
    exams: offering.exams.known ? offering.exams : stored.exams,
  };
}
