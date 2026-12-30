import type { CSSProperties } from "react";
import { t, type Language } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { Pressable } from "../Pressable.tsx";
import { WorkspaceLink } from "../WorkspaceLink.tsx";
import { ExamCalendar, gapSaid } from "./ExamCalendar.tsx";
import {
  dateSaid,
  examTimeline,
  moedName,
  sameDaySittings,
  sittingKey,
  type ExamPeriod,
  type ExamSitting,
  type ExamsState,
  type ExamWarning,
  type TimelineSitting,
} from "./exams.ts";

export type ExamTimelineProps = {
  language: Language;
  state: ExamsState;
  /** The Course that is open: the lines of the others lose their colour. */
  open?: string | undefined;
  /** The Course name to show; its number when nothing can name it. */
  nameOf: (courseNumber: string) => string;
  /** Without it the timeline is drawn and holds no control. */
  onOpen?: ((courseNumber: string) => void) | undefined;
  /** The choice of the Exam Calendar in its place (#573). Without it there is the timeline alone. */
  calendar?: { chosen: boolean; onChoose: (chosen: boolean) => void; today: Date } | undefined;
};

/** Where something is on the axis, in percent of it, for the style sheet to place from the start side. */
const placed = (at: number, more: Record<string, string | number> = {}): CSSProperties =>
  ({ "--at": `${at}%`, ...more }) as CSSProperties;

/** "A, B, and C". */
export const listed = (language: Language, items: readonly string[]): string =>
  new Intl.ListFormat(language).format(items);

/**
 * The Exam Timeline (#485; docs/design.md, "Exams"): the exam period of the Variant shown, in the
 * place of the week. One axis to scale, a line per Course, a card per sitting, the first Moed filled and
 * a later one outlined. The days between Exams run along the top, and a gap the spacing Warning names is
 * red through every line, as a day with an Exam Clash is.
 *
 * It decides nothing: which Exams are too close and which Clash is `core`'s (`checkExams`). Where there
 * is no room for the axis, on a phone, the style sheet draws the same cards as a list, and the clashing
 * and the crowded ones say so in words. A screen reader hears all of it on each card, in either form.
 *
 * The Exam Calendar is the same exam period by date (`ExamCalendar`): the card, what it says, what is under
 * it and the states with nothing to draw are here for both.
 */
export function ExamTimeline({ language, state, open, nameOf, onOpen, calendar }: ExamTimelineProps): React.JSX.Element {
  return (
    // the focus comes here from the line under the week
    <section aria-label={t(language, "examsHeading")} tabIndex={onOpen && -1} className="exam-view" data-exam-timeline={state.kind}>
      {state.kind === "served" ? (
        <Period language={language} period={state.period} open={open} nameOf={nameOf} onOpen={onOpen} calendar={calendar} />
      ) : (
        <div className="flex flex-col items-start gap-2.5 px-6 py-7">
          <p>
            {t(
              language,
              state.kind === "loading" ? "examsLoading" : state.kind === "none-picked" ? "examsNonePicked" : "examsUnread",
            )}
          </p>
          {state.kind === "no-catalog" && onOpen !== undefined && <WorkspaceLink language={language} />}
        </div>
      )}
    </section>
  );
}

