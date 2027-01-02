import { Fragment, useId, useImperativeHandle, useRef, useState } from "react";
import { api } from "../api.ts";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { academicYearOf } from "../timetable/calendar.ts";
import {
  crawlsIn,
  fetchRequirements,
  importCatalog,
  importPublished,
  importRequirements,
  previewCatalog,
  previewPublished,
  readJsonFile,
  requirementsName,
  statedYear,
  takenBy,
  type CatalogChanges,
  type CatalogImport as CatalogAnswer,
  type Held,
  type JsonFile,
  type ListedRequirements,
} from "./imports.ts";
import { InAppLink } from "../InAppLink.tsx";
import { timetableUrl } from "../timetable/variantUrl.ts";
import { SEMESTER_STRING } from "../timetable/SemesterMenu.tsx";
import { changesCounted, courseChanges, importSaid, importWarningsSaid, nameSaid, programSaid, yearSaid, type CrawlFile, type Imported } from "./importSaid.ts";

/**
 * The Workspace screen's Catalogs and Requirements Files: what the Workspace holds, and a file from
 * the student's computer imported into it (#460, #461). The API is sent a file's content and a year
 * or a name, never a path.
 */

type ImportProps = {
  language: Language;
  /** The folder is known not to be a Workspace, which is why Import is off. */
  notReady: boolean;
  /** No import may be sent now: the folder is not known to be a Workspace, or an act is in flight. */
  disabled: boolean;
  /** Runs one import: the screen holds every act off until it answers, and says how it came out. */
  onImport: (work: () => Promise<Imported | undefined>) => void;
  /** The last import, or the last refused preview of one, when it was of this kind. */
  imported: Imported | undefined;
};

/** A file of the data source, fetched and not yet imported (#539). */
export type Fetched = {
  name: string;
  content: unknown;
  /** Told once it is imported. */
  onImported: () => void;
};

/** What a kind of import takes from the data source, through the import a chosen file goes through. */
export type TakesFetched<More = unknown> = { take: (fetched: Fetched & More) => void };

/** The files chosen, and what was read of each; or the one Catalog fetched from the data source. */
type Chosen = { files: { name: string }[]; reads: JsonFile[]; fetched?: Fetched };

/** What there is to import in what was chosen, or why there is nothing. */
const contentOf = ({ reads, fetched }: Chosen): ReturnType<typeof crawlsIn> =>
  fetched === undefined ? crawlsIn(reads) : { published: fetched.content };

const crawlFiles = ({ files, reads }: Chosen): CrawlFile[] =>
  files.map(({ name }, at) => {
    const read = reads[at];
    return { name, year: read?.ok ? statedYear(read.value) : undefined };
  });

/** How many Academic Years back a Catalog may be imported for, besides those held or stated. */
const YEARS_BACK = 5;

