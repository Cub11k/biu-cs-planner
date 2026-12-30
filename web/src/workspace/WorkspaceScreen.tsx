import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { unauthorizedSaid, type ScreenDefinition, type ScreenProps } from "../AppShell.tsx";
import { useEditing } from "../editing.ts";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import {
  createWorkspace,
  fetchBackups,
  fetchWorkspaceStatus,
  restoreBackup,
  type BackupsResult,
  type CreateResult,
  type RestoreRefusal,
  type StateFileRefusal,
  type StatusResult,
} from "./workspace.ts";
import { fileWarningsSaid } from "./fileWarnings.ts";
import { DataUpdates } from "./DataUpdates.tsx";
import { dataSaid, type DataSaid } from "./dataUpdates.ts";
import { CatalogImport, RequirementsImport, type TakesFetched } from "./Imports.tsx";
import { fetchCatalogs, fetchRequirements, type Held, type ListedRequirements } from "./imports.ts";
import { Settings } from "./Settings.tsx";
import { importSaid, type Imported } from "./importSaid.ts";

/**
 * The Workspace screen (#238, `docs/design.md` "Screens", item 5): whether the folder is a
 * Workspace, creating its Workspace Layout when it is not, the Catalogs and Requirements Files it
 * holds with an import of each (`./Imports.tsx`), "Check for data updates" (`./DataUpdates.tsx`, #539),
 * the settings that are a number (`./Settings.tsx`, #542), and the State File's backups by day, with a
 * Restore on each. It opens from the menu as "Files and backups" (#483). The State File picker comes later.
 *
 * **Restore is here and not on the Timetable** because it is rare and consequential (the ruling on
 * #238). It is still an ordinary edit: one request, one guarded save based on the revision on
 * screen, and one undo step (ADR-0013), so it goes through `useEditing` as the Plan's edits do.
 *
 * It reaches the domain only through the typed client (`./workspace.ts`).
 */

type BackupsState = { kind: "loading" } | BackupsResult;

/** Why the State File's revision could not be had, said as what it costs here: no restore. */
const STATE_FILE_STRING = {
  "workspace-refused": "workspaceStateFileUnreadable",
} as const satisfies Record<NonNullable<StateFileRefusal>, StringKey>;

/**
 * Why a restore was not made, in words about a restore. Two are the shell's generic save sentences,
 * true of any save: `workspaceNotReady` and `saveUnconfirmed`.
 */
const RESTORE_REFUSAL_STRING = {
  "workspace-not-ready": "workspaceNotReady",
  "state-file-unreadable": "workspaceRestoreFileUnreadable",
  "state-file-changed": "workspaceRestoreStale",
  "workspace-refused": "workspaceRestoreRefused",
  "backup-refused": "workspaceRestoreBackupRefused",
  "save-revision-unreadable": "saveUnconfirmed",
  "backup-not-found": "workspaceRestoreNotFound",
  "backup-unreadable": "workspaceRestoreUnreadable",
} as const satisfies Record<NonNullable<RestoreRefusal>, StringKey>;

/** A sentence the screen owes the student, kept as its key so a language switch re-says it. */
type Said = { key: StringKey; takenAt?: number };

/** The moment a snapshot was taken, in the student's language; seconds, because two saves can share a minute. */
const whenSaid = (language: Language, takenAt: number): string =>
  new Date(takenAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "medium" });

/** The day a snapshot was taken, as the list is grouped by it: today, yesterday, or its date. */
function daySaid(language: Language, takenAt: number, today: Date): string {
  const day = new Date(takenAt).toDateString();
  if (day === today.toDateString()) return t(language, "workspaceToday");
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (day === yesterday.toDateString()) return t(language, "workspaceYesterday");
  return new Date(takenAt).toLocaleDateString(language, { dateStyle: "medium" });
}

const say = (language: Language, said: Said): string =>
  t(language, said.key, said.takenAt === undefined ? undefined : { when: whenSaid(language, said.takenAt) });

/** A part of the Workspace Layout by the name it has on disk: the backups folder is hidden. */
const onDisk = (part: string): string => (part === "backups" ? ".backups" : part);

const readBackups = (): Promise<BackupsResult> => fetchBackups(api);

