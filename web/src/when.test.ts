import { expect, it, vi } from "vitest";
import { momentDate, momentSaid, typedClock } from "./when.ts";

// built from local parts, since a moment is said in the student's own time zone
const at = (...[month, day, hours, minutes, seconds = 0]: [number, number, number, number, number?]): number =>
  new Date(2027, month - 1, day, hours, minutes, seconds).getTime();

it("says a moment as yyyy-MM-dd HH:mm: single digits, midnight, and an afternoon in 24 hours", () => {
  expect(momentDate(at(1, 7, 9, 5))).toBe("2027-01-07");
  expect(momentSaid(at(1, 7, 9, 5, 9), [])).toBe("2027-01-07\u00a009:05");
  expect(momentSaid(at(12, 31, 0, 0), [])).toBe("2027-12-31\u00a000:00");
  expect(momentSaid(at(12, 31, 19, 23), [])).toBe("2027-12-31\u00a019:23");
});

it("says the seconds of moments that share a minute, and of no other", () => {
  const list = [at(1, 7, 9, 5, 9), at(1, 7, 9, 5, 40), at(1, 7, 9, 6), at(1, 8, 9, 5, 9)];
  expect(list.map((moment) => momentSaid(moment, list))).toEqual([
    "2027-01-07\u00a009:05:09",
    "2027-01-07\u00a009:05:40",
    "2027-01-07\u00a009:06",
    "2027-01-08\u00a009:05",
  ]);
});

it("tells two moments apart that read alike as the clocks go back", () => {
  vi.stubEnv("TZ", "Asia/Jerusalem");
  try {
    const list = ["2027-10-30T22:30:05Z", "2027-10-30T23:30:40Z"].map((moment) => Date.parse(moment));
    expect(list.map((moment) => momentSaid(moment, list))).toEqual(["2027-10-31\u00a001:30:05", "2027-10-31\u00a001:30:40"]);
  } finally {
    vi.unstubAllEnvs();
  }
});

it.each([
  ["9", "09:00"],
  ["09", "09:00"],
  ["930", "09:30"],
  ["0930", "09:30"],
  ["9:30", "09:30"],
  [" 09:30 ", "09:30"],
  ["2359", "23:59"],
  ["0", "00:00"],
  ["00:00", "00:00"],
])("reads %j as %s", (typed, clock) => {
  expect(typedClock(typed)).toBe(clock);
});

it.each(["", " ", "24", "2400", "24:00", "960", "9:3", "9:", ":30", "-5", "12345", "9:30 PM", "noon", "9 30"])("reads %j as no time", (typed) => {
  expect(typedClock(typed)).toBeUndefined();
});