export function CatalogImport({
  ref,
  language,
  notReady,
  disabled,
  onImport,
  imported,
  onPreview,
  held,
  today,
}: ImportProps & {
  ref?: React.Ref<TakesFetched<{ academicYear: number }>>;
  /** Runs one preview, and says the refusal it answers with, if any. */
  onPreview: ImportProps["onImport"];
  held: Held<number> | undefined;
  today: Date;
}): React.JSX.Element {
  const now = academicYearOf(today);
  /** The year the chosen files state, and the one the student picked over it. */
  const [stated, setStated] = useState<number | undefined>(undefined);
  const [picked, setPicked] = useState<number | undefined>(undefined);
  const year = picked ?? stated ?? now;
  /** `picked` as it is now, for a file whose reading began before the student picked a year. */
  const pickedNow = useRef<number | undefined>(undefined);
  const pick = (academicYear: number | undefined): void => {
    pickedNow.current = academicYear;
    setPicked(academicYear);
  };
  const [chosen, setChosen] = useState<Chosen>({ files: [], reads: [] });
  /** What the import would leave, with the very content and year a confirmation sends (#478). */
  const [preview, setPreview] = useState<{ imports: () => Promise<CatalogAnswer>; academicYear: number; said: Imported } | undefined>(undefined);
  const [previewing, setPreviewing] = useState(false);
  /** Counts the previews asked for, so the answer to one that was overtaken is dropped. */
  const asked = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const years = new Set(Array.from({ length: YEARS_BACK + 2 }, (_, back) => now + 1 - back));
  years.add(year);
  const yearId = useId();

  const noticed = preview === undefined ? 0 : importWarningsSaid(language, preview.said).length;

  const changes = preview?.said.answer.kind === "previewed" ? preview.said.answer.changes : undefined;

  const forget = (): void => {
    asked.current += 1;
    setPreviewing(false);
    setPreview(undefined);
  };

  const look = (choice: Chosen, academicYear: number): void => {
    forget();
    const mine = asked.current;
    setPreviewing(true);
    onPreview(async () => {
      const found = contentOf(choice);
      const answer =
        "refused" in found
          ? found.refused
          : "published" in found
            ? await previewPublished(api, academicYear, found.published)
            : await previewCatalog(api, academicYear, found.crawls);
      if (asked.current !== mine) return undefined;
      setPreviewing(false);
      const said: Imported = { of: "catalog-preview", academicYear, files: crawlFiles(choice), answer };
      if ("refused" in found || answer.kind !== "previewed") return said;
      const imports = (): Promise<CatalogAnswer> =>
        "published" in found ? importPublished(api, academicYear, found.published) : importCatalog(api, academicYear, found.crawls);
      setPreview({ imports, academicYear, said });
      return undefined;
    });
  };

  const clear = (): void => {
    forget();
    setChosen({ files: [], reads: [] });
    setStated(undefined);
    pick(undefined);
  };

  const take = (choice: Chosen, itsYear: number | undefined): void => {
    setStated(itsYear);
    // a file that says its year outranks a year picked before it was chosen
    if (itsYear !== undefined) pick(undefined);
    setChosen(choice);
    if (choice.files.length === 0) forget();
    else look(choice, itsYear ?? pickedNow.current ?? now);
  };

  useImperativeHandle(ref, () => ({
    take: ({ academicYear, ...fetched }) => {
      heading.current?.focus();
      take({ files: [{ name: fetched.name }], reads: [], fetched }, academicYear);
    },
  }));

  const submit = (): void => {
    // the button is about to go off, so the focus goes where the news will be
    heading.current?.focus();
    if (preview === undefined) {
      // the last preview was refused, and what refused it may have been put right
      look(chosen, year);
      return;
    }
    const { imports, academicYear } = preview;
    const files = crawlFiles(chosen);
    onImport(async () => {
      const answer = await imports();
      if (answer.kind === "imported") {
        chosen.fetched?.onImported();
        clear();
      }
      // it may have been written, or the Catalog may not be what was previewed: the next press looks again
      else forget();
      return { of: "catalog", academicYear, files, answer };
    });
  };

  return (
    <ImportSection
      name="catalogs"
      language={language}
      heading="workspaceCatalogs"
      about="workspaceCatalogsAbout"
      headingRef={heading}
      imported={imported}
    >
      <HeldList
        language={language}
        held={held}
        none="workspaceCatalogsNone"
        unlisted="workspaceCatalogsUnlisted"
        keyOf={(academicYear) => String(academicYear)}
        newestFirst
      >
        {(academicYear) => whole(yearSaid(language, academicYear))}
      </HeldList>
      <ImportForm
        language={language}
        notReady={notReady}
        disabled={disabled}
        choose="workspaceCatalogChoose"
        submit="workspaceCatalogImport"
        files={chosen.files}
        multiple
        waiting={previewing}
        onChoose={(files, reads) => {
          take({ files, reads }, crawlFiles({ files, reads }).find((file) => file.year !== undefined)?.year);
        }}
        onSubmit={submit}
        beside={
          preview === undefined ? null : (
            <button
              type="button"
              data-import-decline
              disabled={disabled}
              onClick={() => {
                clear();
                heading.current?.focus();
              }}
              className="rounded-lg border border-rule bg-paper px-3 py-1.5 enabled:hover:bg-hint disabled:opacity-40"
            >
              {t(language, "workspaceCatalogDecline")}
            </button>
          )
        }
      >
        <label htmlFor={yearId}>{t(language, "workspaceCatalogYear")}</label>
        <select
          id={yearId}
          data-import-year
          value={year}
          // a finished Catalog is of the one year it says
          disabled={disabled || "published" in contentOf(chosen)}
          onChange={(event) => {
            const academicYear = Number(event.target.value);
            pick(academicYear);
            if (chosen.files.length > 0) look(chosen, academicYear);
          }}
          className="rounded-lg border border-rule bg-paper px-2.5 py-1.5 disabled:opacity-50"
        >
          {[...years]
            .sort((a, b) => b - a)
            .map((each) => (
              <option key={each} value={each}>
                {yearSaid(language, each)}
              </option>
            ))}
        </select>
        {/* in the accessibility tree before it has anything to say, so a screen reader hears it arrive */}
        <p aria-live="polite" className={preview === undefined ? "sr-only" : "basis-full rounded-lg bg-hint px-3 py-2"}>
          {preview === undefined ? null : (
            <>
              <span data-import-preview>{whole(importSaid(language, preview.said, true))}</span>
              {changes === undefined ? null : <span data-import-changed> {changesCounted(language, changes)}</span>}
              {noticed === 0 ? null : (
                <span className="sr-only"> {t(language, "workspaceCatalogPreviewWarnings", { count: noticed })}</span>
              )}
            </>
          )}
        </p>
        {preview === undefined ? null : (
          <div className="basis-full empty:hidden">
            {changes === undefined || changes.length === 0 ? null : <ChangedCourses language={language} changes={changes} />}
            <ImportWarnings language={language} heading="workspaceCatalogPreviewWarnings" imported={preview.said} />
          </div>
        )}
      </ImportForm>
    </ImportSection>
  );
}

