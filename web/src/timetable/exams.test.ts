import { expect, it } from "vitest";
import { createApiClient } from "../api.ts";
import { clashDays, examTimeline, fetchExams, moedName, type ExamPeriod, type ExamSitting } from "./exams.ts";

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
