import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api.ts";
import { t, type Language } from "../i18n/strings.ts";
import { academicYearSpan } from "./calendar.ts";
import { CatalogNotice } from "./CatalogPane.tsx";
import type { Semester } from "./catalog.ts";
import { fetchCandidates, type Candidate, type Candidates } from "./generator.ts";
import { lessonTypeName } from "./lessonType.ts";
import { SEMESTER_STRING } from "./SemesterTabs.tsx";
import type { TimetableState } from "./TimetableNotices.tsx";

/** What became of "make a Variant of this": made, that candidate is gone, or refused as any edit is. */
export type MadeAnswer = "made" | "gone" | "not-made";

export type GeneratorPaneProps = {
  language: Language;
  academicYear: number;
  semester: Semester;
  /** The Timetable on screen: the candidates are its Variant's, and are asked for again whenever it changes. */
  timetable: TimetableState;
  /** The Course name to show; its number when nothing can name it. */
  nameOf: (courseNumber: string) => string;
  /** `basedOn` is the revision the candidate was worked out from, which may not be the one on screen. */
  onMake: (choices: Candidate["choices"], basedOn: Candidates["version"]) => Promise<MadeAnswer>;
  /** A candidate was gone, and the pane that would say so was closed or is about another Variant (#455). */
  onGoneUnseen: () => void;
};

type Shown = Extract<TimetableState, { kind: "served" }>;

/** The answer on screen, `undefined` within it for one that could not be had, and the Timetable it was asked for. */
type Read = { askedFor: Shown; answer: Candidates | undefined };

type VariantShown = { variantName: string; variantPosition?: number | undefined };
const sameVariant = (a: VariantShown, b: VariantShown): boolean =>
  a.variantName === b.variantName && a.variantPosition === b.variantPosition;

/**
 * The Generator (#445; GLOSSARY.md), under the Variant tabs: a button that opens the ranked
 * candidates for the Variant shown, each with why it ranks where it does and a button that makes a
 * Variant of it. It ranks and checks nothing itself.
 */
export function GeneratorPane({
  language,
  academicYear,
  semester,
  timetable,
  nameOf,
  onMake,
  onGoneUnseen,
}: GeneratorPaneProps): React.JSX.Element {
  const paneId = useId();
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState<Read | undefined>(undefined);
  const [making, setMaking] = useState(false);
  /** The Variant whose candidate could not be made, so the sentence is not said over another's list. */
  const [gone, setGone] = useState<Shown | undefined>(undefined);
  const opener = useRef<HTMLButtonElement>(null);
  const shown = timetable.kind === "served" ? timetable : undefined;
  /** The Variant the pane is open over as of now, for an answer that comes back after the press. */
  const openOver = useRef<Shown | undefined>(undefined);
  openOver.current = open ? shown : undefined;

  useEffect(() => {
    if (!open || shown === undefined) return;
    let current = true;
    void fetchCandidates(api, {
      academicYear,
      semester,
      variant: shown.variantName,
      position: shown.variantPosition,
    }).then((answer) => {
      if (current) setRead({ askedFor: shown, answer });
    });
    return () => {
      current = false;
    };
  }, [open, shown, academicYear, semester]);

  // the last answer stays while the next is on its way, but only over the Variant it is about: the
  // server answers about the primary when the one asked for is gone
  const about =
    read !== undefined && shown !== undefined && sameVariant(read.answer ?? read.askedFor, shown) ? read : undefined;
  const found = about?.answer;
  const noCatalog = found !== undefined && (found.catalogRefused !== null || found.catalogWarnings.length > 0);

  const toggle = (): void => {
    setOpen(!open);
    setRead(undefined);
    setGone(undefined);
  };

  const make = (choices: Candidate["choices"], basedOn: Candidates["version"]): void => {
    setMaking(true);
    setGone(undefined);
    void onMake(choices, basedOn).then((answer) => {
      setMaking(false);
      setGone(answer === "gone" ? shown : undefined);
      const over = openOver.current;
      if (answer === "gone" && !(over !== undefined && shown !== undefined && sameVariant(over, shown))) onGoneUnseen();
      // the button pressed is disabled or gone by now, and would leave the focus nowhere
      opener.current?.focus();
      if (answer !== "made") return;
      // the week of the Variant just made is what the student asked for, so the pane gives way to it
      setOpen(false);
      setRead(undefined);
    });
  };

  return (
    <div className="border-b border-rule bg-paper px-4 py-1.5 text-sm">
      <button
        ref={opener}
        type="button"
        data-generator="toggle"
        aria-expanded={open}
        aria-controls={paneId}
        disabled={shown === undefined}
        onClick={toggle}
        className="variant-action"
      >
        {t(language, "generatorOpen")}
      </button>
      {open && shown !== undefined && (
        <section id={paneId} aria-labelledby={`${paneId}-heading`} data-generator="pane" className="mt-2 max-h-72 overflow-auto">
          <h2 id={`${paneId}-heading`} className="font-semibold">
            {t(language, "generatorHeading", { name: shown.variantName })}
          </h2>
          {/* there for as long as the pane is, since a live region that arrives with its text may go unread */}
          <div role="status">
            {gone !== undefined && sameVariant(gone, shown) && <p>{t(language, "generatorGone")}</p>}
            {about === undefined ? (
              <p className="text-pencil">{t(language, "generatorLoading")}</p>
            ) : found === undefined ? (
              <p>{t(language, "generatorUnread")}</p>
            ) : noCatalog ? null : (
              <SearchSaid language={language} found={found} />
            )}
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
              found={found}
              nameOf={nameOf}
              // a list worked out for an earlier Tray waits for the next one
              disabled={making || about?.askedFor !== shown}
              onMake={(choices) => make(choices, found.version)}
            />
          )}
        </section>
      )}
    </div>
  );
}

