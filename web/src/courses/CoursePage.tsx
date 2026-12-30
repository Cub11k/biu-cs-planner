import { Fragment, useCallback, useEffect, useId, useRef } from "react";
import { api } from "../api.ts";
import { unauthorizedSaid, type ScreenProps } from "../AppShell.tsx";
import { useEditing } from "../editing.ts";
import { t, type Language } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { localized, namesFor, type Names } from "../progress/names.ts";
import { programTitle, PROGRESS_SCREEN, Unevaluated, useRequirementsFiles } from "../progress/ProgressScreen.tsx";
import { onPlainClick } from "../route.ts";
import type { CatalogState } from "../timetable/CatalogPane.tsx";
import { courseName, isUntimedIn, type Offering } from "../timetable/catalog.ts";
import { creditsSaid, isYearLongCourse, YearLongTag } from "../timetable/CourseList.tsx";
import { isYearLong } from "../timetable/courses.ts";
import { Times } from "../timetable/CoursePanel.tsx";
import { dateSaid, moedName } from "../timetable/exams.ts";
import { inLessonOrder, lessonTypeName } from "../timetable/lessonType.ts";
import { PlanLink } from "../timetable/PlanLink.tsx";
import { semesterSaid } from "../timetable/SemesterMenu.tsx";
import { timetableUrl, type SemesterInUrl } from "../timetable/variantUrl.ts";
import { InAppLink } from "../WorkspaceLink.tsx";
import { CatalogUnserved } from "./CatalogUnserved.tsx";
import { fetchCourse, type CourseInProgram, type CourseKnown, type Prerequisite, type ReadProgram } from "./course.ts";
import { coursesUrl, goTo, type CoursesPlace } from "./url.ts";

type CoursePageProps = Pick<ScreenProps, "language" | "tokenHeld"> & {
  changes: number;
  courseNumber: string;
  at: SemesterInUrl;
  /** The list this page was opened from, which its links keep. */
  place: CoursesPlace;
  catalog: CatalogState;
};

/**
 * The page of one Course (#565): what the Semester's Catalog has of it, its Groups and its Exams, and what
 * each of the student's Programs says of it, its Prerequisites and the Requirements it can count toward.
 * It is to look at: whether a Prerequisite is met is the Plan's to say, and a Group is picked on the
 * Timetable. Each part says for itself what is not known, and never draws it as nothing (#184).
 */
