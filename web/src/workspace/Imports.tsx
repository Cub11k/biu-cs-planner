import { useId, useRef, useState } from "react";
import { api } from "../api.ts";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { academicYearOf } from "../timetable/calendar.ts";
import {
  fetchRequirements,
  importCatalog,
  importRequirements,
  readJsonFile,
  requirementsName,
  statedYear,
  takenBy,
  type Held,
  type JsonFile,
  type ListedRequirements,
} from "./imports.ts";
import { importWarningsSaid, nameSaid, programSaid, yearSaid, type Imported } from "./importSaid.ts";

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
  /** The last import, when it was one of this kind. */
  imported: Imported | undefined;
};

/** How many Academic Years back a Catalog may be imported for, besides those held or stated. */
const YEARS_BACK = 5;

export function CatalogImport({
  language,
  notReady,
  disabled,
  onImport,
  imported,
  held,
  today,
}: ImportProps & { held: Held<number> | undefined; today: Date }): React.JSX.Element {
  const now = academicYearOf(today);
  /** The year the chosen file states, and the one the student picked over it. */
  const [stated, setStated] = useState<number | undefined>(undefined);
  const [picked, setPicked] = useState<number | undefined>(undefined);
  const year = picked ?? stated ?? now;
  const [file, setFile] = useState<File | undefined>(undefined);
  const years = new Set(Array.from({ length: YEARS_BACK + 2 }, (_, back) => now + 1 - back));
  years.add(year);
  const yearId = useId();

  const send = (chosen: File): void =>
    onImport(async () => {
      const read = await readJsonFile(chosen);
      const answer = read.ok
        ? await importCatalog(api, year, read.value)
        : { kind: "refused" as const, reason: read.reason, warnings: [] };
      if (answer.kind === "imported") {
        setFile(undefined);
        setStated(undefined);
        setPicked(undefined);
      }
      return { of: "catalog", academicYear: year, answer };
    });

  return (
    <ImportSection
      name="catalogs"
      language={language}
      heading="workspaceCatalogs"
      about="workspaceCatalogsAbout"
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
        {(academicYear) => yearSaid(language, academicYear)}
      </HeldList>
      <ImportForm
        language={language}
        notReady={notReady}
        disabled={disabled}
        choose="workspaceCatalogChoose"
        submit="workspaceCatalogImport"
        file={file}
        onChoose={(chosen, read) => {
          setFile(chosen);
          const its = read?.ok === true ? statedYear(read.value) : undefined;
          setStated(its);
          // a file that says its year outranks a year picked before it was chosen
          if (its !== undefined) setPicked(undefined);
        }}
        onSubmit={send}
      >
        <label htmlFor={yearId}>{t(language, "workspaceCatalogYear")}</label>
        <select
          id={yearId}
          data-import-year
          value={year}
          disabled={disabled}
          onChange={(event) => setPicked(Number(event.target.value))}
          className="rounded-sm border border-rule bg-paper px-2 py-1 disabled:opacity-50"
        >
          {[...years]
            .sort((a, b) => b - a)
            .map((each) => (
              <option key={each} value={each}>
                {yearSaid(language, each)}
              </option>
            ))}
        </select>
      </ImportForm>
    </ImportSection>
  );
}

