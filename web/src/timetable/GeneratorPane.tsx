import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api.ts";
import { t, type Language } from "../i18n/strings.ts";
import { academicYearSpan } from "./calendar.ts";
import { CatalogNotice } from "./CatalogPane.tsx";
import type { Semester } from "./catalog.ts";
import { fetchCandidates, type Candidate, type Candidates } from "./generator.ts";
import { lessonTypeName } from "./lessonType.ts";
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
  onMake: (choices: Candidate["choices"]) => Promise<MadeAnswer>;
};

/** The answer on screen, `undefined` within it for one that could not be had, and the Variant asked about. */
type Read = { variantName: string; variantPosition: number | undefined; answer: Candidates | undefined };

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
}: GeneratorPaneProps): React.JSX.Element {
  const paneId = useId();
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState<Read | undefined>(undefined);
  const [making, setMaking] = useState(false);
  const [gone, setGone] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const shown = timetable.kind === "served" ? timetable : undefined;

  useEffect(() => {
    if (!open || shown === undefined) return;
    let current = true;
    const { variantName, variantPosition } = shown;
    void fetchCandidates(api, { academicYear, semester, variant: variantName, position: variantPosition }).then(
      (answer) => {
        if (current) setRead({ variantName, variantPosition, answer });
      },
    );
    return () => {
      current = false;
    };
  }, [open, shown, academicYear, semester]);

  // the last answer stays while the next is on its way, but only over the Variant it is about
  const about =
    read !== undefined && read.variantName === shown?.variantName && read.variantPosition === shown.variantPosition
      ? read
      : undefined;

  const toggle = (): void => {
    setOpen(!open);
    setRead(undefined);
    setGone(false);
  };

  const make = (choices: Candidate["choices"]): void => {
    setMaking(true);
    setGone(false);
    void onMake(choices).then((answer) => {
      setMaking(false);
      setGone(answer === "gone");
      if (answer !== "made") return;
      // the week of the Variant just made is what the student asked for, so the pane gives way to it
      setOpen(false);
      setRead(undefined);
      opener.current?.focus();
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
          {gone && <p role="status">{t(language, "generatorGone")}</p>}
          {about === undefined ? (
            <p className="text-pencil">{t(language, "generatorLoading")}</p>
          ) : about.answer === undefined ? (
            <p>{t(language, "generatorUnread")}</p>
          ) : about.answer.catalogRefused !== null || about.answer.catalogWarnings.length > 0 ? (
            <CatalogNotice
              language={language}
              academicYear={t(language, "academicYear", academicYearSpan(academicYear))}
              warnings={about.answer.catalogWarnings}
              workspaceRefused={about.answer.catalogRefused !== null}
            />
          ) : (
            <Found language={language} found={about.answer} nameOf={nameOf} making={making} onMake={make} />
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
  return t(language, found.leftOut.length === found.trayCourses ? "generatorNothingToCombine" : "generatorNone");
}

function Found({
  language,
  found,
  nameOf,
  making,
  onMake,
}: {
  language: Language;
  found: Candidates;
  nameOf: (courseNumber: string) => string;
  making: boolean;
  onMake: (choices: Candidate["choices"]) => void;
}): React.JSX.Element {
  const id = useId();
  const said = searchSaid(language, found);
  return (
    <>
      {said !== undefined && <p data-generator="said">{said}</p>}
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
              {groupsOf(language, candidate).map(([courseNumber, groups]) => (
                <li key={courseNumber}>
                  {t(language, "generatorCourseGroups", { course: nameOf(courseNumber), groups })}
                </li>
              ))}
            </ul>
            <button
              type="button"
              data-generator="make"
              aria-describedby={`${id}-${index}`}
              disabled={making}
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

/** The Groups chosen, said once per Course. */
function groupsOf(language: Language, candidate: Candidate): Array<[string, string]> {
  const byCourse = new Map<string, string[]>();
  for (const { courseNumber, lessonType, groupNumber } of candidate.choices) {
    const said = t(language, "generatorGroup", { lessonType: lessonTypeName(lessonType, language), number: groupNumber });
    byCourse.set(courseNumber, [...(byCourse.get(courseNumber) ?? []), said]);
  }
  return [...byCourse].map(([courseNumber, groups]) => [courseNumber, groups.join(t(language, "generatorSeparator"))]);
}
