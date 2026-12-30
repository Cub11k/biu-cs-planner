import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "../api.ts";
import { clashDays, examCalendar, examTimeline, fetchExams, moedName, type ExamPeriod, type ExamSitting } from "./exams.ts";

/**
 * The exam period's reader (#419): what the typed client asks for, and that every answer which is not
 * an exam period comes back as *not had* rather than as an empty one (#184's ruling). Invented data.
 */
const TOKEN = "Zm9vYmFyLXRoaXMtaXMtd2hhdC1hLXJlYWwtdG9rZW4tbG9va3MtbGlrZQ";
const QUERY = { academicYear: 2027, semester: "spring", variant: "B", position: 1 } as const;

function client(answer: () => Response) {
  const sent: Request[] = [];
  const fetchImpl = (async (input, init) => {
    sent.push(new Request(new URL(String(input), "http://localhost:8900"), init));
    return answer();
  }) as typeof fetch;
  return { sent, api: createApiClient(() => TOKEN, fetchImpl) };
}

const SERVED = {
  variantName: "B",
  exams: {
    sittings: [{ courseNumber: "89-110", moed: "מועד א", date: "2027-06-21", time: "09:00", yearLong: false }],
    warnings: [],
    coursesWithUnknownExams: 1,
  },
  coursesWithoutExams: ["89-112"],
  spacingDays: 4,
  version: "v1",
  warnings: [],
  catalogWarnings: [],
  catalogRefused: null,
};

it("asks for the exam period of the Semester and Variant named, and reads it", async () => {
  const { sent, api } = client(() => Response.json(SERVED));

  expect(await fetchExams(api, QUERY)).toEqual({
    variantName: "B",
    sittings: SERVED.exams.sittings,
    warnings: [],
    coursesWithoutExams: ["89-112"],
    spacingDays: 4,
  });
  const url = new URL(sent[0]!.url);
  expect(url.pathname).toBe("/api/timetable/2027/spring/exams");
  expect(url.search).toBe("?variant=B&position=1");
});

it("has no exam period from a refusal, the guard, or an answer without its lists", async () => {
  const refused = client(() => Response.json({ reason: "state-file-unreadable", warnings: [] }, { status: 409 }));
  const guarded = client(() => new Response(null, { status: 401 }));
  const partial = client(() => Response.json({ ...SERVED, exams: { coursesWithUnknownExams: 0 } }));
  const unnamed = client(() => Response.json({ ...SERVED, coursesWithoutExams: undefined }));

  expect(await fetchExams(refused.api, QUERY)).toBeUndefined();
  expect(await fetchExams(guarded.api, QUERY)).toBeUndefined();
  expect(await fetchExams(partial.api, QUERY)).toBeUndefined();
  expect(await fetchExams(unnamed.api, QUERY)).toBeUndefined();
});

const at = (courseNumber: string, date: string, moed = "מועד א'"): ExamSitting => ({ courseNumber, moed, date, time: "09:00" });

const period = (sittings: ExamSitting[], warnings: ExamPeriod["warnings"] = []): ExamPeriod => ({
  variantName: "A",
  sittings: sittings.map((sitting, index) => ({
    ...sitting,
    daysSincePrevious: index === 0 ? undefined : (Date.parse(sitting.date) - Date.parse(sittings[index - 1]!.date)) / 86_400_000,
    yearLong: false,
  })),
  warnings,
  coursesWithoutExams: [],
  spacingDays: 3,
});

it("says three Exams on one day once, though they are three Clashes", () => {
  const [a, b, c] = [at("89-110", "2027-01-21"), at("89-112", "2027-01-21"), at("89-230", "2027-01-21")];
  const clash = (...sittings: [ExamSitting, ExamSitting]) => ({ kind: "exam-clash" as const, date: a.date, sittings });

  const days = clashDays(period([a, b, c], [clash(a, b), clash(a, c), clash(b, c)]));

  expect(days.map(({ date, sittings }) => [date, sittings.map((sitting) => sitting.courseNumber)])).toEqual([
    ["2027-01-21", ["89-110", "89-112", "89-230"]],
  ]);
});

it("names each month where it starts, and not over the first one's name", () => {
  const months = (...dates: string[]) => examTimeline(period(dates.map((date) => at("89-110", date)))).months.map(({ date }) => date);

  expect(months("2027-01-05", "2027-03-10")).toEqual(["2027-01-05", "2027-02-01", "2027-03-01"]);
  // February starts three days on, so January's name would be printed over
  expect(months("2027-01-29", "2027-03-10")).toEqual(["2027-02-01", "2027-03-01"]);
  expect(months("2027-01-29")).toEqual(["2027-01-29"]);
});

