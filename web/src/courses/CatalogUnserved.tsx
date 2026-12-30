import { t, type Language } from "../i18n/strings.ts";
import { academicYearSpan } from "../timetable/calendar.ts";
import { CatalogAccount, type CatalogState } from "../timetable/CatalogPane.tsx";
import { WorkspaceLink } from "../WorkspaceLink.tsx";

/** Why there is no Catalog, as the Timetable says it, and the way to the screen where that is put right. */
export function CatalogUnserved({
  language,
  tokenHeld,
  catalog,
  academicYear,
}: {
  language: Language;
  tokenHeld: boolean;
  catalog: CatalogState;
  academicYear: number;
}): React.JSX.Element {
  return (
    <>
      <CatalogAccount
        language={language}
        tokenHeld={tokenHeld}
        catalog={catalog}
        academicYear={t(language, "academicYear", academicYearSpan(academicYear))}
        link={false}
      />
      {(catalog.kind === "not-served" || catalog.kind === "refused") && (
        <p className="mt-2.5">
          <WorkspaceLink language={language} />
        </p>
      )}
    </>
  );
}
