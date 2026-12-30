import type { Provenance } from "./schema.ts";

/** What is being imported has a query as crawled at `crawledAt`, and the stored Catalog as crawled later. */
export type OlderSource = { kind: "source-older"; query: string; crawledAt: string; stored: string };

/**
 * One Warning per query that `sources` has older than the stored Catalog does (#544, #551). The newest crawl
 * of a query counts on both sides: a Catalog names every crawl it was merged from, so one that was brought up
 * to date names an old one too, and of Raw Crawls chosen together the newer is merged over the older. Not so where
 * the newer has no rows (`inMergeOrder`): the rows of the older one count then, and are not warned of.
 */
export function olderSources(sources: readonly Provenance[], stored: readonly Provenance[]): OlderSource[] {
  const held = newestCrawls(stored);
  return [...newestCrawls(sources)].flatMap(([query, crawledAt]): OlderSource[] => {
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