it("puts the only Exam at the start of the axis, and draws nothing of no Exam", () => {
  expect(examTimeline(period([at("89-110", "2027-01-21")])).lanes[0]!.cards[0]!.at).toBe(0);
  expect(examTimeline(period([]))).toEqual({ lanes: [], gaps: [], clashes: [], months: [] });
});

it("names a Moed in the page's language, with a geresh or without, and shows any other as it came", () => {
  expect(moedName("en", "מועד א'")).toBe("Moed A");
  expect(moedName("en", "מועד ג")).toBe("Moed C");
  expect(moedName("he", "מועד ב'")).toBe("מועד ב");
  expect(moedName("en", "מועד מיוחד")).toBe("מועד מיוחד");
});

describe("the Exam Calendar's grid (#573)", () => {
  const months = (...dates: string[]) => examCalendar(period(dates.map((date) => at("89-110", date))));
  /** Where a day is in its month's grid: which week, and which column from Sunday. */
  const place = (month: ReturnType<typeof months>[number], date: string): [week: number, column: number] => {
    const cell = month.lead + month.days.findIndex((day) => day.date === date);
    return [Math.floor(cell / 7), cell % 7];
  };

  it("starts a month at its own weekday, a Sunday first and a Saturday last", () => {
    const [august] = months("2027-08-03");
    expect([august!.start, august!.lead, august!.days.length]).toEqual(["2027-08-01", 0, 31]);
    expect(place(august!, "2027-08-07")).toEqual([0, 6]);
    expect(place(august!, "2027-08-08")).toEqual([1, 0]);

    const [may] = months("2027-05-20");
    expect([may!.start, may!.lead]).toEqual(["2027-05-01", 6]);
    expect(place(may!, "2027-05-02")).toEqual([1, 0]);
    // and so runs to a sixth week
    expect(place(may!, "2027-05-31")).toEqual([5, 1]);
  });

  it("goes over the end of a year, with a month that has no Exam between two that do", () => {
    expect(months("2026-11-26", "2027-01-07").map(({ start, days }) => [start, days.length])).toEqual([
      ["2026-11-01", 30],
      ["2026-12-01", 31],
      ["2027-01-01", 31],
    ]);
  });

  it("gives February its 29th in a leap year, with the Exam on it", () => {
    const [leap] = months("2028-02-29");
    expect(leap!.days.at(-1)).toMatchObject({ date: "2028-02-29", exams: [{ later: false }], gap: undefined });
    expect(months("2027-02-10")[0]!.days).toHaveLength(28);
  });

  it("is one month of one Exam alone, and nothing of none or of a Year-long Course's", () => {
    const [only, ...more] = months("2027-01-21");
    expect(more).toEqual([]);
    expect(only!.days.filter(({ exams }) => exams.length > 0).map(({ date }) => date)).toEqual(["2027-01-21"]);
    expect(months()).toEqual([]);
    const { sittings, ...rest } = period([at("89-110", "2027-01-21")]);
    expect(examCalendar({ ...rest, sittings: sittings.map((sitting) => ({ ...sitting, yearLong: true })) })).toEqual([]);
  });

  it.each(["Asia/Jerusalem", "Pacific/Kiritimati", "America/Los_Angeles"])("has every day once in a month that changes to summer time (%s)", (zone) => {
    vi.stubEnv("TZ", zone);
    try {
      // the clocks go forward on 2027-03-26 in Israel
      if (zone === "Asia/Jerusalem") {
        expect(new Date(2027, 2, 1).getTimezoneOffset()).not.toBe(new Date(2027, 2, 31).getTimezoneOffset());
      }
      const [march] = months("2027-03-25", "2027-03-28");
      expect(march!.days.map(({ date }) => Number(date.slice(8)))).toEqual(Array.from({ length: 31 }, (_, index) => index + 1));
      expect(place(march!, "2027-03-28")).toEqual([4, 0]);
      expect(march!.days[27]!.gap).toMatchObject({ days: 3 });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("takes the days between, and which are too few, from where the timeline does", () => {
    const [first, second, third] = [at("89-110", "2027-01-21"), at("89-112", "2027-01-23"), at("89-110", "2027-02-06", "מועד ב'")];
    const served = period([first, second, third], [{ kind: "exam-spacing", sitting: second, nearbyCount: 1, nearby: [first] }]);
    const days = examCalendar(served).flatMap((month) => month.days.filter(({ exams }) => exams.length > 0));
    expect(days.flatMap(({ gap }) => (gap === undefined ? [] : [gap]))).toEqual(
      examTimeline(served).gaps.map(({ start: _start, end: _end, ...gap }) => gap),
    );
    expect(days.map(({ gap }) => gap?.tight)).toEqual([undefined, true, false]);
    expect(days.map(({ exams }) => exams[0]!.later)).toEqual([false, false, true]);
  });
});