export function CoursePage({ language, tokenHeld, changes, courseNumber, at, place, catalog }: CoursePageProps): React.JSX.Element {
  const ask = useCallback(() => fetchCourse(api, courseNumber), [courseNumber]);
  const known: { kind: "loading" } | CourseKnown = useEditing(ask, changes, nothingEdited).answer;
  const files = useRequirementsFiles(changes);
  const heading = useRef<HTMLHeadingElement>(null);
  // what opened it is gone, and this is what it asked for
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);

  const all = catalog.kind === "served" ? catalog.offerings : [];
  const offerings = all.filter((offering) => offering.courseNumber === courseNumber);
  const offered = new Set(all.map((offering) => offering.courseNumber));
  const programs = known.kind === "served" ? known.programs : [];
  const facts = known.kind === "served" ? known.courses : [];
  const read = programs.filter((program): program is ReadProgram => program.status === "read");
  const names = namesFor(language, facts, read);

  const [first] = offerings;
  // the Catalog's name, else a Requirements File's, under this number or the one it counts as
  const given =
    first !== undefined
      ? { he: first.nameHebrew, en: first.nameEnglish }
      : [courseNumber, ...read.map((program) => program.countsAs)]
          .map((number) => facts.find((course) => course.courseNumber === number)?.name)
          .find((name) => name !== undefined);
  const name = first === undefined ? (localized(language, given) ?? courseNumber) : courseName(first, language);
  const other = [given?.he, given?.en].find((each) => each !== undefined && each.trim() !== "" && each !== name);
  const yearLong = isYearLongCourse(offerings);
  // never the Catalog's, which is a sum of weekly hours (`docs/design.md`, "Plan")
  const credits =
    read.find((program) => program.credits !== undefined)?.credits ??
    facts.find((course) => course.courseNumber === courseNumber)?.credits;
  const semesterName = semesterSaid(language, at.academicYear, at.semester);

  const listUrl = coursesUrl({ ...place, at, course: undefined });
  const courseLink = (number: string): React.ReactNode => {
    const said = whole(names.course(number));
    if (!offered.has(number) || number === courseNumber) return said;
    const url = coursesUrl({ ...place, at, course: number });
    return (
      <a href={url} data-course-link={number} onClick={onPlainClick(() => goTo(url))} className="link-button">
        {said}
      </a>
    );
  };
  const each = (section: (program: ReadProgram) => React.ReactNode) => (
    <InPrograms
      language={language}
      tokenHeld={tokenHeld}
      known={known}
      titleOf={(program) => programTitle(language, names, files, program)}
      names={names}
    >
      {section}
    </InPrograms>
  );

  return (
    <article data-course-page={courseNumber} aria-labelledby="course-page-name">
      <a href={listUrl} data-course-back="" onClick={onPlainClick(() => goTo(listUrl))} className="link-button">
        {t(language, "courseBack")}
      </a>
      <h1 id="course-page-name" ref={heading} tabIndex={-1} className="mt-3 text-[28px] leading-tight font-semibold">
        {whole(name)} {yearLong && <YearLongTag language={language} />}
      </h1>
      {other !== undefined && (
        <p data-other-name="">
          <bdi lang={other === given?.he ? "he" : "en"}>{whole(other)}</bdi>
        </p>
      )}
      <p data-course-facts="" className="mt-1 text-ink-soft">
        <bdi>{whole(courseNumber)}</bdi>
        {known.kind === "served" &&
          ` · ${
            credits === undefined
              ? t(language, "courseCreditsUnknown")
              : yearLong
                ? t(language, "courseCreditsYear", { count: credits })
                : creditsSaid(language, credits)
          }`}
        {first !== undefined && <> · {whole(semesterName)}</>}
      </p>

      {catalog.kind !== "served" ? (
        <div className="mt-6">
          <CatalogUnserved language={language} tokenHeld={tokenHeld} catalog={catalog} academicYear={at.academicYear} />
        </div>
      ) : first === undefined ? (
        <div className="note mt-6">
          <p data-not-offered="">{whole(t(language, "courseNotOffered", { semester: semesterName }))}</p>
        </div>
      ) : (
        <>
          <Section name="groups" title={t(language, "courseGroups")}>
            <EachOffering language={language} offerings={offerings} at={at}>
              {(offering, Heading) => <Groups language={language} offering={offering} at={at} Heading={Heading} />}
            </EachOffering>
          </Section>
          <Section name="exams" title={t(language, "viewExams")}>
            <EachOffering language={language} offerings={offerings} at={at}>
              {(offering) => <Exams language={language} offering={offering} />}
            </EachOffering>
          </Section>
        </>
      )}

      <Section name="prerequisites" title={t(language, "coursePrerequisites")}>
        {each((program) =>
          program.prerequisites !== undefined ? (
            <PrerequisiteTree language={language} node={program.prerequisites} course={courseLink} />
          ) : (
            <p>{t(language, program.listed ? "coursePrerequisitesNone" : "coursePrerequisitesUnknown")}</p>
          ),
        )}
      </Section>
      <Section name="counts-toward" title={t(language, "progressPinTo")}>
        {each((program) =>
          program.requirements.length === 0 ? (
            <p>{t(language, "courseCountsNone")}</p>
          ) : (
            <ul className="list-disc ps-5">
              {program.requirements.map(({ id }) => (
                <li key={id}>{whole(names.requirement(id, program.requirementsFile))}</li>
              ))}
            </ul>
          ),
        )}
      </Section>

      <p className="mt-8 flex flex-wrap gap-x-5 gap-y-2 border-t border-rule pt-4">
        <InAppLink href={timetableUrl(at, "week")} data-timetable-link="" className="link-button">
          {t(language, "courseOpenTimetable")}
        </InAppLink>
        <PlanLink language={language} />
      </p>
    </article>
  );
}

