/**
 * A fake of the half of the HTTP API the Courses screen reads (#564, #565), for its browser tests: the
 * Catalogs a test arranges, by Academic Year, and what the Programs say of each Course. It stands where
 * `fetch` stands, as `../timetable/fakeTimetableApi.ts` does. Test-only.
 */
import type { Group, Meeting, Offering } from "../timetable/catalog.ts";

export const meeting = (day: Meeting["day"], start: string, end: string, semester: Meeting["semester"] = "fall"): Meeting => ({
  semester,
  day,
  start,
  end,
});
export const group = (number: string, lessonType: string, meetings: Meeting[] = [], lecturers: string[] = []): Group => ({
  number,
  lessonType,
  lecturers,
  meetings,
});
export const offering = (courseNumber: string, nameEnglish: string | undefined, groups: Group[], extra: Partial<Offering> = {}): Offering => ({
  courseNumber,
  nameHebrew: `קורס ${courseNumber}`,
  ...(nameEnglish === undefined ? {} : { nameEnglish }),
  credits: { known: true, total: 99 },
  semesters: ["fall"],
  groups,
  exams: { known: false, sittings: [] },
  ...extra,
});

export type FakeCoursesApi = {
  /** The Offerings of each Academic Year there is a Catalog for. */
  catalogs: Record<number, Offering[]>;
  /** The body of `GET /api/courses/:courseNumber`, for a Course; for one not here no Program is chosen. */
  courses: Record<string, unknown>;
  /** Routes answered otherwise, by the start of their path. */
  instead: Record<string, () => Response | Promise<Response>>;
  /** Every request but a read, of which this screen makes none. */
  written: string[];
  restore: () => void;
};

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function installFakeCoursesApi(catalogs: FakeCoursesApi["catalogs"]): FakeCoursesApi {
  const real = globalThis.fetch;
  const fake: FakeCoursesApi = { catalogs, courses: {}, instead: {}, written: [], restore: () => void (globalThis.fetch = real) };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (!pathname.startsWith("/api/")) return real(input, init);
    const method = (input instanceof Request ? input.method : init?.method) ?? "GET";
    if (method !== "GET") fake.written.push(`${method} ${pathname}`);
    const instead = Object.entries(fake.instead).find(([path]) => pathname.startsWith(path));
    if (instead !== undefined) return instead[1]();
    if (pathname === "/api/catalogs") return json({ catalogs: Object.keys(fake.catalogs).map((year) => ({ academicYear: Number(year) })) });
    const year = /^\/api\/catalog\/(\d+)\/offerings$/.exec(pathname)?.[1];
    if (year !== undefined) {
      const offerings = fake.catalogs[Number(year)];
      if (offerings === undefined) return json({ warnings: [{ kind: "no-catalog-for-year", academicYear: Number(year) }] }, 404);
      const semester = searchParams.get("semester") as Meeting["semester"];
      return json({ offerings: offerings.filter((each) => each.semesters.includes(semester)), warnings: [] });
    }
    const course = /^\/api\/courses\/(.+)$/.exec(pathname)?.[1];
    if (course !== undefined) return json(fake.courses[course] ?? { programs: [], courses: [], warnings: [] });
    if (pathname === "/api/requirements") return json({ files: [] });
    if (pathname === "/api/history") return json({ canUndo: false, canRedo: false });
    return json({});
  }) as typeof fetch;
  return fake;
}
