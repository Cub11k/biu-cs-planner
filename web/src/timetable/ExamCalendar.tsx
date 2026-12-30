import type { CSSProperties } from "react";
import { t, type Language } from "../i18n/strings.ts";
import { dateSaid, examCalendar, type CalendarDay, type ExamPeriod } from "./exams.ts";

export type ExamCalendarProps = {
  language: Language;
  period: ExamPeriod;
  today: Date;
  /** The card of one Exam, which says all of it to a screen reader. */
  card: (exam: CalendarDay["exams"][number]) => React.JSX.Element;
};

/** Seven days from a Sunday, for their names. */
const WEEK = Array.from({ length: 7 }, (_, index) => `2023-01-0${index + 1}`);

/** "14 days after the exam before". */
export const gapSaid = (language: Language, days: number): string =>
  days === 1 ? t(language, "examGapOne") : t(language, "examGap", { days });

/**
 * The Exam Calendar (#573): a month under a month, each a grid of weeks from Sunday to Saturday. Where
 * there is no room for the grid the style sheet draws the same elements as a list by date (#574): the days
 * with no Exam go, and the days between two that have one are said for every pair and not only a crowded one.
 *
 * What only one of the two forms draws is hidden from a screen reader, which hears the months and the cards.
 */
export function ExamCalendar({ language, period, today, card }: ExamCalendarProps): React.JSX.Element {
  // the student's own day, where every date of an Exam is one with no timezone
  const todayIs = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())).toISOString().slice(0, 10);
  return (
    <div className="exam-calendar" data-exam-calendar="">
      {examCalendar(period).map(({ start, lead, days }) => (
        <section key={start} data-exam-month={start.slice(0, 7)}>
          <h2>{dateSaid(language, start, { month: "long", year: "numeric" })}</h2>
          <div className="exam-weekdays" aria-hidden="true">
            {WEEK.map((day) => (
              <span key={day}>{dateSaid(language, day, { weekday: "long" })}</span>
            ))}
          </div>
          <ol style={{ "--lead": lead + 1 } as CSSProperties}>
            {days.map(({ date, exams, gap }) => (
              <li
                key={date}
                data-exam-day={date}
                className={exams.length === 0 ? "is-free" : ""}
                aria-hidden={exams.length === 0 || undefined}
                aria-current={date === todayIs ? "date" : undefined}
              >
                {gap !== undefined && (
                  <p className={`exam-since ${gap.tight ? "is-tight" : ""}`} aria-hidden="true">
                    {gapSaid(language, gap.days)}
                  </p>
                )}
                <p className="exam-day" aria-hidden="true">
                  <span className="exam-day-number">{Number(date.slice(8))}</span>
                  <span className="exam-day-date">{dateSaid(language, date)}</span>
                </p>
                {exams.length > 0 && <div className="exam-day-cards">{exams.map(card)}</div>}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