/**
 * The Variants that hold a Pick which has moved or is gone by the Catalog as it is now (#586), each a link
 * to it, or that it could not be told. Part of an import's answer, and nothing when there is none.
 */
export function ChangedVariants({ language, imported }: { language: Language; imported: Imported }): React.JSX.Element | null {
  if (imported.of !== "catalog" || imported.answer.kind !== "imported") return null;
  const { academicYear, answer } = imported;
  const { changedVariants } = answer;
  if (changedVariants === null) return <span data-changed-variants="unknown">{t(language, "importPicksUnread")}</span>;
  if (changedVariants === undefined || changedVariants.length === 0) return null;
  return (
    <span data-changed-variants={changedVariants.length}>
      {t(language, "importPicksChanged")}{" "}
      {changedVariants.map(({ semester, name, position, moved, gone }, index) => (
        <Fragment key={`${semester} ${position}`}>
          {index > 0 && t(language, "workspaceListSeparator")}
          <InAppLink href={timetableUrl({ academicYear, semester }, "week", { name, position })} className="link-button">
            {t(language, "importVariant", { semester: t(language, SEMESTER_STRING[semester]), name: nameSaid(name) })}
          </InAppLink>{" "}
          (
          {[...(moved ? [t(language, "importPicksMoved")] : []), ...(gone ? [t(language, "variantGone")] : [])].join(
            t(language, "workspaceListSeparator"),
          )}
          )
        </Fragment>
      ))}
    </span>
  );
}

