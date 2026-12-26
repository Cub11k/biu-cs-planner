import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { unauthorizedSaid } from "../AppShell.tsx";
import { WorkspaceLink } from "../WorkspaceLink.tsx";
import type { CatalogWarning, OfferingsResult } from "./offerings.ts";

/** What the screen holds of the Catalog: nothing read yet, or the answer the API gave. */
export type CatalogState = { kind: "loading" } | OfferingsResult;

/**
 * Why the API served no Catalog, said in words the student can act on. A Warning nobody
 * can read is not a Warning, and the four reasons ask for four different things.
 */
const WARNING_STRING = new Map<CatalogWarning["kind"], StringKey>([
  ["file-unreadable", "warningFileUnreadable"],
  ["schema-version-too-new", "warningSchemaTooNew"],
  ["schema-version-unsupported", "warningSchemaUnsupported"],
]);

/** Absence is not a fault: the year simply has no Catalog yet, and one can be imported. */
const isAbsence = (warnings: readonly CatalogWarning[]): boolean =>
  warnings.length === 0 || warnings.every((warning) => warning.kind === "no-catalog-for-year");

/** Whether what the Catalog has is known: it was read, or there is none for the year (#184). */
export const catalogKnown = (catalog: CatalogState): boolean =>
  catalog.kind === "served" || (catalog.kind === "not-served" && isAbsence(catalog.warnings));

/**
 * Why there is no Catalog to choose from, or nothing when it was served. The Catalog's own answer,
 * apart from the State File's, so each says what became of its own read. An answer this page could not
 * read is said too, rather than passed off as a Catalog with no Courses (#171).
 */
export function CatalogAccount({
  language,
  tokenHeld,
  catalog,
  academicYear,
  link = true,
}: {
  language: Language;
  tokenHeld: boolean;
  catalog: CatalogState;
  /** Spelled as the row above spells it, so the screen names one year once. */
  academicYear: string;
  /** `false` where the reason is said and the way to the Workspace screen is somewhere else. */
  link?: boolean;
}): React.JSX.Element | null {
  if (catalog.kind === "served") return null;
  return (
    <div data-catalog-account="" className={catalog.kind === "loading" ? "text-ink-soft" : "note"}>
      {catalog.kind === "not-served" || catalog.kind === "refused" ? (
        <CatalogNotice
          language={language}
          academicYear={academicYear}
          warnings={catalog.kind === "not-served" ? catalog.warnings : []}
          workspaceRefused={catalog.kind === "refused"}
          link={link}
        />
      ) : (
        <p>
          {catalog.kind === "unauthorized"
            ? unauthorizedSaid(language, tokenHeld)
            : t(
                language,
                catalog.kind === "loading"
                  ? "catalogLoading"
                  : catalog.kind === "unreachable"
                    ? "apiUnreachable"
                    : "catalogAnswerUnreadable",
              )}
        </p>
      )}
    </div>
  );
}

/**
 * What the screen says when the API served no Catalog. Absence asks the student to import
 * a crawl; a file that is there but unreadable asks for something else entirely, so the
 * Warnings the API sent decide which it is and are shown rather than swallowed.
 */
export function CatalogNotice({
  language,
  academicYear,
  warnings,
  workspaceRefused = false,
  link = true,
}: {
  language: Language;
  /** Spelled as the header spells it, so the screen names one year once. */
  academicYear: string;
  warnings: readonly CatalogWarning[];
  /** The Workspace would not touch the file: a refusal, not one of the Warnings (#149). */
  workspaceRefused?: boolean;
  link?: boolean;
}): React.JSX.Element {
  return (
    <div>
      <p>
        {!workspaceRefused && isAbsence(warnings)
          ? t(language, "catalogMissing", { year: academicYear })
          : t(language, "catalogUnreadable", { year: academicYear })}{" "}
        {link && !workspaceRefused && isAbsence(warnings) && <WorkspaceLink language={language} />}
      </p>
      <ul className="mt-2 list-disc space-y-1 ps-5">
        {workspaceRefused ? <li>{t(language, "catalogRefusedByWorkspace")}</li> : null}
        {warnings.map((warning) => {
          const key = WARNING_STRING.get(warning.kind);
          return key === undefined ? null : <li key={warning.kind}>{t(language, key)}</li>;
        })}
      </ul>
    </div>
  );
}
