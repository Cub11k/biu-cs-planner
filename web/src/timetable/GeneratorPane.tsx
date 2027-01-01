import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api.ts";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { academicYearSpan } from "./calendar.ts";
import { CatalogNotice } from "./CatalogPane.tsx";
import { courseNameIn, type Offering, type Semester } from "./catalog.ts";
import { Dialog } from "./Dialog.tsx";
import { fetchCandidates, type Candidate, type Candidates, type Order, type Suggest } from "./generator.ts";
import { GeneratorOrder } from "./GeneratorOrder.tsx";
import type { GroupPick, PickSlot } from "./picks.ts";
import { inLessonOrder, lessonSlot, lessonTypeName } from "./lessonType.ts";
import { SEMESTER_STRING } from "./SemesterMenu.tsx";
import type { TimetableState } from "./TimetableNotices.tsx";
import { hourRange, tilesFor, WEEK_DAYS } from "./week.ts";

/** What became of "make a Variant of this": made, that candidate is gone, or refused as any edit is. */
export type MadeAnswer = "made" | "gone" | "not-made";

export type GeneratorPaneProps = {
  language: Language;
  academicYear: number;
  semester: Semester;
  /** The Timetable on screen: the candidates are its Variant's, and are asked for again whenever it changes. */
  timetable: TimetableState;
  /** This Semester's Offerings, which the small drawing of each week is made from. */
  offerings: readonly Offering[];
  /** The Course name to show; its number when nothing can name it. */
  nameOf: (courseNumber: string) => string;
  /** What the student has the candidates ranked by, in order (#582), which outlives this Semester's pane. */
  order: Order;
  onOrder: (order: Order) => void;
  /** Whether the student has Fall and Spring suggested together (#584), which outlives this Semester's pane as the order does. */
  together: boolean;
  onTogether: (together: boolean) => void;
  /** Makes a Variant of the candidate, or fills in the one shown with it when it was worked out for that (#583).
   *  `basedOn` is the revision the candidate was worked out from, which may not be the one on screen. */
  onMake: (candidate: Candidate, found: Candidates) => Promise<MadeAnswer>;
  /** The screen's own notices, said in here once a candidate was pressed: the dialog covers their strip. */
  notices: React.ReactNode;
  /** A candidate was gone, and the dialog that would say so was closed or is about another Variant (#455). */
  onGoneUnseen: () => void;
};

type Shown = Extract<TimetableState, { kind: "served" }>;

/** The answer on screen, `undefined` within it for one that could not be had, and what it was asked for. */
type Read = { askedFor: Shown; order: Order; suggest: Suggest | undefined; answer: Candidates | undefined };

/** What a candidate chooses in one Semester, and the Offerings to draw it from. */
type Week = { semester: Semester; choices: Candidate["choices"]; offerings: readonly Offering[] };

type VariantShown = { variantName: string; variantPosition?: number | undefined };
const sameVariant = (a: VariantShown, b: VariantShown): boolean =>
  a.variantName === b.variantName && a.variantPosition === b.variantPosition;

/**
 * The Generator (#445, #484; GLOSSARY.md), which the screen calls "Suggest a week": a button that opens
 * the ranked candidates for the Variant shown in a dialog, each drawn small, with why it ranks where it
 * does and a button that makes a Variant of it. It ranks and checks nothing itself.
 */