export function RequirementsImport({
  ref,
  language,
  notReady,
  disabled,
  onImport,
  imported,
  held,
}: ImportProps & { ref?: React.Ref<TakesFetched>; held: Held<ListedRequirements> | undefined }): React.JSX.Element {
  const [file, setFile] = useState<File | undefined>(undefined);
  /** The import that waits for the student's word, because it would replace the file named `taken`. */
  const [asking, setAsking] = useState<{ content: unknown; taken: string; onImported?: (() => void) | undefined } | undefined>(undefined);
  const submit = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const imports = async (name: string, content: unknown, onImported?: () => void): Promise<Imported> => {
    const answer = await importRequirements(api, name, content);
    if (answer.kind === "imported") {
      setFile(undefined);
      onImported?.();
    }
    return { of: "requirements", name, answer };
  };

  const send = (name: string, reading: () => JsonFile | Promise<JsonFile>, onImported?: () => void): void => {
    setAsking(undefined);
    onImport(async () => {
      const refused = (reason: "not-listed" | "body-not-json" | "file-not-readable"): Imported => ({
        of: "requirements",
        name,
        answer: { kind: "refused", reason, warnings: [] },
      });
      const read = await reading();
      if (!read.ok) return refused(read.reason);
      // listed at the press and not off the screen: a file dropped in since is one to ask about too
      const listed = await fetchRequirements(api);
      if (listed.kind === "unauthorized") return { of: "requirements", name, answer: listed };
      if (listed.kind !== "served") return refused("not-listed");
      const taken = takenBy(name, listed.held);
      if (taken === undefined) return imports(name, read.value, onImported);
      setAsking({ content: read.value, taken, onImported });
      return undefined;
    });
  };

  const keep = (): void => {
    setAsking(undefined);
    // with no file chosen Import is off, and cannot take the focus
    (file === undefined ? heading : submit).current?.focus();
  };

  useImperativeHandle(ref, () => ({
    take: ({ name, content, onImported }) => {
      // what was chosen before is not what is being imported now
      setFile(undefined);
      heading.current?.focus();
      send(name, () => ({ ok: true, value: content }), onImported);
    },
  }));

  return (
    <ImportSection
      name="requirements"
      language={language}
      heading="workspaceRequirements"
      about="workspaceRequirementsAbout"
      headingRef={heading}
      imported={imported}
    >
      <HeldList
        language={language}
        held={held}
        none="workspaceRequirementsNone"
        unlisted="workspaceRequirementsUnlisted"
        keyOf={(entry) => entry.name}
      >
        {(entry) =>
          entry.status === "read" ? (
            <>
              {programSaid(language, entry.program)} <bdi className="text-ink-soft">{entry.name}</bdi>
            </>
          ) : (
            <>
              <bdi>{entry.name}</bdi>{" "}
              <span className="text-ink-soft">{t(language, "workspaceRequirementsUnread")}</span>
            </>
          )
        }
      </HeldList>
      <ImportForm
        language={language}
        notReady={notReady}
        disabled={disabled}
        choose="workspaceRequirementsChoose"
        submit="workspaceRequirementsImport"
        submitRef={submit}
        files={file === undefined ? [] : [file]}
        onChoose={([chosen]) => {
          setAsking(undefined);
          setFile(chosen);
        }}
        onSubmit={() => {
          if (file !== undefined) send(requirementsName(file.name), () => readJsonFile(file));
        }}
      />
      {asking === undefined ? null : (
        <ReplaceQuestion
          language={language}
          taken={asking.taken}
          disabled={disabled}
          onReplace={() => {
            setAsking(undefined);
            // the button pressed is gone and Import is off, so the focus goes where the news will be
            heading.current?.focus();
            // under the name it has there, so one file is replaced and not a second one made beside it
            onImport(() => imports(asking.taken, asking.content, asking.onImported));
          }}
          onKeep={keep}
        />
      )}
    </ImportSection>
  );
}

