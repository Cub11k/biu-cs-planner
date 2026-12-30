import { ICON } from "../HistoryControls.tsx";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { isolated, localized, type Names } from "./names.ts";
import {
  countedAs,
  creditsOf,
  everyNode,
  STANDINGS,
  standingOf,
  unplacedCourses,
  type Candidate,
  type EvaluatedProgram,
  type EvaluatedRequirement,
  type Standing,
} from "./progress.ts";
import { BUTTON, SELECT, Warnings } from "./said.tsx";

/** What a Program's edits are, absent in a what-if (#289), where nothing edits. */
export type ProgramEdits = {
  disabled: boolean;
  onPin: (courseNumber: string, requirementId: string) => void;
  onUnpin: (courseNumber: string, requirementId: string) => void;
  onTick: (requirementId: string, ticked: boolean) => void;
  /** The Courses a tick rests on, as the whole list (#458). */
  onTickCourses: (requirementId: string, courseNumbers: string[]) => void;
};

const SECTION_STRING = {
  missing: "progressStillToChoose",
  planned: "progressIfPlanHolds",
  done: "progressAllDone",
} as const satisfies Record<Standing, StringKey>;

const STATUS_STRING = {
  planned: "planStatusPlanned",
  registered: "planStatusRegistered",
  passed: "planStatusPassed",
  failed: "planStatusFailed",
  exempt: "planStatusExempt",
  credited: "planStatusCredited",
} as const satisfies Record<Candidate["status"], StringKey>;

/** The bar's two colours: what is done, and what the Plan would add. */
const DONE = "bg-status-passed";
const PLANNED = "bg-[color-mix(in_srgb,var(--status-registered)_75%,var(--paper))]";
const MARK = {
  missing: "border-ink-soft",
  planned: "border-status-registered bg-status-registered",
  done: "border-status-passed bg-status-passed",
} as const satisfies Record<Standing, string>;

/** Beside the words that say the same, so it is hidden from a screen reader. */
const Mark = ({ standing }: { standing: Standing }): React.JSX.Element => (
  <span aria-hidden className={`size-[9px] flex-none rounded-full border-2 ${MARK[standing]}`} />
);

/** Done, then planned, out of what is needed; the words beside it say the same. */
export function Meter({ done, planned, needed, thin = false }: { done: number; planned: number; needed: number; thin?: boolean }) {
  const share = (amount: number): number => (needed <= 0 ? 100 : Math.min(100, (amount / needed) * 100));
  return (
    <span
      data-meter
      aria-hidden
      className={`flex gap-0.5 overflow-hidden rounded-full bg-rule-soft ${thin ? "h-1.5 w-20 flex-none sm:w-30" : "h-3"}`}
    >
      {[
        [DONE, share(done)] as const,
        [PLANNED, share(done + planned) - share(done)] as const,
      ].map(([color, width]) => (width <= 0 ? null : <i key={color} className={color} style={{ width: `${width}%` }} />))}
    </span>
  );
}

/** At the end of a row that opens: down when it is open, and towards the row's end when it is not. */
const OpensMark = (): React.JSX.Element => (
  <svg data-opens {...ICON} className={`${ICON.className} flex-none text-ink-soft group-open:rotate-0 ltr:-rotate-90 rtl:rotate-90`}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);

/** What a Requirement counts in one lens, against what it needs, when it is one that counts. */
function amountOf(evaluation: EvaluatedRequirement["completed"]): { counted: number; needed: number } | undefined {
  if (evaluation.credits !== undefined) return evaluation.credits;
  return evaluation.met === undefined ? undefined : { counted: evaluation.met.count, needed: evaluation.met.needed };
}