/** What a create answered, as the sentence it is owed. */
function createdSaid(answer: CreateResult, tokenHeld: boolean, language: Language): string {
  switch (answer.kind) {
    case "created":
      return t(language, "workspaceCreated");
    case "refused":
      return t(language, answer.reason === undefined ? "workspaceCreateNotDone" : "workspaceCreateRefused");
    case "unreadable-answer":
      return t(language, "workspaceAnswerUnreadable");
    case "unauthorized":
      return unauthorizedSaid(language, tokenHeld);
    case "unreachable":
      return t(language, "apiUnreachable");
  }
}

export function WorkspaceScreen({
  language,
  tokenHeld,
  today,
  workspaceChanges,
  stepRereads,
  steps,
  onEdited,
  onActed,
  onRevision,
  notices,
  fileWarnings,
  numberSettings,
  settingNotSaved,
  onSetting,
}: ScreenProps): React.JSX.Element {
  /** Re-reads this screen asks for itself: after a restore, a stale listing, a create, an import or a refused preview. */
  const [asked, setAsked] = useState(0);
  const editing = useEditing(readBackups, workspaceChanges + stepRereads + asked, onEdited);
  const backups: BackupsState = editing.answer;
  const sending = editing.sending || editing.spent;
  const changes = workspaceChanges + stepRereads + asked + editing.rereads;

  const [status, setStatus] = useState<StatusResult | undefined>(undefined);
  const [catalogs, setCatalogs] = useState<Held<number> | undefined>(undefined);
  const [requirements, setRequirements] = useState<Held<ListedRequirements> | undefined>(undefined);
  useEffect(() => {
    let current = true;
    void fetchWorkspaceStatus(api).then((fresh) => {
      if (current) setStatus(fresh);
    });
    void fetchCatalogs(api).then((fresh) => {
      if (current) setCatalogs(fresh);
    });
    void fetchRequirements(api).then((fresh) => {
      if (current) setRequirements(fresh);
    });
    return () => {
      current = false;
    };
  }, [changes]);

  /** What the last restore did; retired by the next act or a step. */
  const [restored, setRestored] = useState<Said[]>([]);
  const [created, setCreated] = useState<CreateResult | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const [imported, setImported] = useState<Imported | undefined>(undefined);
  const [importing, setImporting] = useState(false);
  /** What the last act on the data source came to (#539), or that it is under way. */
  const [data, setData] = useState<DataSaid | undefined>(undefined);
  const catalogImport = useRef<TakesFetched<{ academicYear: number }>>(null);
  const requirementsImport = useRef<TakesFetched>(null);
  /** One act at a time, so the account on screen is of the last one. */
  const busy = sending || creating || importing;

  /** Counts the acts and steps, so a preview refused after a later one does not take that one's account away. */
  const acts = useRef(0);
  const retireAccounts = (): void => {
    acts.current += 1;
    setRestored([]);
    setCreated(undefined);
    setImported(undefined);
    setData(undefined);
  };

  useEffect(() => {
    if (steps > 0) retireAccounts();
  }, [steps]);

  // the revision a press of undo is based on, heard before the browser paints (`TimetablePane`)
  useLayoutEffect(() => {
    onRevision(
      backups.kind === "served" && backups.version !== undefined && !sending
        ? { version: backups.version, answer: backups }
        : undefined,
    );
  }, [backups, sending, onRevision]);

  const restore = (takenAt: number, shown: BackupsResult & { kind: "served" }): void => {
    const sent = editing.send(
      (basedOn) => restoreBackup(api, takenAt, basedOn, shown.snapshots),
      (answer) => {
        if (answer.kind === "served" && answer.restored !== undefined) {
          const { moved, warned, overUnreadable } = answer.restored;
          setRestored([
            {
              key: !moved
                ? "workspaceRestoreUnchanged"
                : overUnreadable
                  ? "workspaceRestoredOverUnreadable"
                  : "workspaceRestored",
              takenAt,
            },
            ...(warned ? [{ key: "workspaceRestoredPartly" as const }] : []),
          ]);
          // the restore took a snapshot of what it replaced, which the listing on screen lacks
          if (moved) setAsked((count) => count + 1);
          return;
        }
        if (answer.kind === "refused") {
          setRestored([
            {
              key:
                answer.reason === undefined
                  ? "workspaceRestoreNotDone"
                  : RESTORE_REFUSAL_STRING[answer.reason as NonNullable<RestoreRefusal>],
            },
          ]);
          if (answer.reason === "backup-not-found") setAsked((count) => count + 1);
          return;
        }
        if (answer.kind === "unreadable-answer") setRestored([{ key: "workspaceRestoreAnswerUnreadable" }]);
        else if (answer.kind === "unreachable") setRestored([{ key: "apiUnreachable" }]);
        else if (answer.kind === "unauthorized") setRestored([{ key: tokenHeld ? "tokenRetired" : "tokenMissing" }]);
      },
    );
    if (!sent) return;
    onActed();
    retireAccounts();
  };

  const create = (): void => {
    onActed();
    retireAccounts();
    setCreating(true);
    void createWorkspace(api).then((answer) => {
      setCreating(false);
      setCreated(answer);
      // a refused create may still have made some of the folders (#166), so either way look again,
      // and so does whatever else was told the folder is not a Workspace yet
      setAsked((count) => count + 1);
      onEdited();
    });
  };

  /** An import is no edit of the State File, so nothing is told of one: another screen reads as it opens. */
  const runImport = (work: () => Promise<Imported | undefined>): void => {
    onActed();
    retireAccounts();
    setImporting(true);
    void work().then((answer) => {
      setImporting(false);
      setImported(answer);
      setAsked((count) => count + 1);
    });
  };

  /** A preview writes nothing, so no act waits for one; it says only a refusal, and returns nothing otherwise. */
  const runPreview = (work: () => Promise<Imported | undefined>): void => {
    onActed();
    retireAccounts();
    const mine = acts.current;
    void work().then((refused) => {
      if (refused === undefined || acts.current !== mine) return;
      setImported(refused);
      setAsked((count) => count + 1);
    });
  };

  /** A look at the data source or a file fetched from it. It writes nothing, so nothing is read again. */
  const runData = (under: DataSaid, work: () => Promise<DataSaid | (() => void)>): void => {
    onActed();
    retireAccounts();
    setImporting(true);
    setData(under);
    void work().then((outcome) => {
      setImporting(false);
      setData(typeof outcome === "function" ? undefined : outcome);
      if (typeof outcome === "function") outcome();
    });
  };

  const said = backupsSaid(language, backups, tokenHeld);
  const served = backups.kind === "served" ? backups : undefined;
  const folder = status?.kind === "served" ? status.status : undefined;
  const notAFolder = folder?.notAFolder ?? [];
  const warningsSaid = fileWarningsSaid(fileWarnings ?? []);
  const importProps = {
    language,
    notReady: folder?.ready === false,
    disabled: busy || folder?.ready !== true,
    onImport: runImport,
  };

  return (
    <main className="min-h-0 flex-1 overflow-auto px-4 pb-6">
      <div className="mx-auto max-w-[760px] pt-6">
        <h1 className="text-[22px] font-semibold">{t(language, "workspace")}</h1>
        <p className="mt-1 mb-4 text-ink-soft">{t(language, "workspaceAbout")}</p>
        {/* every account of what just happened, the shell's and this screen's */}
        <p role="status" className="mb-4 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-lg border border-rule bg-hint px-3.5 py-2.5 empty:hidden">
          {said === undefined ? null : <span>{said}</span>}
          {created === undefined ? null : <span data-workspace-created>{createdSaid(created, tokenHeld, language)}</span>}
          {imported === undefined ? null : <span data-workspace-imported>{whole(importSaid(language, imported, tokenHeld))}</span>}
          {data === undefined ? null : <span data-workspace-data>{dataSaid(language, data, tokenHeld)}</span>}
          {restored.map((line) => (
            <span key={line.key} data-workspace-restored>
              {say(language, line)}
            </span>
          ))}
          {notices}
        </p>

        {/* the State File's own Warnings: one line, true until the file changes (#172) */}
        {warningsSaid.length === 0 ? null : (
          <p data-file-warnings className="mb-4 text-sm text-ink-soft">
            {t(language, "workspaceFileWarnings", {
              list: new Intl.ListFormat(language, { type: "conjunction" }).format(warningsSaid.map((key) => t(language, key))),
            })}
          </p>
        )}

        {folder === undefined || folder.ready ? null : (
          <section data-workspace-not-ready className="rounded-xl border border-rule bg-paper p-4">
            {folder.missing.length === 0 ? null : (
              <p>{t(language, "workspaceMissing", { folders: folder.missing.map(onDisk).join(t(language, "workspaceListSeparator")) })}</p>
            )}
            {notAFolder.length === 0 ? null : (
              <p>{t(language, "workspaceNotAFolder", { folders: notAFolder.map(onDisk).join(t(language, "workspaceListSeparator")) })}</p>
            )}
            <button
              type="button"
              data-workspace-create
              // a file standing in a folder's place makes every create refuse, until it is moved
              disabled={busy || notAFolder.length > 0}
              onClick={create}
              className="mt-3.5 rounded-lg border border-ink bg-ink px-3 py-1.5 font-semibold text-paper disabled:opacity-40"
            >
              {t(language, "workspaceCreate")}
            </button>
          </section>
        )}

        <DataUpdates
          language={language}
          busy={busy}
          notReady={importProps.notReady}
          importOff={importProps.disabled}
          onAct={runData}
          onFetched={(entry, fetched) => {
            if (entry.kind === "catalog") catalogImport.current?.take({ ...fetched, academicYear: entry.academicYear });
            else requirementsImport.current?.take(fetched);
          }}
        />
        <CatalogImport
          ref={catalogImport}
          {...importProps}
          onPreview={runPreview}
          held={catalogs}
          today={today}
          imported={imported?.of === "requirements" ? undefined : imported}
        />
        <RequirementsImport
          ref={requirementsImport}
          {...importProps}
          held={requirements}
          imported={imported?.of === "requirements" ? imported : undefined}
        />

        <Settings language={language} held={numberSettings} onChange={onSetting} notSaved={settingNotSaved} />

        <section aria-labelledby="workspace-backups" className="mt-6">
          <h2 id="workspace-backups" className="font-semibold">
            {t(language, "workspaceBackups")}
          </h2>
          <p className="mb-2 text-sm text-ink-soft">{t(language, "workspaceBackupsAbout")}</p>
          {served === undefined ? null : served.snapshots.length === 0 ? (
            <p className="text-ink-soft">{t(language, "workspaceBackupsNone")}</p>
          ) : (
            <div data-workspace-backups>
              {[...new Set(served.snapshots.map(({ takenAt }) => daySaid(language, takenAt, today)))].map((day) => (
                <section key={day} data-backup-day>
                  <h3 className="mt-3 mb-1.5 font-semibold">{day}</h3>
                  <ul className="divide-y divide-rule-soft rounded-lg border border-rule bg-paper">
                    {served.snapshots.filter(({ takenAt }) => daySaid(language, takenAt, today) === day).map(({ takenAt }) => (
                      <li key={takenAt} data-backup={takenAt} className="flex items-center justify-between gap-3 px-3 py-2.5">
                        <time dateTime={new Date(takenAt).toISOString()}>
                          {new Date(takenAt).toLocaleTimeString(language, { timeStyle: "medium" })}
                        </time>
                        <button
                          type="button"
                          data-restore
                          disabled={busy}
                          aria-label={t(language, "workspaceRestoreLabel", { when: whenSaid(language, takenAt) })}
                          onClick={() => restore(takenAt, served)}
                          className="rounded-lg border border-rule bg-paper px-3 py-1.5 enabled:hover:bg-hint disabled:opacity-40"
                        >
                          {t(language, "workspaceRestore")}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

/** What the screen says about the read itself, and nothing once it is served. */
function backupsSaid(language: Language, backups: BackupsState, tokenHeld: boolean): string | undefined {
  switch (backups.kind) {
    case "loading":
      return t(language, "workspaceBackupsLoading");
    case "served":
      return undefined;
    case "refused":
      // never on screen: `useEditing` puts only a served edit's answer there, and `restore` says the rest
      if (backups.of === "restore") return undefined;
      if (backups.of === "backups") return t(language, "workspaceBackupsUnreadable");
      return t(language, backups.reason === undefined ? "workspaceStateFileUnreadable" : STATE_FILE_STRING[backups.reason]);
    case "unauthorized":
      return unauthorizedSaid(language, tokenHeld);
    case "unreadable-answer":
      return t(language, "workspaceBackupsAnswerUnreadable");
    case "unreachable":
      return t(language, "apiUnreachable");
  }
}

/** The Workspace screen's entry in the registry: at `/workspace`, opened from the menu. */
export const WORKSPACE_SCREEN: ScreenDefinition = {
  path: "/workspace",
  label: "workspace",
  inMenu: true,
  render: (props) => <WorkspaceScreen {...props} />,
};