/** Why there is no candidate, or that there may be better ones than those listed. */
function searchSaid(language: Language, found: Candidates): string | undefined {
  const none = found.candidates.length === 0;
  if (found.stopped !== null) return t(language, none ? "generatorStoppedNone" : "generatorStopped");
  if (!none) return undefined;
  if (found.trayCourses === 0) return t(language, "generatorTrayEmpty");
  if (found.leftOut.length === found.trayCourses) return t(language, "generatorNothingToCombine");
  return t(language, found.passedOver ? "generatorNonePassedOver" : "generatorNone");
}

function SearchSaid({ language, found }: { language: Language; found: Candidates }): React.JSX.Element | null {
  const said = searchSaid(language, found);
  return said === undefined ? null : <p data-generator="said">{said}</p>;
}

function Found({
  language,
  found,
  nameOf,
  disabled,
  onMake,
}: {
  language: Language;
  found: Candidates;
  nameOf: (courseNumber: string) => string;
  disabled: boolean;
  onMake: (choices: Candidate["choices"]) => void;
}): React.JSX.Element {
  const id = useId();
  return (
    <>
      {found.leftOut.length > 0 && (
        <ul className="list-disc ps-5">
          {found.leftOut.map(({ courseNumber, why }) => (
            <li key={courseNumber} data-generator-left-out={courseNumber}>
              {t(language, why === "no-offering" ? "generatorLeftOutNoOffering" : "generatorLeftOutNoGroups", {
                course: nameOf(courseNumber),
              })}
            </li>
          ))}
        </ul>
      )}
      <ol className="flex flex-wrap gap-2 py-2">
        {found.candidates.map((candidate, index) => (
          <li
            key={JSON.stringify(candidate.choices)}
            data-generator="candidate"
            className="flex flex-col items-start gap-1 rounded-sm border border-rule p-2"
          >
            <h3 id={`${id}-${index}`} className="font-semibold">
              {t(language, "generatorOption", { number: index + 1 })}
            </h3>
            <ul data-generator="why">
              {whyOf(language, candidate).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <ul className="text-xs text-ink-soft">
              {groupsOf(language, candidate, nameOf).map(([courseNumber, said]) => (
                <li key={courseNumber}>{said}</li>
              ))}
            </ul>
            <button
              type="button"
              data-generator="make"
              aria-describedby={`${id}-${index}`}
              disabled={disabled}
              onClick={() => onMake(candidate.choices)}
              className="variant-action"
            >
              {t(language, "generatorMake")}
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}

/** The four numbers a candidate is ranked by, in the order they count. */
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
function groupsOf(language: Language, candidate: Candidate, nameOf: (courseNumber: string) => string): Array<[string, string]> {
  const separator = t(language, "generatorSeparator");
  const byCourse = new Map<string, Candidate["choices"]>();
  for (const choice of candidate.choices) {
    byCourse.set(choice.courseNumber, [...(byCourse.get(choice.courseNumber) ?? []), choice]);
  }
  return [...byCourse].map(([courseNumber, choices]) => {
    const course = nameOf(courseNumber);
    const groups = choices
      .map(({ lessonType, groupNumber }) =>
        t(language, "generatorGroup", { lessonType: lessonTypeName(lessonType, language), number: groupNumber }),
      )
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