/** The numbers of a Requirement: what is counted now, and what the Plan would add to it. */
function numbersSaid(language: Language, { completed, projected }: EvaluatedRequirement): string | undefined {
  const said =
    completed.credits !== undefined
      ? t(language, completed.credits.needed === 1 ? "progressCreditsOfOne" : "progressCredits", completed.credits)
      : completed.met !== undefined
        ? t(language, "progressMet", completed.met)
        : completed.capped !== undefined
          ? t(language, completed.capped.max === 1 ? "progressCappedOne" : "progressCapped", { counted: completed.capped.counted, max: completed.capped.max })
          : undefined;
  const counted = (lens: EvaluatedRequirement["completed"]): number => amountOf(lens)?.counted ?? lens.capped?.counted ?? 0;
  const planned = counted(projected) - counted(completed);
  return said === undefined || planned <= 0 ? said : t(language, "progressMorePlanned", { said, planned });
}

/** Where a Requirement stands, in words: what is left of it, that the Plan covers it, or its numbers. */
function standingSaid(language: Language, node: EvaluatedRequirement): string {
  if (node.kind === "manual") return t(language, node.ticked === true ? "progressManualTicked" : "progressManualOpen");
  const standing = standingOf(node);
  if (standing === "done") return numbersSaid(language, node) ?? t(language, "progressAllDone");
  if (standing === "planned") return t(language, "progressPlannedSaid");
  const amount = amountOf(node.projected);
  const left = amount === undefined ? 0 : amount.needed - amount.counted;
  if (left <= 0) return t(language, "progressStillToChoose");
  const [one, many] =
    node.projected.credits !== undefined
      ? (["progressLeftCreditsOne", "progressLeftCredits"] as const)
      : node.children.every((child) => child.kind === "course")
        ? (["progressLeftCoursesOne", "progressLeftCourses"] as const)
        : (["progressLeftPartsOne", "progressLeftParts"] as const);
  return t(language, left === 1 ? one : many, { left });
}

/** A Program's credits: passed out of what is needed, what the Plan adds and what is left, and the bar. */
export function ProgramCredits({
  language,
  program,
  heading: Heading,
  title,
  mark,
}: {
  language: Language;
  program: EvaluatedProgram;
  heading: "h1" | "h2" | "h3";
  /** The Program's name over its credits, when the line above them does not say whose they are. */
  title?: string | undefined;
  /** What marks it as not the student's real Progress, when it is not. */
  mark?: string | undefined;
}): React.JSX.Element {
  const { done, planned, degree } = creditsOf(program);
  const pool = program.progress.degreePool;
  return (
    <>
      <Heading className={`font-semibold ${CREDITS_SIZE[Heading]}`}>
        {title === undefined && mark === undefined ? null : (
          <span className="block text-base font-normal text-ink-soft">
            {mark === undefined ? null : (
              <span data-what-if-mark className="me-2 rounded-sm border border-dashed border-ink-soft px-1.5 text-sm">
                {mark}
              </span>
            )}
            {title}{" "}
          </span>
        )}
        <span data-credits>
          {degree === undefined
            ? t(language, done === 1 ? "progressDoneNoTotalOne" : "progressDoneNoTotal", { done })
            : t(language, "progressDone", { done, total: degree.needed })}
        </span>
      </Heading>
      <p data-credits-ahead className="mt-1 mb-3.5 text-ink-soft">
        {t(language, planned === 1 ? "progressPlannedMoreOne" : "progressPlannedMore", { planned })}{" "}
        {degree === undefined
          ? t(language, "progressNoTotal")
          : t(language, degree.left === 1 ? "progressLeftMoreOne" : "progressLeftMore", { left: degree.left })}
        {pool === undefined ? null : (
          <span data-credits-pool>
            {" "}
            {t(language, "progressCreditsPool", { pool: isolated(localized(language, pool.name) ?? pool.id) })}
          </span>
        )}
      </p>
      {degree === undefined ? null : (
        <div data-credits-bar>
          <Meter done={done} planned={planned} needed={degree.needed} />
        </div>
      )}
    </>
  );
}
const CREDITS_SIZE = { h1: "text-[28px]", h2: "text-[22px]", h3: "text-lg" } as const;