/** `useEditing` is asked for its reading alone on this screen: nothing is ever sent. */
export const nothingEdited = (): void => undefined;

function Section({ name, title, children }: { name: string; title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section data-course-section={name} aria-label={title} className="mt-7">
      <h2 className="mb-2 text-[20px] font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** The one Offering as it is, or each of several under a heading of its own. */
function EachOffering({
  language,
  offerings,
  at,
  children,
}: {
  language: Language;
  offerings: readonly Offering[];
  at: SemesterInUrl;
  children: (offering: Offering, heading: "h3" | "h4") => React.ReactNode;
}): React.JSX.Element {
  if (offerings.length === 1) return <>{children(offerings[0]!, "h3")}</>;
  return (
    <>
      {offerings.map((offering, index) => (
        <div key={index} data-offering={index} className="mt-4 first-of-type:mt-0">
          <h3 className="text-lg font-semibold">
            {whole(
              t(language, "courseOffering", {
                number: index + 1,
                semester: isYearLong(offering) ? t(language, "trayYearLong") : semesterSaid(language, at.academicYear, at.semester),
              }),
            )}
          </h3>
          {children(offering, "h4")}
        </div>
      ))}
    </>
  );
}

/** An Offering's Groups by Lesson Type, all of them, whatever the filters of the list were. */
function Groups({
  language,
  offering,
  at,
  Heading,
}: {
  language: Language;
  offering: Offering;
  at: SemesterInUrl;
  Heading: "h3" | "h4";
}): React.JSX.Element {
  if (offering.groups.length === 0) return <p>{t(language, "courseNoGroups")}</p>;
  const groups = inLessonOrder(offering.groups);
  return (
    <>
      {[...new Set(groups.map((group) => group.lessonType))].map((lessonType) => (
        <Fragment key={lessonType}>
          <Heading className="mt-3 mb-1.5 font-semibold">{lessonTypeName(lessonType, language)}</Heading>
          <ul className="card-list">
            {groups
              .filter((group) => group.lessonType === lessonType)
              .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
              .map((group, index) => (
                <li key={index} data-course-group={group.number} className="px-3 py-2.5">
                  <span className="font-semibold">
                    {group.meetings.length > 0 && isUntimedIn(group, at.semester) ? (
                      whole(t(language, "courseGroupElsewhere", { semester: semesterSaid(language, at.academicYear, at.semester) }))
                    ) : (
                      <Times language={language} group={group} semester={at.semester} />
                    )}
                  </span>
                  <span className="block text-sm text-ink-soft">
                    {/* a lecturer's name comes in Hebrew, whatever the direction of the line */}
                    {group.lecturers.map((lecturer, index) => (
                      <Fragment key={index}>
                        <bdi>{lecturer}</bdi>,{" "}
                      </Fragment>
                    ))}
                    {t(language, "groupNumber", { number: group.number })}
                  </span>
                </li>
              ))}
          </ul>
        </Fragment>
      ))}
    </>
  );
}

function Exams({ language, offering }: { language: Language; offering: Offering }): React.JSX.Element {
  const { known, sittings } = offering.exams;
  if (sittings.length === 0) return <p>{t(language, known ? "courseExamsNone" : "courseExamsUnknown")}</p>;
  return (
    <>
      {isYearLong(offering) && <p className="mb-1.5 text-ink-soft">{t(language, "courseExamsYear")}</p>}
      <ul className="list-disc ps-5">
        {[...sittings]
          .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
          .map(({ moed, date, time }, index) => (
            <li key={index} data-course-exam={date}>
              {t(language, "courseExam", {
                moed: moedName(language, moed),
                date: dateSaid(language, date, { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
                time,
              })}
            </li>
          ))}
      </ul>
    </>
  );
}

/** One part of the page for each chosen Program, each named, or what there is to say when that is not known. */
function InPrograms({
  language,
  tokenHeld,
  known,
  titleOf,
  names,
  children,
}: Pick<ScreenProps, "language" | "tokenHeld"> & {
  known: { kind: "loading" } | CourseKnown;
  titleOf: (program: CourseInProgram) => string;
  names: Names;
  children: (program: ReadProgram) => React.ReactNode;
}): React.JSX.Element {
  if (known.kind === "loading") return <p className="text-ink-soft">{t(language, "courseProgramsReading")}</p>;
  if (known.kind !== "served") {
    return (
      <p className="note">
        {known.kind === "unauthorized"
          ? unauthorizedSaid(language, tokenHeld)
          : t(language, known.kind === "unreachable" ? "apiUnreachable" : "courseProgramsUnread")}
      </p>
    );
  }
  if (known.programs.length === 0) {
    return (
      <p>
        {t(language, "courseNoProgram")}{" "}
        <InAppLink href={PROGRESS_SCREEN.path} data-progress-link="" className="link-button">
          {t(language, "courseChooseProgram")}
        </InAppLink>
      </p>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4">
      {known.programs.map((program, index) => (
        <div key={index} data-course-program={program.requirementsFile}>
          {program.status !== "read" ? (
            <Unevaluated language={language} program={program} heading="h3" />
          ) : (
            <>
              <h3 className="text-lg font-semibold">{titleOf(program)}</h3>
              {program.countsAs !== undefined && (
                <p data-counts-as={program.countsAs}>
                  {whole(t(language, "courseCountsAs", { course: names.course(program.countsAs) }))}
                </p>
              )}
              {children(program)}
              {program.incomplete === true && (
                <p data-incomplete="" className="mt-1 text-ink-soft">
                  {t(language, "courseProgramIncomplete")}
                </p>
              )}
            </>
          )}
        </div>
      ))}
    </div>
  );
}

type TreeProps = {
  language: Language;
  /** A Course by its name, a link to its page where it has one. */
  course: (courseNumber: string) => React.ReactNode;
};

/** A Prerequisite in words: the lists nested as the file nests them, each saying whether it is all of or any of. */
function PrerequisiteTree({ language, node, course }: TreeProps & { node: Prerequisite }): React.JSX.Element {
  switch (node.kind) {
    case "manual":
      return <span dir="auto">{localized(language, node.text)}</span>;
    case "passed":
      return (
        <>
          {course(node.course)}
          <Terms language={language} minGrade={node.minGrade} allowConcurrent={node.allowConcurrent} />
        </>
      );
    case "set":
      return (
        <details>
          <summary className="cursor-pointer">
            {localized(language, node.name) ?? node.set}
            <Terms language={language} allowConcurrent={node.allowConcurrent} />
          </summary>
          {node.courses.length === 0 ? (
            <p className="ps-5">{t(language, "courseSetUnknown")}</p>
          ) : (
            <Nested title={t(language, "courseAllOf")} items={node.courses.map(course)} />
          )}
        </details>
      );
    default:
      return (
        <Nested
          title={t(language, node.kind === "allOf" ? "courseAllOf" : "courseAnyOf")}
          items={node.of.map((child, index) => (
            <PrerequisiteTree key={index} language={language} node={child} course={course} />
          ))}
        />
      );
  }
}

function Nested({ title, items }: { title: string; items: readonly React.ReactNode[] }): React.JSX.Element {
  const id = useId();
  return (
    <>
      <span id={id} className="text-ink-soft">
        {title}
      </span>
      <ul aria-labelledby={id} className="list-disc space-y-1 ps-5">
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </>
  );
}

/** What a passed Course or set is taken on, beside it. */
function Terms({
  language,
  minGrade,
  allowConcurrent,
}: {
  language: Language;
  minGrade?: number | undefined;
  allowConcurrent?: boolean | undefined;
}): React.JSX.Element {
  return (
    <span className="text-ink-soft">
      {minGrade !== undefined && `, ${t(language, "courseMinGrade", { grade: minGrade })}`}
      {allowConcurrent === true && `, ${t(language, "courseConcurrent")}`}
    </span>
  );
}
