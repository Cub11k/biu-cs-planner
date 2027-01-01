/**
 * The moments the page names, which are all technical ones, a backup's and a crawl's: `yyyy-MM-dd`, with
 * `HH:mm` after it where the time is said too, in English and Hebrew alike and whatever the browser's
 * locale is, in the student's own time zone (#580; docs/design.md, "Language and direction"). And the
 * time of day a student types (#579).
 */
import { parseClock } from "./timetable/week.ts";

const two = (part: number): string => String(part).padStart(2, "0");

const minuteOf = (moment: number): number => Math.floor(moment / 60_000);

export function momentDate(moment: number): string {
  const at = new Date(moment);
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

/**
 * The date and the time, with the seconds only where another one of `among` shares the minute. The
 * space keeps both on one line, and the isolate around them left to right inside a Hebrew one.
 */
export function momentSaid(moment: number, among: readonly number[]): string {
  const at = new Date(moment);
  const shared = among.some((other) => other !== moment && minuteOf(other) === minuteOf(moment));
  const time = [at.getHours(), at.getMinutes(), ...(shared ? [at.getSeconds()] : [])].map(two).join(":");
  return `\u2066${momentDate(moment)}\u00a0${time}\u2069`;
}

/**
 * The `hh:mm` a student typed, also as `9`, `930` or `9:30`, or `undefined` for what is not a time.
 * What a time is stays `parseClock`'s (ADR-0012): this only puts in the zero and the colon left out.
 */
export function typedClock(typed: string): string | undefined {
  const text = typed.trim();
  if (!/^\d/.test(text)) return undefined;
  const spelled = text.includes(":") ? text : text.length <= 2 ? `${text}:00` : `${text.slice(0, -2)}:${text.slice(-2)}`;
  const clock = spelled.padStart(5, "0");
  return parseClock(clock) === undefined ? undefined : clock;
}
