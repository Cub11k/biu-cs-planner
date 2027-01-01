import type { Meeting } from "./schema.ts";

/**
 * A Group's Meetings as one comparable string, order set aside. A Year-long row names its
 * days in one cell and nothing promises two crawls order that cell alike, so a reordering
 * is not a change worth telling a student about.
 *
 * One function, for the import's report and for a Pick compared with its Catalog, so the two
 * cannot disagree on whether a Group has moved.
 */
export function meetingSet(meetings: readonly Meeting[]): string {
  return meetings
    .map((m) => `${m.semester}|${m.day}|${m.start}|${m.end}`)
    .sort()
    .join("\n");
}