export function GeneratorPane({
  language,
  academicYear,
  semester,
  timetable,
  offerings,
  nameOf,
  order,
  onOrder,
  together,
  onTogether,
  onMake,
  notices,
  onGoneUnseen,
}: GeneratorPaneProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState<Read | undefined>(undefined);
  /** What the student asked to have suggested since the dialog opened; until then the server says which. */
  const [chosen, setChosen] = useState<Suggest | undefined>(undefined);
  const suggest = together && semester !== "summer" ? "year" : chosen;
  /** As the last answer that could be read had it, so that one that could not takes no choice away. */
  const [canFill, setCanFill] = useState(false);
  const [making, setMaking] = useState(false);
  /** A candidate was pressed since the dialog opened, so the screen's notices are about that press. */
  const [pressed, setPressed] = useState(false);
  /** The Variant whose candidate could not be made, so the sentence is not said over another's list, and the sentence. */
  const [gone, setGone] = useState<(Shown & { said: StringKey }) | undefined>(undefined);
  const said = useRef<HTMLDivElement>(null);
  const told = useRef<HTMLDivElement>(null);
  const suggesting = useRef<HTMLSelectElement>(null);
  const shown = timetable.kind === "served" ? timetable : undefined;
  /** The Variant the dialog is open over as of now, for an answer that comes back after the press. */
  const openOver = useRef<Shown | undefined>(undefined);
  openOver.current = open ? shown : undefined;
  // with no week to suggest for, the dialog is gone, and must not come back by itself with the next one
  if (open && shown === undefined) setOpen(false);

  useEffect(() => {
    if (!open || shown === undefined) return;
    let current = true;
    const query = { academicYear, semester, variant: shown.variantName, position: shown.variantPosition };
    const ask = (): void =>
      void fetchCandidates(api, query, { order, suggest }).then((answer) => {
        if (!current) return;
        setRead({ askedFor: shown, order, suggest, answer });
        if (answer !== undefined) setCanFill(answer.canFill);
      });
    // a key is often moved more than one place, and the server does nothing else while it searches
    const soon = setTimeout(ask, read !== undefined && read.order !== order ? 250 : 0);
    return () => {
      current = false;
      clearTimeout(soon);
    };
  }, [open, shown, academicYear, semester, order, suggest]);

  // the last answer stays while the next is on its way, but only over the Variant it is about: the
  // server answers about the primary when the one asked for is gone
  const about =
    read !== undefined && shown !== undefined && sameVariant(read.answer ?? read.askedFor, shown) ? read : undefined;
  const found = about?.answer;
  /** What is on screen is of another question or an earlier State File, and the next one is on its way. */
  const old =
    about?.order !== order ||
    about.suggest !== suggest ||
    (found !== undefined && about.askedFor !== shown && found.version !== shown?.version);
  // the Variant may have been completed since filling it in was chosen, and then this is a new week
  const listed: Suggest = found?.filling === true ? "fill" : "new";
  const way = suggest === "year" || old ? (suggest ?? listed) : listed;
  const ways: Suggest[] = [
    ...(canFill || way === "fill" ? (["fill"] as const) : []),
    "new",
    ...(semester === "summer" ? [] : (["year"] as const)),
  ];
  const noCatalog = found !== undefined && (found.catalogRefused !== null || found.catalogWarnings.length > 0);

  const show = (to: boolean): void => {
    setOpen(to);
    setPressed(false);
    setRead(undefined);
    setChosen(undefined);
    setGone(undefined);
  };
  const ask = (next: Suggest): void => {
    setGone(undefined);
    setChosen(next);
    // Summer has no such choice to make, or to take back
    if (semester !== "summer") onTogether(next === "year");
  };

  const make = (candidate: Candidate, of: Candidates): void => {
    setMaking(true);
    setPressed(true);
    setGone(undefined);
    void onMake(candidate, of).then((answer) => {
      setMaking(false);
      setGone(
        answer === "gone" && shown !== undefined
          ? { ...shown, said: of.filling ? "generatorNotFilled" : "generatorGone" }
          : undefined,
      );
      const over = openOver.current;
      if (answer === "gone" && !(over !== undefined && shown !== undefined && sameVariant(over, shown))) onGoneUnseen();
      if (answer !== "made") {
        // the button pressed is disabled or gone by now, and would leave the focus nowhere
        (answer === "gone" ? said.current : told.current?.querySelector<HTMLElement>("[role=status]"))?.focus();
        return;
      }
      // the week of the Variant just made is what the student asked for, so the dialog gives way to it
      setOpen(false);
      setRead(undefined);
    });
  };

  return (
    <>
      <button
        type="button"
        data-generator="toggle"
        disabled={shown === undefined}
        onClick={() => show(true)}
        className="button is-main"
      >
        {t(language, "generatorOpen")}
      </button>
      {open && shown !== undefined && (
        <Dialog
          language={language}
          title={t(language, "generatorHeading", { name: shown.variantName })}
          onClose={() => show(false)}
          data-generator="pane"
        >
          {/* until the first answer, which way is the one suggested is not known */}
          {ways.length > 1 && !noCatalog && (found !== undefined || suggest !== undefined) && (
            <label className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold">{t(language, "generatorSuggest")}</span>
              <select
                ref={suggesting}
                data-generator="suggest"
                value={way}
                onChange={(event) => ask(event.target.value as Suggest)}
                className="field"
              >
                {ways.map((each) => (
                  <option key={each} value={each}>
                    {suggestSaid(language, each)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <GeneratorOrder
            language={language}
            order={order}
            onOrder={(next) => {
              setGone(undefined);
              onOrder(next);
            }}
          />
          {/* there for as long as the dialog is, since a live region that arrives with its text may go unread */}
          <div role="status" ref={said} tabIndex={-1}>
            {gone !== undefined && sameVariant(gone, shown) && <p className="note mb-3">{t(language, gone.said)}</p>}
            {about === undefined || old ? (
              <p className="text-ink-soft">{t(language, "generatorLoading")}</p>
            ) : found === undefined ? (
              <p>{t(language, "generatorUnread")}</p>
            ) : noCatalog ? null : (
              <>
                {found.candidates.length > 0 && (
                  <p data-generator="count" className="text-ink-soft">
                    {found.candidates.length === 1
                      ? t(language, "generatorCountOne")
                      : t(language, "generatorCount", { count: found.candidates.length })}
                  </p>
                )}
                <SearchSaid language={language} semester={semester} found={found} />
              </>
            )}
          </div>
          <div ref={told} className="mb-3 empty:hidden">
            {pressed && notices}
          </div>
          {found === undefined ? null : noCatalog ? (
            <CatalogNotice
              language={language}
              academicYear={t(language, "academicYear", academicYearSpan(academicYear))}
              warnings={found.catalogWarnings}
              workspaceRefused={found.catalogRefused !== null}
            />
          ) : (
            <Found
              language={language}
              semester={semester}
              found={found}
              askedFor={about!.askedFor}
              offerings={offerings}
              nameOf={nameOf}
              // not while the next list is on its way: a re-read lands around any press, and one on a
              // disabled button is lost with nothing said (#495). A list of an earlier Tray is refused by
              // its revision, and that is said; of an earlier Catalog, the Groups are taken as they are now.
              // A list of the other way is another matter: its button would make a Variant where the select says
              // to fill one in, or the reverse.
              disabled={making || about!.suggest !== suggest}
              onMake={(candidate) => make(candidate, found)}
              onNew={
                old
                  ? undefined
                  : () => {
                      // the press takes the button away
                      suggesting.current?.focus();
                      ask("new");
                    }
              }
            />
          )}
        </Dialog>
      )}
    </>
  );
}

function suggestSaid(language: Language, suggest: Suggest): string {
  if (suggest === "fill") return t(language, "generatorSuggestFill");
  if (suggest === "new") return t(language, "generatorSuggestNew");
  return t(language, "generatorSuggestYear", {
    first: t(language, SEMESTER_STRING.fall),
    second: t(language, SEMESTER_STRING.spring),
  });
}

/** Whether a Semester's Tray has nothing to choose a Group for. */
const nothingIn = ({ trayCourses, leftOut }: Pick<Candidates, "trayCourses" | "leftOut">): boolean =>
  leftOut.length === trayCourses;

/** Which Variant of the other Semester a year is about, or why one Semester is suggested for alone (#584). */
function otherSaid(language: Language, semester: Semester, found: Candidates): string[] {
  const { other } = found;
  if (other === undefined || (nothingIn(found) && nothingIn(other))) return [];
  const names = [t(language, SEMESTER_STRING[semester]), t(language, SEMESTER_STRING[other.semester])] as const;
  const about = t(language, "generatorYearOther", { semester: names[1], name: other.variantName });
  if (!nothingIn(found) && !nothingIn(other)) return [about];
  const [empty, alone] = nothingIn(other) ? [names[1], names[0]] : names;
  const { trayCourses } = nothingIn(other) ? other : found;
  const why = t(language, trayCourses === 0 ? "generatorYearTrayEmpty" : "generatorYearNothingToCombine", {
    semester: empty,
    other: alone,
  });
  return nothingIn(other) ? [why] : [why, about];
}

/** Why there is no candidate, or that there may be better ones than those listed. */
function searchSaid(language: Language, found: Candidates): string | undefined {
  const none = found.candidates.length === 0;
  if (found.stopped !== null && !none) return t(language, "generatorStopped");
  if (!none) return undefined;
  // the Picks may be what is in the way, and a whole new week is free of them
  if (found.filling) {
    if (found.stopped !== null) return t(language, "generatorStoppedNoneBeside");
    return t(language, found.passedOver ? "generatorNonePassedOverBeside" : "generatorNoneBeside");
  }
  if (found.stopped !== null) return t(language, "generatorStoppedNone");
  if (found.other !== undefined) {
    if (nothingIn(found) && nothingIn(found.other)) return t(language, "generatorYearNothing");
    return t(language, found.passedOver ? "generatorNonePassedOver" : "generatorNone");
  }
  if (found.trayCourses === 0) return t(language, "generatorTrayEmpty");
  if (found.leftOut.length === found.trayCourses) return t(language, "generatorNothingToCombine");
  return t(language, found.passedOver ? "generatorNonePassedOver" : "generatorNone");
}

function SearchSaid({
  language,
  semester,
  found,
}: {
  language: Language;
  semester: Semester;
  found: Candidates;
}): React.JSX.Element {
  const said = searchSaid(language, found);
  return (
    <>
      {otherSaid(language, semester, found).map((sentence) => (
        <p key={sentence} data-generator="other">
          {sentence}
        </p>
      ))}
      {said !== undefined && <p data-generator="said">{said}</p>}
    </>
  );
}

function Found({
  language,
  semester,
  found,
  askedFor,
  offerings,
  nameOf,
  disabled,
  onMake,
  onNew,
}: {
  language: Language;
  semester: Semester;
  found: Candidates;
  /** The Timetable the candidates were asked for, whose Picks a candidate that fills in is beside. */
  askedFor: Shown;
  offerings: readonly Offering[];
  nameOf: (courseNumber: string) => string;
  disabled: boolean;
  onMake: (candidate: Candidate) => void;
  /** Asks for a whole new week; absent while the next answer is on its way. */
  onNew: (() => void) | undefined;
}): React.JSX.Element {
  const id = useId();
  const { other } = found;
  // in the order of the year, whichever of the two is shown, and only those a Variant is made in
  const weeksOf = (candidate: Candidate): Week[] => {
    const shown: Week = { semester, choices: candidate.choices, offerings };
    if (other === undefined) return [shown];
    const there: Week = { semester: other.semester, choices: candidate.other ?? [], offerings: other.offerings };
    return (semester === "fall" ? [shown, there] : [there, shown]).filter(({ choices }) => choices.length > 0);
  };
  const semesterName = (of: Semester): string => t(language, SEMESTER_STRING[of]);
  /** The Courses of either Semester are named by both their Offerings. */
  const nameIn = (courseNumber: string): string =>
    other === undefined ? nameOf(courseNumber) : courseNameIn([...offerings, ...other.offerings], courseNumber, language);
  const leftOutSaid = (of: Semester, course: string, why: Candidates["leftOut"][number]["why"]): string => {
    const said = t(language, why === "no-offering" ? "generatorLeftOutNoOffering" : "generatorLeftOutNoGroups", { course });
    return other === undefined ? said : t(language, "generatorLeftOutIn", { semester: semesterName(of), said });
  };
  const leftOut = [
    ...found.leftOut.map((course) => ({ ...course, of: semester })),
    ...(other?.leftOut ?? []).map((course) => ({ ...course, of: other!.semester })),
  ];
  const keptBeside = (candidate: Candidate) =>
    found.filling ? askedFor.picks.filter((pick) => !candidate.choices.some((choice) => sameSlot(choice, pick))) : [];
  const replaced = found.filling
    ? askedFor.pickChanges.filter(
        (change) =>
          change.kind === "gone" &&
          found.candidates.some(({ choices }) => choices.some((choice) => sameSlot(choice, change))),
      )
    : [];
  return (
    <>
      {leftOut.length > 0 && (
        <ul className="list-disc py-1 ps-5">
          {leftOut.map(({ courseNumber, why, of }) => (
            <li key={`${of} ${courseNumber}`} data-generator-left-out={courseNumber}>
              {whole(leftOutSaid(of, nameIn(courseNumber), why))}
            </li>
          ))}
        </ul>
      )}
      {replaced.map(({ courseNumber, lessonType, groupNumber }) => (
        <p key={`${courseNumber} ${lessonType}`} data-generator="replaces">
          {whole(
            t(language, "generatorReplaces", {
              course: nameOf(courseNumber),
              group: groupSaid(language, lessonType, groupNumber),
            }),
          )}
        </p>
      ))}
      {found.filling && found.candidates.length > 0 && (
        <p className="text-sm text-ink-soft">{t(language, "generatorFillLegend")}</p>
      )}
      {found.filling && found.candidates.length === 0 && onNew !== undefined && (
        <button type="button" data-generator="try-new" onClick={onNew} className="button mt-3">
          {t(language, "generatorTryNew")}
        </button>
      )}
      <ol>
        {found.candidates.map((candidate) => ({ candidate, weeks: weeksOf(candidate) })).map(({ candidate, weeks }, index) => (
          <li
            key={JSON.stringify([candidate.choices, candidate.other])}
            data-generator="candidate"
            className="suggestion"
          >
            <div className="small-weeks" aria-hidden="true">
              {weeks.map((week) => (
                <div key={week.semester} data-small-week={week.semester}>
                  {other !== undefined && <p className="text-xs text-ink-soft">{semesterName(week.semester)}</p>}
                  <SmallWeek {...week} kept={keptBeside(candidate)} />
                </div>
              ))}
            </div>
            <div className="min-w-0">
              <h3 id={`${id}-${index}`} className="font-semibold">
                {t(language, "generatorOption", { number: index + 1 })}
              </h3>
              {weeks.length > 1 && <p className="text-sm">{t(language, "generatorYearTotals")}</p>}
              <ul data-generator="why" className="text-sm">
                {whyOf(language, candidate).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {weeks.map((week) => (
                <div key={week.semester} className="text-xs text-ink-soft">
                  {other !== undefined && <p className="mt-1 font-semibold">{semesterName(week.semester)}</p>}
                  <ul data-generator="groups">
                    {groupsOf(language, week.choices, nameIn).map(([courseNumber, said]) => (
                      <li key={courseNumber}>{whole(said)}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <button
              type="button"
              data-generator="make"
              aria-describedby={`${id}-${index}`}
              disabled={disabled}
              onClick={() => onMake(candidate)}
              className={index === 0 ? "button is-main" : "button"}
            >
              {t(language, weeks.length > 1 ? "generatorMakeYear" : "generatorMake")}
            </button>
          </li>
        ))}
      </ol>
      {found.candidates[0] !== undefined && (
        <p className="pt-3 text-sm text-ink-soft">{usingSaid(language, found, weeksOf(found.candidates[0]))}</p>
      )}
    </>
  );
}

/** What "Use this week" does. */
function usingSaid(language: Language, found: Candidates, weeks: readonly Week[]): string {
  if (found.filling) return t(language, "generatorFills");
  if (found.other === undefined) return t(language, "generatorKeeps");
  return weeks.length > 1
    ? t(language, "generatorKeepsYear")
    : t(language, "generatorKeepsIn", { semester: t(language, SEMESTER_STRING[weeks[0]!.semester]) });
}

const sameSlot = (a: PickSlot, b: PickSlot): boolean => a.courseNumber === b.courseNumber && a.lessonType === b.lessonType;

const groupSaid = (language: Language, lessonType: string, number: string): string =>
  t(language, "generatorGroup", { lessonType: lessonTypeName(lessonType, language), number });

/** The four numbers a candidate is ranked by, in the default order. */
const whyOf = (language: Language, candidate: Candidate): string[] => [
  t(language, "generatorBlocked", { minutes: candidate.blockedMinutes }),
  candidate.freeDays === 1
    ? t(language, "generatorFreeDaysOne")
    : t(language, "generatorFreeDays", { days: candidate.freeDays }),
  t(language, "generatorGaps", { minutes: candidate.gapMinutes }),
  candidate.earliestStart === null
    ? t(language, "generatorNoStart")
    : t(language, "generatorStart", { time: candidate.earliestStart }),
];

/** The Groups chosen, said once per Course, with the Semesters of its Offering when it has several here (#471). */
function groupsOf(language: Language, chosen: Candidate["choices"], nameOf: (courseNumber: string) => string): Array<[string, string]> {
  const separator = t(language, "generatorSeparator");
  const byCourse = new Map<string, Candidate["choices"]>();
  for (const choice of chosen) {
    byCourse.set(choice.courseNumber, [...(byCourse.get(choice.courseNumber) ?? []), choice]);
  }
  return [...byCourse].map(([courseNumber, choices]) => {
    const course = nameOf(courseNumber);
    const groups = inLessonOrder(choices)
      .map(({ lessonType, groupNumber }) => groupSaid(language, lessonType, groupNumber))
      .join(separator);
    // one Offering holds every Group a candidate has of a Course
    const semesters = choices[0]?.semesters?.map((semester) => t(language, SEMESTER_STRING[semester])).join(separator);
    return [
      courseNumber,
      semesters === undefined
        ? t(language, "generatorCourseGroups", { course, groups })
        : t(language, "generatorCourseGroupsOf", { course, semesters, groups }),
    ];
  });
}

/**
 * The candidate's Groups on a week too small to read, for its shape alone: what they are is said beside it.
 * The Picks it is beside are drawn pale, at the times they stored.
 */
function SmallWeek({
  semester,
  choices,
  kept,
  offerings,
}: Week & { kept: readonly GroupPick[] }): React.JSX.Element {
  const groups = choices.flatMap(({ courseNumber, lessonType, groupNumber, semesters }) =>
    offerings
      .filter(
        (offering) =>
          offering.courseNumber === courseNumber &&
          (semesters === undefined || JSON.stringify(semesters) === JSON.stringify(offering.semesters)),
      )
      .flatMap((offering) => offering.groups)
      .filter((group) => group.lessonType === lessonType && group.number === groupNumber)
      .map(({ meetings }) => ({ courseNumber, courseName: "", lessonType, number: groupNumber, meetings, picked: true })),
  );
  const before = kept.map(({ groupNumber, ...pick }) => ({ ...pick, courseName: "", number: groupNumber, picked: false }));
  const tiles = tilesFor([...before, ...groups], semester);
  // the hours of an ordinary week at least, so one drawing can be held against the next
  const { startHour, endHour } = hourRange([...tiles, { startMinutes: 8 * 60, endMinutes: 20 * 60 }]);
  const percent = (minutes: number): string => `${(minutes / 60 / (endHour - startHour)) * 100}%`;
  return (
    <div className="small-week">
      {[...WEEK_DAYS, "friday" as const].map((day) => (
        <div key={day}>
          {tiles
            .filter((tile) => tile.day === day)
            .map((tile) => (
              <i
                key={tile.key}
                data-lesson-slot={lessonSlot(tile.group.lessonType)}
                data-kept={tile.group.picked ? undefined : ""}
                style={{
                  top: percent(tile.startMinutes - startHour * 60),
                  height: percent(tile.endMinutes - tile.startMinutes),
                }}
              />
            ))}
        </div>
      ))}
    </div>
  );
}