/**
 * The Courses a ticked Manual Requirement rests on. None unless it is ticked now: a reissued file can
 * keep the id for a Requirement that is not manual.
 */
const tickCoursesOf = (program: EvaluatedProgram, node: EvaluatedRequirement): string[] =>
  (node.ticked === true && program.tickCourses.find((tick) => tick.requirementId === node.id)?.courseNumbers) || [];

/** Where a top-level Requirement stands, in the words its row has. */
function rowSaid(language: Language, program: EvaluatedProgram, node: EvaluatedRequirement): string {
  const named = tickCoursesOf(program, node);
  return named.length === 0
    ? standingSaid(language, node)
    : t(language, "progressManualTickedWith", { courses: named.join(t(language, "progressListSeparator")) });
}

/** What a top-level Requirement's row shows while it is shut: its name, where it stands, and its bar when it counts. */
function RequirementFace({ language, program, node, names }: { language: Language; program: EvaluatedProgram; node: EvaluatedRequirement; names: Names }): React.JSX.Element {
  const amount = amountOf(node.completed);
  return (
    <>
      <span className="min-w-0 flex-1">
        <span data-requirement-title className="block font-semibold">
          {whole(names.requirement(node.id, program.requirementsFile))}
        </span>
        <span data-standing-said className="block text-sm text-ink-soft">
          {whole(rowSaid(language, program, node))}
        </span>
      </span>
      {amount === undefined ? null : (
        <Meter
          thin
          done={amount.counted}
          planned={(amountOf(node.projected)?.counted ?? 0) - amount.counted}
          needed={amount.needed}
        />
      )}
    </>
  );
}

const requirementAttributes = (node: EvaluatedRequirement) => ({ "data-requirement": node.id, "data-standing": standingOf(node) });
type RequirementRowProps = React.ComponentProps<typeof RequirementFace>;

/** A top-level Requirement's row where there is nothing to open: it has nothing inside, or it is only looked at (#488). */
export function RequirementRow(props: RequirementRowProps): React.JSX.Element {
  return (
    <div {...requirementAttributes(props.node)} className="flex items-center gap-3 px-3.5 py-3">
      <RequirementFace {...props} />
    </div>
  );
}

/** A Program's top-level Requirements that stand alike, or its Courses that count toward none. */
export function ProgramSection({
  which,
  heading: Heading,
  title,
  children,
}: {
  which: string;
  heading: "h2" | "h3" | "h4";
  title: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section data-section={which} className="mt-6">
      <Heading className="mb-2 font-semibold">{title}</Heading>
      <div className="divide-y divide-rule-soft overflow-hidden rounded-lg border border-rule bg-paper">{children}</div>
    </section>
  );
}

/**
 * One Program (#288, #483): its credits, then its top-level Requirements by where they stand — still
 * to choose, met if the Plan holds, done — each opening to what is inside it in the file's order, and
 * last the Courses that count toward none. A Course has its Pin where it is listed.
 *
 * There is a bar only when the file gives the degree's total: without one there is nothing for it to
 * be a part of, so the credits are said in words.
 */
