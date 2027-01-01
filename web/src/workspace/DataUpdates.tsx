import { useId, useRef, useState } from "react";
import { api } from "../api.ts";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { checkDataUpdates, entrySaid, fetchDataFile, type DataSaid, type DataUpdate, type DataUpdates as Listed } from "./dataUpdates.ts";
import { ltr } from "../i18n/whole.tsx";
import type { Fetched } from "./Imports.tsx";

const STATUS_STRING = { new: "dataStatusNew", changed: "dataStatusChanged", had: "dataStatusHad" } as const satisfies Record<DataUpdate["status"], StringKey>;

/** What an entry's button says, and its accessible name, which has the entry in it: of one that is had, that it is again (#555). */
const CHOOSE_STRING = {
  catalog: { first: ["dataPreview", "dataPreviewLabel"], again: ["dataPreviewAgain", "dataPreviewAgainLabel"] },
  requirements: { first: ["dataImport", "dataImportLabel"], again: ["dataImportAgain", "dataImportAgainLabel"] },
} as const satisfies Record<DataUpdate["kind"], Record<"first" | "again", readonly [StringKey, StringKey]>>;

/**
 * "Check for data updates" (#539). The button is always there, also with no source configured, and
 * nothing is asked for until it is pressed. It lists what the source has; a file chosen is fetched and
 * handed to the import beside it, so what is written, and after which question, is that import's.
 */
export function DataUpdates({
  language,
  busy,
  notReady,
  importOff,
  onAct,
  onFetched,
}: {
  language: Language;
  /** An act is in flight, so no other may begin. */
  busy: boolean;
  /** The folder is known not to be a Workspace, which is why nothing can be chosen. */
  notReady: boolean;
  /** No import may be made: an act is in flight, or the folder is not known to be a Workspace. */
  importOff: boolean;
  /** Runs one act, says it is under way and then what it returns, or goes on to what it returns once it is over. */
  onAct: (under: DataSaid, work: () => Promise<DataSaid | (() => void)>) => void;
  onFetched: (entry: DataUpdate, fetched: Fetched) => void;
}): React.JSX.Element {
  const [listed, setListed] = useState<Listed | undefined>(undefined);
  const headingId = useId();
  const offId = useId();
  /** Every button here goes off as it is pressed, so the focus goes to the heading first. */
  const heading = useRef<HTMLHeadingElement>(null);

  const check = (): void => {
    heading.current?.focus();
    setListed(undefined);
    onAct({ kind: "checking" }, async () => {
      const answer = await checkDataUpdates(api);
      if (answer.kind === "served") setListed(answer);
      return answer;
    });
  };

  const choose = (entry: DataUpdate): void => {
    heading.current?.focus();
    onAct({ kind: "fetching" }, async () => {
      const answer = await fetchDataFile(api, entry);
      if (answer.kind !== "served") return answer;
      const onImported = (): void =>
        setListed((now) => now && { ...now, entries: now.entries.map((one) => (entrySaid("en", one) === entrySaid("en", entry) ? { ...one, status: "had" } : one)) });
      return () => onFetched(entry, { name: entry.name, content: answer.content, onImported });
    });
  };

  const button = "rounded-lg border border-rule bg-paper px-3 py-1.5 enabled:hover:bg-hint disabled:opacity-40";
  // as tall and as wide as the others, so the list stays in line
  const quiet = "rounded-lg border border-transparent px-3 py-1.5 text-ink-soft underline underline-offset-2 enabled:hover:bg-hint disabled:opacity-40";
  return (
    <section data-data-updates aria-labelledby={headingId} className="mt-6">
      <h2 id={headingId} ref={heading} tabIndex={-1} className="font-semibold">
        {t(language, "dataUpdates")}
      </h2>
      <p className="mb-2 text-sm text-ink-soft">{t(language, "dataUpdatesAbout")}</p>
      <button type="button" data-check disabled={busy} onClick={check} className={button}>
        {t(language, "dataCheck")}
      </button>
      {listed === undefined ? null : (
        <div className="mt-3">
          <p data-source className="mb-1.5 wrap-anywhere text-ink-soft">
            {t(language, "dataFrom", { source: ltr(listed.source) })}
          </p>
          {listed.entries.length === 0 ? null : (
            <ul className="divide-y divide-rule-soft rounded-lg border border-rule bg-paper">
              {listed.entries.map((entry) => {
                const said = entrySaid(language, entry);
                const had = entry.status === "had";
                const [words, label] = CHOOSE_STRING[entry.kind][had ? "again" : "first"];
                return (
                  <li key={said} data-entry={entry.name} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2.5">
                    <span className="min-w-0 wrap-anywhere">
                      {whole(said)} <span className="text-ink-soft">{t(language, STATUS_STRING[entry.status])}</span>
                    </span>
                    <button
                      type="button"
                      disabled={importOff}
                      aria-describedby={notReady ? offId : undefined}
                      aria-label={t(language, label, { entry: said })}
                      onClick={() => choose(entry)}
                      className={had ? quiet : button}
                    >
                      {t(language, words)}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {notReady ? (
            <p id={offId} className="mt-1.5 text-ink-soft">
              {t(language, "workspaceImportOff")}
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