/** One kind of import: what it is for, and under it the Warnings the last one raised. */
function ImportSection({
  name,
  language,
  heading,
  about,
  headingRef,
  imported,
  children,
}: {
  name: string;
  language: Language;
  heading: StringKey;
  about: StringKey;
  /** For a caller that moves the focus to the heading. */
  headingRef?: React.Ref<HTMLHeadingElement>;
  imported: Imported | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  const headingId = useId();
  return (
    <section data-import={name} aria-labelledby={headingId} className="mt-6">
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="font-semibold">
        {t(language, heading)}
      </h2>
      <p className="mb-2 text-sm text-ink-soft">{t(language, about)}</p>
      {children}
      {imported === undefined ? null : (
        <ImportWarnings language={language} heading="workspaceImportWarnings" imported={imported} />
      )}
    </section>
  );
}

/** How many changed Courses are listed before the rest is folded away. */
const CHANGED_IN_FULL = 10;

/** The Groups an import would add, remove and move, by Course (#496). */
function ChangedCourses({ language, changes }: { language: Language; changes: CatalogChanges }): React.JSX.Element {
  const headingId = useId();
  const courses = courseChanges(language, changes);
  const listed = (some: typeof courses): React.JSX.Element => (
    <ul className="space-y-1.5">
      {some.map(({ courseNumber, name, groups }) => (
        <li key={courseNumber} data-changed-course={courseNumber}>
          <bdi>{whole(courseNumber)}</bdi> <bdi>{name}</bdi>
          <ul className="list-disc ps-5 text-ink-soft">
            {groups.map((said, index) => (
              <li key={index}>{whole(said)}</li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
  const rest = courses.slice(CHANGED_IN_FULL);
  return (
    <div className="mt-3">
      <h3 id={headingId} className="font-semibold">
        {t(language, "importChangesHeading", { count: courses.length })}
      </h3>
      {/* scrolls as the Warnings do, so Import stays near however much changes */}
      <div data-import-changes role="group" aria-labelledby={headingId} tabIndex={0} className="mt-1 max-h-96 overflow-auto">
        {listed(courses.slice(0, CHANGED_IN_FULL))}
        {rest.length === 0 ? null : (
          <details className="mt-1.5">
            <summary className="cursor-pointer">{t(language, "importChangesRest", { count: rest.length })}</summary>
            {listed(rest)}
          </details>
        )}
      </div>
    </div>
  );
}

/** Each Warning an import or its preview raised, and nothing when it raised none. */
function ImportWarnings({
  language,
  heading,
  imported,
}: {
  language: Language;
  heading: StringKey;
  imported: Imported;
}): React.JSX.Element | null {
  const warningsId = useId();
  const warnings = importWarningsSaid(language, imported);
  if (warnings.length === 0) return null;
  return (
    <div className="mt-3 text-ink-soft">
      <h3 id={warningsId} className="font-semibold">
        {t(language, heading, { count: warnings.length })}
      </h3>
      {/* a crawl can raise one per Group, so the list scrolls, and from the keyboard too */}
      <ul
        data-import-warnings
        aria-labelledby={warningsId}
        tabIndex={0}
        className="mt-1 max-h-60 list-disc space-y-1 overflow-auto ps-5"
      >
        {warnings.map((said, index) => (
          <li key={index}>{whole(said)}</li>
        ))}
      </ul>
    </div>
  );
}

/** What the Workspace holds of one kind. A list that never arrived is the screen's notice to say. */
function HeldList<T>({
  language,
  held,
  none,
  unlisted,
  keyOf,
  newestFirst = false,
  children,
}: {
  language: Language;
  held: Held<T> | undefined;
  none: StringKey;
  unlisted: StringKey;
  keyOf: (one: T) => string;
  newestFirst?: boolean;
  children: (one: T) => React.ReactNode;
}): React.JSX.Element | null {
  if (held === undefined || held.kind === "unauthorized" || held.kind === "unreachable") return null;
  if (held.kind !== "served") return <p className="text-ink-soft">{t(language, unlisted)}</p>;
  if (held.held.length === 0) return <p className="text-ink-soft">{t(language, none)}</p>;
  return (
    <ul data-held className="divide-y divide-rule-soft rounded-lg border border-rule bg-paper">
      {(newestFirst ? held.held.toReversed() : held.held).map((one) => (
        <li key={keyOf(one)} data-held-one={keyOf(one)} className="px-3 py-2.5">
          {children(one)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Choosing a file, or several, and importing. The browser's own file control speaks the browser's language
 * and not the page's, so it is kept for the keyboard and the screen reader and drawn as its label.
 */
function ImportForm({
  language,
  notReady,
  disabled,
  choose,
  submit,
  submitRef,
  files,
  multiple = false,
  waiting = false,
  onChoose,
  onSubmit,
  beside,
  children,
}: {
  language: Language;
  notReady: boolean;
  disabled: boolean;
  choose: StringKey;
  submit: StringKey;
  submitRef?: React.Ref<HTMLButtonElement>;
  files: { name: string }[];
  multiple?: boolean;
  /** What was chosen is still being looked at, which is why Import is off. */
  waiting?: boolean;
  /** Heard twice for one choice: with nothing as it is made, and with the files once they are read. */
  onChoose: (files: File[], reads: JsonFile[]) => void;
  onSubmit: () => void;
  /** What stands after the submit button. */
  beside?: React.ReactNode;
  children?: React.ReactNode;
}): React.JSX.Element {
  const fileId = useId();
  const offId = useId();
  /** The last choice made: the content of one made before it, read late, is dropped. */
  const latest = useRef<File[]>([]);
  return (
    <form
      className="mt-3 flex flex-wrap items-center gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (files.length > 0 && !disabled && !waiting) onSubmit();
      }}
    >
      <label className="relative cursor-pointer rounded-lg border border-rule bg-paper px-3 py-1.5 has-[:disabled]:cursor-default has-[:disabled]:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
        {t(language, choose)}
        <input
          type="file"
          multiple={multiple}
          accept=".json,application/json"
          disabled={disabled}
          aria-describedby={notReady ? `${fileId} ${offId}` : fileId}
          onChange={(event) => {
            const chosen = [...(event.target.files ?? [])];
            // cleared, so choosing the same file again after correcting it is heard
            event.target.value = "";
            if (chosen.length === 0) return;
            latest.current = chosen;
            // what was chosen before is not what Import would mean now
            onChoose([], []);
            void Promise.all(chosen.map(readJsonFile)).then((reads) => {
              if (latest.current === chosen) onChoose(chosen, reads);
            });
          }}
          className="sr-only"
        />
      </label>
      <span id={fileId} data-chosen-file className="text-ink-soft">
        {files.length === 0
          ? t(language, "workspaceNoFile")
          : files.map((file, at) => (
              <Fragment key={at}>
                {at === 0 ? null : t(language, "workspaceListSeparator")}
                <bdi>{file.name}</bdi>
              </Fragment>
            ))}
      </span>
      {children}
      <button
        ref={submitRef}
        type="submit"
        data-import-submit
        disabled={disabled || waiting || files.length === 0}
        aria-describedby={notReady ? offId : undefined}
        className="rounded-lg border border-rule bg-paper px-3 py-1.5 enabled:hover:bg-hint disabled:opacity-40"
      >
        {t(language, submit)}
      </button>
      {beside}
      {notReady ? (
        <p id={offId} data-import-off className="basis-full text-ink-soft">
          {t(language, "workspaceImportOff")}
        </p>
      ) : null}
    </form>
  );
}

/**
 * Asks before a Requirements File is replaced (#461). Inline, and Escape declines, as the
 * registration's confirmation is; the focus goes to the answer that loses nothing.
 */
function ReplaceQuestion({
  language,
  taken,
  disabled,
  onReplace,
  onKeep,
}: {
  language: Language;
  taken: string;
  disabled: boolean;
  onReplace: () => void;
  onKeep: () => void;
}): React.JSX.Element {
  const askId = useId();
  const costId = useId();
  const button = "rounded-lg border border-rule bg-paper px-3 py-1.5 enabled:hover:bg-hint disabled:opacity-40";
  return (
    <div
      role="alertdialog"
      aria-labelledby={askId}
      aria-describedby={costId}
      data-replace-ask
      className="mt-3 rounded-lg border border-rule bg-hint p-3"
      onKeyDown={(event) => {
        if (event.key === "Escape") onKeep();
      }}
    >
      <p id={askId} className="font-semibold">
        {t(language, "workspaceReplaceAsk", { name: nameSaid(taken) })}
      </p>
      <p id={costId}>{t(language, "workspaceReplaceCost")}</p>
      <div className="mt-2 flex flex-wrap gap-3">
        <button type="button" data-replace="yes" disabled={disabled} onClick={onReplace} className={button}>
          {t(language, "workspaceReplace")}
        </button>
        <button type="button" data-replace="no" autoFocus onClick={onKeep} className={button}>
          {t(language, "workspaceReplaceKeep")}
        </button>
      </div>
    </div>
  );
}