export function RequirementsImport({
  language,
  notReady,
  disabled,
  onImport,
  imported,
  held,
}: ImportProps & { held: Held<ListedRequirements> | undefined }): React.JSX.Element {
  const [file, setFile] = useState<File | undefined>(undefined);
  /** The import that waits for the student's word, because it would replace the file named `taken`. */
  const [asking, setAsking] = useState<{ content: unknown; taken: string } | undefined>(undefined);
  const submit = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const imports = async (name: string, content: unknown): Promise<Imported> => {
    const answer = await importRequirements(api, name, content);
    if (answer.kind === "imported") setFile(undefined);
    return { of: "requirements", name, answer };
  };

  const send = (chosen: File): void => {
    setAsking(undefined);
    onImport(async () => {
      const name = requirementsName(chosen.name);
      const refused = (reason: "not-listed" | "body-not-json" | "file-not-readable"): Imported => ({
        of: "requirements",
        name,
        answer: { kind: "refused", reason, warnings: [] },
      });
      const read = await readJsonFile(chosen);
      if (!read.ok) return refused(read.reason);
      // listed at the press and not off the screen: a file dropped in since is one to ask about too
      const listed = await fetchRequirements(api);
      if (listed.kind === "unauthorized") return { of: "requirements", name, answer: listed };
      if (listed.kind !== "served") return refused("not-listed");
      const taken = takenBy(name, listed.held);
      if (taken === undefined) return imports(name, read.value);
      setAsking({ content: read.value, taken });
      return undefined;
    });
  };

  const keep = (): void => {
    setAsking(undefined);
    submit.current?.focus();
  };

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
              {programSaid(language, entry.program)} <bdi className="text-pencil">{entry.name}</bdi>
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
        file={file}
        onChoose={(chosen) => {
          setAsking(undefined);
          setFile(chosen);
        }}
        onSubmit={send}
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
            onImport(() => imports(asking.taken, asking.content));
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
  const warningsId = useId();
  const warnings = imported === undefined ? [] : importWarningsSaid(language, imported);
  return (
    <section data-import={name} aria-labelledby={headingId} className="mb-6 max-w-prose text-sm">
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="mb-1 text-base font-semibold text-ink">
        {t(language, heading)}
      </h2>
      <p className="mb-3 text-pencil">{t(language, about)}</p>
      {children}
      {warnings.length === 0 ? null : (
        <div className="mt-3 text-ink-soft">
          <h3 id={warningsId} className="font-semibold">
            {t(language, "workspaceImportWarnings", { count: warnings.length })}
          </h3>
          {/* a crawl can raise one per Group, so the list scrolls, and from the keyboard too */}
          <ul
            data-import-warnings
            aria-labelledby={warningsId}
            tabIndex={0}
            className="mt-1 max-h-60 list-disc space-y-1 overflow-auto ps-5"
          >
            {warnings.map((said, index) => (
              <li key={index}>{said}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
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
  if (held.held.length === 0) return <p className="text-pencil">{t(language, none)}</p>;
  return (
    <ul data-held className="divide-y divide-rule rounded-sm border border-rule bg-paper text-ink">
      {(newestFirst ? held.held.toReversed() : held.held).map((one) => (
        <li key={keyOf(one)} data-held-one={keyOf(one)} className="px-3 py-2">
          {children(one)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Choosing one file and importing it. The browser's own file control speaks the browser's language
 * and not the page's, so it is kept for the keyboard and the screen reader and drawn as its label.
 */
function ImportForm({
  language,
  notReady,
  disabled,
  choose,
  submit,
  submitRef,
  file,
  onChoose,
  onSubmit,
  children,
}: {
  language: Language;
  notReady: boolean;
  disabled: boolean;
  choose: StringKey;
  submit: StringKey;
  submitRef?: React.Ref<HTMLButtonElement>;
  file: File | undefined;
  /** Heard twice for one choice: with nothing as it is made, and with the file once that is read. */
  onChoose: (file: File | undefined, read?: JsonFile) => void;
  onSubmit: (file: File) => void;
  children?: React.ReactNode;
}): React.JSX.Element {
  const fileId = useId();
  const offId = useId();
  /** The last file picked: the content of one picked before it, read late, is dropped. */
  const latest = useRef<File | undefined>(undefined);
  return (
    <form
      className="mt-3 flex flex-wrap items-center gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (file !== undefined && !disabled) onSubmit(file);
      }}
    >
      <label className="relative cursor-pointer rounded-sm border border-rule bg-paper px-3 py-1 text-ink-soft has-[:disabled]:cursor-default has-[:disabled]:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
        {t(language, choose)}
        <input
          type="file"
          accept=".json,application/json"
          disabled={disabled}
          aria-describedby={notReady ? `${fileId} ${offId}` : fileId}
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            // cleared, so choosing the same file again after correcting it is heard
            event.target.value = "";
            if (chosen === undefined) return;
            latest.current = chosen;
            // the file chosen before is not the one Import would mean now
            onChoose(undefined);
            void readJsonFile(chosen).then((read) => {
              if (latest.current === chosen) onChoose(chosen, read);
            });
          }}
          className="sr-only"
        />
      </label>
      <span id={fileId} data-chosen-file className="text-pencil">
        {file === undefined ? t(language, "workspaceNoFile") : <bdi>{file.name}</bdi>}
      </span>
      {children}
      <button
        ref={submitRef}
        type="submit"
        data-import-submit
        disabled={disabled || file === undefined}
        aria-describedby={notReady ? offId : undefined}
        className="rounded-sm border border-rule bg-paper px-3 py-1 text-ink-soft disabled:opacity-50"
      >
        {t(language, submit)}
      </button>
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
  const button = "rounded-sm border border-rule bg-paper px-3 py-1 text-ink-soft disabled:opacity-50";
  return (
    <div
      role="alertdialog"
      aria-labelledby={askId}
      aria-describedby={costId}
      data-replace-ask
      className="mt-3 rounded-sm border border-rule bg-hint p-3 text-ink"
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