export function ProgramView({
  language,
  program,
  others,
  names,
  heading: Heading,
  title,
  mark,
  edits,
  opened,
  onOpened,
  children,
}: {
  language: Language;
  program: EvaluatedProgram;
  /** The student's other Programs, evaluated: a Course one of them could take can be pinned here. */
  others: readonly EvaluatedProgram[];
  names: Names;
  /** One Program is the screen's subject; two are two sections of it. */
  heading: "h1" | "h2";
  /** The Program's name over its credits, when the line above them does not say whose they are. */
  title?: string | undefined;
  /** What marks it as not the student's real Progress, when it is not. */
  mark?: string;
  edits?: ProgramEdits;
  /** The rows open, by Requirement id, kept by the screen so a what-if looked at closes none. */
  opened: ReadonlySet<string>;
  onOpened: (id: string, open: boolean) => void;
  /** Drawn under the credits. */
  children?: React.ReactNode;
}): React.JSX.Element {
  const file = program.requirementsFile;
  const completed = new Set(everyNode(program.progress.requirements).flatMap((node) => node.completed.courses));
  const Sub = Heading === "h1" ? "h2" : "h3";
  const isPinned = (course: string): boolean =>
    program.candidates.some(
      (candidate) => countedAs(candidate) === course && program.pins.some((pin) => pin.courseNumber === candidate.courseNumber),
    );
  const unplaced = unplacedCourses(program);
  const statusOf = (course: string): Candidate["status"] =>
    program.candidates.find((candidate) => countedAs(candidate) === course)!.status;
  const nameOf = (node: EvaluatedRequirement): string => names.requirement(node.id, file);

  /** One Course in a list, with its Pin and where it stands, when that is known. */
  const courseLine = (course: string, said?: string, standing?: Standing): React.JSX.Element => (
    <>
      {standing === undefined ? null : <Mark standing={standing} />}
      <span className="min-w-0 flex-1">{whole(names.course(course))}</span>
      {edits === undefined ? (
        isPinned(course) && <span className="text-sm text-ink-soft">{t(language, "progressPinned")}</span>
      ) : (
        <PinSelect language={language} program={program} others={others} course={course} names={names} edits={edits} loose={standing === undefined} />
      )}
      {said === undefined ? null : <span className="text-sm text-ink-soft">{said}</span>}
    </>
  );

  /** The Courses counting toward one leaf. The lenses can place one Course differently, which is said. */
  const coursesOf = (node: EvaluatedRequirement) =>
    [...new Set([...node.completed.courses, ...node.projected.courses])].map((course) => {
      const now = node.completed.courses.includes(course);
      const later = node.projected.courses.includes(course);
      const key = now
        ? later
          ? "progressCourseDone"
          : "progressCourseHereNow"
        : completed.has(course)
          ? "progressCourseHereLater"
          : "progressCoursePlanned";
      return { course, said: t(language, key), standing: now ? ("done" as const) : ("planned" as const) };
    });

  /** The Courses a tick rests on (#458), which the student only notes: they count nothing here. */
  const tickCourses = (node: EvaluatedRequirement): React.JSX.Element => {
    const named = tickCoursesOf(program, node);
    const offered = program.candidates.map(({ courseNumber }) => courseNumber).filter((course) => !named.includes(course));
    return (
      <>
        {named.length === 0 ? null : (
          <ul>
            {named.map((course) => (
              <li key={course} data-tick-course={course} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 py-1.5">
                <span className="min-w-0 flex-1">{whole(names.course(course))}</span>
                {edits === undefined ? null : (
                  <button
                    type="button"
                    data-focus={`untick-course ${file} ${node.id} ${course}`}
                    aria-label={t(language, "progressTickCourseRemove", { course: names.course(course), requirement: nameOf(node) })}
                    disabled={edits.disabled}
                    onClick={() => edits.onTickCourses(node.id, named.filter((one) => one !== course))}
                    className={`${BUTTON} text-sm`}
                  >
                    {t(language, "progressRemoveProgram")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {edits === undefined || offered.length === 0 ? null : (
          <select
            data-tick-course-add={node.id}
            data-focus={`tick-course ${file} ${node.id}`}
            aria-label={`${nameOf(node)}: ${t(language, "progressTickCourse")}`}
            value=""
            disabled={edits.disabled}
            onChange={(event) => edits.onTickCourses(node.id, [...named, event.target.value])}
            className={`${SELECT} text-sm`}
          >
            <option value="">{t(language, "progressTickCourse")}</option>
            {offered.map((course) => (
              <option key={course} value={course}>
                {names.course(course)}
              </option>
            ))}
          </select>
        )}
      </>
    );
  };

  const inside = (node: EvaluatedRequirement): React.JSX.Element => {
    const listed = coursesOf(node);
    return (
      <>
        {node.kind === "manual" ? (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-1.5">
              <span className="text-ink-soft">{localized(language, node.text)}</span>
              {edits === undefined ? null : (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    data-tick={node.id}
                    data-focus={`tick ${file} ${node.id}`}
                    checked={node.ticked === true}
                    disabled={edits.disabled}
                    onChange={(event) => edits.onTick(node.id, event.target.checked)}
                  />
                  {t(language, "progressTicked")}
                </label>
              )}
            </div>
            {node.ticked === true ? tickCourses(node) : null}
          </>
        ) : node.children.length > 0 ? (
          <ul>{node.children.map(child)}</ul>
        ) : listed.length > 0 ? (
          <ul>
            {listed.map(({ course, said, standing }) => (
              <li key={course} data-course={course} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 py-1.5">
                {courseLine(course, said, standing)}
              </li>
            ))}
          </ul>
        ) : standingOf(node) === "done" ? null : (
          <p className="py-1.5 text-sm text-ink-soft">{t(language, "progressNoCourses")}</p>
        )}
      </>
    );
  };

  /** A Requirement inside another, always shown whole: the file's order is the one it is read in. */
  const child = (node: EvaluatedRequirement): React.JSX.Element => {
    const standing = standingOf(node);
    const [only, ...more] = coursesOf(node);
    // one titled by the Course counting toward it is that Course's line, rather than its name twice
    const itself = node.kind === "course" && only !== undefined && more.length === 0 && names.course(only.course) === nameOf(node);
    return (
      <li key={node.id} data-requirement={node.id} data-standing={standing} className="py-1.5">
        {itself ? (
          <div data-course={only.course} className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {courseLine(only.course, only.said, only.standing)}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <Mark standing={standing} />
              <span data-requirement-title className="min-w-0 flex-1">
                {whole(nameOf(node))}
              </span>
              <span className="text-sm text-ink-soft">{standingSaid(language, node)}</span>
            </div>
            {node.kind === "manual" || node.children.length > 0 || only !== undefined ? <div className="ps-5">{inside(node)}</div> : null}
          </>
        )}
      </li>
    );
  };

  /** A row that opens. Kept by id, so one an edit moves to another section stays as it was. */
  const row = (id: string, summary: React.ReactNode, body: () => React.ReactNode, attributes: object = {}): React.JSX.Element => (
    <details
      key={id}
      {...attributes}
      className="group"
      open={opened.has(id)}
      onToggle={(event) => {
        onOpened(id, event.currentTarget.open);
      }}
    >
      <summary
        data-focus={`open ${file} ${id}`}
        className="flex cursor-pointer list-none items-center gap-3 px-3.5 py-3 hover:bg-hint [&::-webkit-details-marker]:hidden"
      >
        {summary}
        <OpensMark />
      </summary>
      <div className="px-3.5 pb-3.5">{body()}</div>
    </details>
  );

  const requirement = (node: EvaluatedRequirement): React.JSX.Element => {
    const numbers = numbersSaid(language, node);
    const face = { language, program, node, names };
    // a limit, or a quota of nothing, has nothing inside to open to
    if (node.kind !== "manual" && node.children.length === 0 && standingOf(node) === "done" && coursesOf(node).length === 0) {
      return <RequirementRow key={node.id} {...face} />;
    }
    return row(
      node.id,
      <RequirementFace {...face} />,
      () => (
        <>
          {numbers === undefined || numbers === rowSaid(language, program, node) ? null : (
            <p data-numbers className="pb-1 text-sm text-ink-soft">
              {numbers}
            </p>
          )}
          {inside(node)}
        </>
      ),
      requirementAttributes(node),
    );
  };

  const section = (key: string, title: StringKey, rows: React.ReactNode): React.JSX.Element => (
    <ProgramSection key={key} which={key} heading={Sub} title={t(language, title)}>
      {rows}
    </ProgramSection>
  );

  return (
    <section data-program={file} className={Heading === "h2" ? "mt-7" : ""}>
      <ProgramCredits language={language} program={program} heading={Heading} title={title} mark={mark} />
      {children}
      <Warnings language={language} warnings={program.progress.warnings} names={names} about={file} />

      {STANDINGS.map((standing) => {
        const nodes = program.progress.requirements.filter((node) => standingOf(node) === standing);
        return nodes.length === 0 ? null : section(standing, SECTION_STRING[standing], nodes.map(requirement));
      })}
      {unplaced.length === 0
        ? null
        : section(
            "nowhere",
            "progressNowhere",
            // no Requirement has this id: an id is some text, and never empty
            row(
              "",
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  {t(language, unplaced.length === 1 ? "progressCoursesOne" : "progressCoursesMany", { count: unplaced.length })}
                </span>
                <span className="block text-sm text-ink-soft">{t(language, "progressNowhereNote")}</span>
              </span>,
              () => (
                <ul>
                  {unplaced.map((course) => (
                    <li key={course} data-course={course} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 py-1.5">
                      {courseLine(course, t(language, STATUS_STRING[statusOf(course)]))}
                    </li>
                  ))}
                </ul>
              ),
            ),
          )}
    </section>
  );
}

/**
 * Where a Course counts, as the student's choice (GLOSSARY "Pin"): every Requirement the engine says
 * it can count toward, and "Decided for you", which is the Pin taken away.
 *
 * Offered where it decides something: the Course could count elsewhere, here or in the student's other
 * Program, or it counts nowhere now, or it is pinned already.
 */
function PinSelect({
  language,
  program,
  others,
  course,
  names,
  edits,
  loose,
}: {
  language: Language;
  program: EvaluatedProgram;
  others: readonly EvaluatedProgram[];
  /** The number it is counted under. */
  course: string;
  names: Names;
  edits: ProgramEdits;
  /** It counts toward no Requirement now. */
  loose: boolean;
}): React.JSX.Element | null {
  // a renumbered Course can have Attempts under both its numbers, and its Pin is on one of them
  const candidates = program.candidates.filter((candidate) => countedAs(candidate) === course);
  const numbers = candidates.map((candidate) => candidate.courseNumber);
  const pin = program.pins.find((held) => numbers.includes(held.courseNumber));
  const number = pin?.courseNumber ?? numbers[0];
  const accepting = candidates[0]?.requirementIds ?? [];
  const contested = others.some((other) =>
    other.candidates.some((candidate) => numbers.includes(candidate.courseNumber) && candidate.requirementIds.length > 0),
  );
  if (number === undefined) return null;
  if (pin === undefined && (accepting.length === 0 || (accepting.length === 1 && !loose && !contested))) return null;
  // a Pin the Requirement cannot take is still held, so it is still what the select says
  const offered = pin === undefined || accepting.includes(pin.requirementId) ? accepting : [...accepting, pin.requirementId];
  return (
    <select
      data-pin-course={number}
      data-pinned={pin === undefined ? undefined : "true"}
      data-focus={`pin ${program.requirementsFile} ${course}`}
      aria-label={`${t(language, "progressPinTo")}: ${names.course(course)}`}
      value={pin?.requirementId ?? ""}
      disabled={edits.disabled}
      onChange={(event) => {
        if (event.target.value !== "") edits.onPin(number, event.target.value);
        else if (pin !== undefined) edits.onUnpin(number, pin.requirementId);
      }}
      className={`${SELECT} text-sm max-sm:order-last max-sm:w-full sm:max-w-52`}
    >
      <option value="">{t(language, "progressSolverDecides")}</option>
      {offered.map((id) => (
        <option key={id} value={id}>
          {names.requirement(id, program.requirementsFile)}
        </option>
      ))}
    </select>
  );
}