function Period({
  language,
  period,
  open,
  nameOf,
  onOpen,
  calendar,
}: Omit<ExamTimelineProps, "state"> & { period: ExamPeriod }): React.JSX.Element {
  const { lanes, gaps, clashes, months } = examTimeline(period);
  // drawn where nothing opens, it is in a pane that has an `h2` of its own
  const Heading = onOpen === undefined ? "h3" : "h2";
  const yearLong = period.sittings.filter((sitting) => sitting.yearLong);
  const sameDay = sameDaySittings(period);
  const crowded = new Map(
    period.warnings.flatMap((warning) => (warning.kind === "exam-spacing" ? [[sittingKey(warning.sitting), warning]] : [])),
  );
  const tightDays = new Set(gaps.filter((gap) => gap.tight).map((gap) => gap.to));
  const sameDaySaid = (sitting: ExamSitting): string | undefined => {
    const others = sameDay.get(sittingKey(sitting));
    return others && t(language, "examSameDay", { courses: listed(language, others.map((other) => nameOf(other.courseNumber))) });
  };
  const said = (sitting: TimelineSitting, date?: Intl.DateTimeFormatOptions): string =>
    sittingSaid(language, sitting, nameOf(sitting.courseNumber), sameDaySaid(sitting), crowded.get(sittingKey(sitting)), period.spacingDays, date);
  const isOther = (courseNumber: string): boolean => open !== undefined && open !== courseNumber;
  const card = (
    { sitting, later }: { sitting: TimelineSitting; later: boolean },
    words: string,
    first: React.ReactNode,
    tight?: React.ReactNode,
  ): React.JSX.Element => {
    const key = sittingKey(sitting);
    const together = sameDaySaid(sitting);
    return (
      <Pressable
        key={key}
        aria-label={words}
        title={words}
        data-exam-sitting={key}
        data-later={later}
        className={`exam-card ${later ? "is-later" : ""} ${isOther(sitting.courseNumber) ? "is-other" : ""} ${together === undefined ? "" : "is-clashing"}`}
        onClick={onOpen && (() => onOpen(sitting.courseNumber))}
      >
        <span className="exam-date">{first}</span>
        <span className="exam-detail">
          {sitting.time}, {moedName(language, sitting.moed)}
        </span>
        {/* drawn only where there is no axis and no grid to show it */}
        {together === undefined ? tight : <span className="exam-words">{whole(together)}</span>}
      </Pressable>
    );
  };

  return (
    <>
      {lanes.length === 0 && yearLong.length === 0 && <p className="px-6 pt-7">{t(language, "examsNone")}</p>}

      {lanes.length > 0 && calendar !== undefined && (
        <div className="exam-choice">
          <div role="group" aria-label={t(language, "examsChoice")} className="segments">
            {([false, true] as const).map((which) => (
              <button
                key={String(which)}
                type="button"
                data-exams-as={which ? "calendar" : "timeline"}
                aria-pressed={calendar.chosen === which}
                onClick={() => calendar.onChoose(which)}
                className={`variant-tab ${calendar.chosen === which ? "is-selected" : ""}`}
              >
                {t(language, which ? "examsCalendar" : "examsTimeline")}
              </button>
            ))}
          </div>
        </div>
      )}

      {lanes.length > 0 && calendar?.chosen === true && (
        <ExamCalendar
          language={language}
          period={period}
          today={calendar.today}
          card={(exam) => card(exam, said(exam.sitting, WHOLE_DATE), whole(nameOf(exam.sitting.courseNumber)))}
        />
      )}

      {lanes.length > 0 && calendar?.chosen !== true && (
        <div className="exam-timeline">
          {/* what these three draw, each card says for itself */}
          <div className="exam-months" aria-hidden="true">
            <div className="exam-track">
              {months.map((month) => (
                <span key={month.date} style={placed(month.at)}>
                  {dateSaid(language, month.date, { month: "long" })}
                </span>
              ))}
            </div>
          </div>
          <div className={`exam-days ${clashes.length > 0 ? "has-clash" : ""}`} aria-hidden="true">
            <span className="exam-name">{t(language, "examDaysBetween")}</span>
            <div className="exam-track">
              {gaps.map((gap) => (
                <span
                  key={gap.to}
                  className={`exam-gap ${gap.tight ? "is-tight" : ""}`}
                  style={placed(gap.start, { "--wide": `${gap.end - gap.start}%` })}
                >
                  <span>{gap.days}</span>
                </span>
              ))}
              {clashes.map((day) => (
                <span key={day.date} className="exam-zero" style={placed(day.at)}>
                  0
                </span>
              ))}
            </div>
          </div>
          <div className="exam-lanes">
            <div className="exam-track exam-back" aria-hidden="true">
              {gaps.map(
                (gap) =>
                  gap.tight && (
                    <span key={gap.to} className="exam-band" style={placed(gap.start, { "--wide": `${gap.end - gap.start}%` })} />
                  ),
              )}
              {clashes.map((day) => (
                <span key={day.date} className="exam-clash-day" style={placed(day.at)} />
              ))}
            </div>
            <ul>
              {lanes.map((lane) => (
                <li
                  key={lane.courseNumber}
                  className={`exam-lane ${isOther(lane.courseNumber) ? "is-other" : ""}`}
                  data-exam-lane={lane.courseNumber}
                >
                  <Pressable className="exam-name" onClick={onOpen && (() => onOpen(lane.courseNumber))}>
                    {whole(nameOf(lane.courseNumber))}
                  </Pressable>
                  <ul className="exam-track" style={{ "--rows": lane.rows } as CSSProperties}>
                    {lane.cards.map(({ sitting, later, at, row }) => (
                      <li key={sittingKey(sitting)} className="exam-place" style={placed(at, { "--row-at": row })}>
                        {card(
                          { sitting, later },
                          said(sitting),
                          dateSaid(language, sitting.date),
                          tightDays.has(sitting.date) && (
                            <span className="exam-words">{afterAnother(language, sitting.daysSincePrevious ?? 0)}</span>
                          ),
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {yearLong.length > 0 && (
        <div className="exam-below" data-exam-year-long="">
          <Heading className="font-semibold">{t(language, "examYearLongHeading")}</Heading>
          <p className="text-sm text-ink-soft">{t(language, "examYearLongWhy")}</p>
          <ul>
            {yearLong.map((sitting) => (
              <li
                key={sittingKey(sitting)}
                data-exam-sitting={sittingKey(sitting)}
                className={sameDay.has(sittingKey(sitting)) ? "text-red-pen" : ""}
              >
                {whole(said(sitting))}
              </li>
            ))}
          </ul>
        </div>
      )}

      {period.coursesWithoutExams.length > 0 && (
        <p className="exam-below text-sm text-ink-soft" data-exam-unpublished="">
          {whole(t(language, "examUnpublished", { courses: listed(language, period.coursesWithoutExams.map(nameOf)) }))}
        </p>
      )}
    </>
  );
}

/** In the Exam Calendar a card says its date in full, since the page around it only draws it. */
const WHOLE_DATE = { weekday: "long", day: "numeric", month: "long", year: "numeric" } as const;

const afterAnother = (language: Language, days: number): string =>
  days === 1 ? t(language, "examAfterAnotherOne") : t(language, "examAfterAnother", { days });

/** All there is to say of one sitting: whose, when, how long after the one before, and what it is too close to. */
function sittingSaid(
  language: Language,
  sitting: TimelineSitting,
  course: string,
  sameDay: string | undefined,
  crowded: Extract<ExamWarning, { kind: "exam-spacing" }> | undefined,
  spacing: number,
  date?: Intl.DateTimeFormatOptions,
): string {
  const days = sitting.daysSincePrevious ?? 0;
  return [
    t(language, "examSitting", {
      course,
      moed: moedName(language, sitting.moed),
      date: dateSaid(language, sitting.date, date),
      time: sitting.time,
    }),
    ...(days === 0 ? [] : [gapSaid(language, days)]),
    ...(sameDay === undefined ? [] : [sameDay]),
    ...(crowded === undefined
      ? []
      : [
          crowded.nearbyCount === 1
            ? t(language, "examSpacingOne", { spacing })
            : t(language, "examSpacing", { spacing, count: crowded.nearbyCount }),
        ]),
  ].join(". ");
}
