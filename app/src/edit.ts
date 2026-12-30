import {
  CURRENT_STATE_SCHEMA_VERSION,
  parseStateFile,
  stateSchema,
  writeStateFile,
  type State,
  type StateFileVersion,
  type StateFileWarning,
} from "@biu-cs-planner/core";
import { degradingReads, type ViewReads } from "./reads.ts";
import {
  BackupRefusedError,
  isStateFileRevision,
  StateFileChangedError,
  WorkspaceRefusedError,
  type Workspace,
} from "./workspace.ts";

/**
 * Editing a State File: read it, apply a pure `state -> state` function from `core`, save
 * the result, and keep what an undo would need.
 *
 * This is the wrapper [ADR-0013](../../docs/adr/0013-undo-is-snapshots-not-commands.md)
 * describes, and the only place in the app that writes a State File. An edit is a plain
 * function, `app` keeps the previous value on a stack with the label the use case supplied,
 * and undo writes an earlier value back through this same save. There is no command
 * concept and nothing implements an inverse, so every editing use case is this function
 * plus a `core` function and a label.
 */

/**
 * The part of a State File an undo restores: the whole document **except** `settings`.
 *
 * ADR-0013: "One stack covers the document, minus settings. Language and exam spacing are
 * preferences that the control which set them can set back, and folding them in would let
 * undoing a Pick flip the UI language." That exclusion is spelled as a type rather than as a
 * habit, so a snapshot cannot carry a preference for a later restore to put back: an entry
 * that does not hold `settings` cannot overwrite them, whoever writes the next use case.
 *
 * The fields come from `stateSchema` rather than being listed here, so a field added to a
 * State File is on the stack from the day it exists. Forgetting to add one would be silent —
 * the edit would save and the undo would leave that field where the edit put it.
 */
export type StateSnapshot = Omit<State, "settings">;

/** Everything a snapshot holds, which is every part of the document but `settings`. */
const SNAPSHOT_KEYS = Object.keys(stateSchema.shape).filter(
  (key) => key !== "settings",
) as (keyof StateSnapshot)[];

/** The document as it stands, minus the preferences an undo must not move. */
export function snapshotOf(state: State): StateSnapshot {
  const snapshot: Record<string, unknown> = {};
  for (const key of SNAPSHOT_KEYS) snapshot[key] = state[key];
  return snapshot as StateSnapshot;
}

/**
 * Did this edit move anything an undo would restore?
 *
 * Reference equality per field, which is exactly the question and not an approximation of
 * it: a pure edit returns `{ ...state, settings: next }` when it sets a preference, so every
 * other field of the result *is* the field it was handed. An edit that rebuilt a field
 * identically would be counted as having moved it — the conservative direction, costing one
 * undo entry rather than losing one.
 */
const movedOutsideSettings = (previous: State, next: State): boolean =>
  SNAPSHOT_KEYS.some((key) => next[key] !== previous[key]);

/**
 * One entry on the undo stack (#73): the State File as it stood before one edit, the label
 * the use case gave that edit, and when it happened.
 *
 * `at` is a wall-clock reading, for a UI that wants to say how long ago — never a version
 * and never compared against a file. What identifies a revision is `StateFileVersion`, which
 * the Workspace adapter produces from the bytes.
 *
 * The bounds ADR-0013 sets — the last 100 edits, dropped sooner past 8 MB, in memory and
 * gone on restart — belong to the stack rather than to this: this is one entry, and
 * `server/src/history.ts` is what holds them and how many.
 */
export type StateEdit = { label: string; at: number; previous: StateSnapshot };

/**
 * Where the entries go. A port, so `server/src/history.ts` decides what holds them and how
 * many, and so a test can collect them.
 */
export type EditHistory = {
  /** An edit worth undoing. Called once per save, after the write and never before it. */
  push(edit: StateEdit): void;
  /**
   * What a save did to the file, called for **every** save — including one with nothing to
   * undo. Both revisions, because a stack needs both and for different reasons:
   *
   *   - `version`, the one the file holds now. A stack that only heard about undoable edits
   *     would still believe the revision before a `settings` save, and would then read the
   *     file, see a revision it did not write, and throw a student's undo history away as
   *     though Dropbox had been in.
   *   - `basedOn`, the one this save found there. When it is not the revision the stack last
   *     wrote, somebody else wrote the file between that save and this one, and every
   *     snapshot already on the stack predates their change. This is the **only** moment
   *     that can be noticed: an edit based on the changed file goes through, so a stack told
   *     only the new revision would believe itself current and hand back a value from before
   *     the change on the next undo but one.
   *
   * Required, and with no default, for the same reason `basedOn` is required on an edit: an
   * implementation that does not hear this cannot tell its own writes from anyone else's, and
   * the failure is silent and destructive rather than merely inert.
   */
  wrote(save: { basedOn: StateFileVersion | undefined; version: StateFileVersion }): void;
};

/**
 * An edit that puts an earlier snapshot back: undo and redo, both of which are an ordinary
 * edit through `editStateFile` and not a path of their own (ADR-0013, "the save path is the
 * undo path").
 *
 * The current `settings` survive it. They are not on the stack to be restored, and reading
 * them off the document being replaced is what keeps an undo of a Pick from flipping the UI
 * language back.
 */
export const restoring = (label: string, snapshot: StateSnapshot): StateEditing => ({
  label,
  apply: (current) => ({ ...snapshot, settings: current.settings }),
});

/** What one edit does, and what an undo of it would be called. */
export type StateEditing = {
  /** The use case's own word for this edit; ADR-0013 has the entry carry it. */
  label: string;
  apply(state: State): State;
  /**
   * Whether running `apply` on `state` would replace something the file now holds rather than only
   * add the student's change (#104): a Pick into a Lesson Type the file fills with another Group, or
   * into a Variant that is gone. Asked only of a refused edit, to say so; nothing is re-applied.
   *
   * **Also the opt-in to the report.** An edit without it gets no `reapply`, because `apply`
   * handing the State back unchanged is "already done" only for an edit that does nothing when its
   * change is already there — a rename of a Variant that is gone hands it back unchanged too.
   */
  conflictsWith?(state: State): boolean;
};

/**
 * What the edit a `state-file-changed` refusal turned away would do on the State the file holds
 * now (#104). Reported and never done: the student clicks again, and the app writes nothing on their
 * behalf. `already-done` is the other writer having made the same change.
 */
export type Reapply = "still-possible" | "already-done" | "conflicts-now";

/** Re-runs a refused edit on the newly read State. Cheap because an edit is a pure function (ADR-0013). */
function reapplyOn(state: State, editing: StateEditing): Reapply | undefined {
  if (editing.conflictsWith === undefined) return undefined;
  try {
    if (editing.apply(state) === state) return "already-done";
    return editing.conflictsWith(state) ? "conflicts-now" : "still-possible";
  } catch {
    // a report about a refusal is not worth turning the refusal into a 500
    return undefined;
  }
}

/** A `state-file-changed` refusal, with what re-running the edit on `now` would do when there is one. */
const changedUnder = (warnings: StateFileWarning[], editing: StateEditing, now: State | undefined): EditRefused => {
  const reapply = now === undefined ? undefined : reapplyOn(now, editing);
  return { kind: "refused", reason: "state-file-changed", warnings, ...(reapply === undefined ? {} : { reapply }) };
};

export type EditOptions = {
  /**
   * Which revision of the State File this edit was based on — the one the student's view was
   * read from, carried here from wherever that view lives (`docs/design.md`, "External
   * edits"). `undefined` claims there was no file, and is guarded as such rather than being
   * a way past the guard.
   *
   * Required, and with no default, because a default is how this hole was open in the first
   * place: #63 gave `writeStateFile` the parameter, nothing could produce a revision, and
   * `undefined` went in everywhere while the signature made it look handled. A caller that
   * cannot say what it was based on has not read the file, and cannot safely write it.
   */
  basedOn: StateFileVersion | undefined;
  history?: EditHistory;
  /**
   * Replace a State File this build cannot read instead of refusing it (#412): a restore's alone,
   * since putting a backup back is the remedy for exactly that file. The edit is applied to the
   * State given here in place of the file — the snapshot itself, so its `settings` come back too,
   * there being no current ones to keep — and the save is still based on the unreadable file's
   * revision (ADR-0015 hashes any bytes). The guarded save keeps those bytes in `.backups/` as it
   * keeps whatever it replaces. Nothing goes on the undo stack: there is no State to put back
   * (ADR-0013).
   */
  overUnreadable?: State;
};

/**
 * Why an edit did not happen. Never a domain check on what the student chose: each is
 * about the folder or the file, and each is something they can act on.
 */
export type EditRefusal =
  /** The folder is not a Workspace yet, and nothing is made into one behind their back. */
  | "workspace-not-ready"
  | "state-file-unreadable"
  /**
   * The file is not the revision this edit was based on: another tab, Dropbox, git or an
   * editor wrote it in between, and overwriting it would destroy that writer's work. Not a
   * Warning, as none of the refusals in this union is: a Warning travels back with an edit
   * that went through, and this edit must not go through — by the time it had, the other
   * writer's work would be gone. `StateFileChangedError` in `./workspace.ts` says why it is
   * the one refusal that exists for that reason.
   */
  | "state-file-changed"
  | "workspace-refused"
  /**
   * The save could not first keep a backup of what it would replace, so it saved nothing
   * (#229). **Not about the State File**, which read perfectly well — a refusal that is not
   * about the document the student is looking at, and its own arm for that reason: folded
   * into `workspace-refused`, it reached the page as "your saved picks could not be read"
   * while the week was on screen showing them. `BackupRefusedError` in
   * `./workspace.ts` is how it is told apart.
   */
  | "backup-refused"
  /**
   * The save was made and the revision the Workspace handed back for it is not one in the port's
   * format (#311, #326). **The write may well have landed**, so this is not `workspace-refused`:
   * that reason reaches the page as an edit that changed nothing, which here may be false. What
   * is refused is passing the adapter's account of the save on. Every screen words it as a save
   * that may have landed, never as one that was lost, and every screen re-reads the State File on
   * it: the Timetable, the Plan screen, an undo or redo step, and since #344 the Progress screen
   * and the language switch.
   */
  | "save-revision-unreadable";

export type EditOutcome =
  /** `version` is the revision this save wrote: what the caller's next save is based on. */
  | {
      kind: "saved";
      state: State;
      version: StateFileVersion;
      /**
       * What an undo of this save would restore, and what it would be called. Produced for
       * every save, including a `settings` one the stack does not take — the caller asked for
       * one edit and is told what it did, and what the history keeps is the history's rule.
       */
      edit: StateEdit;
      warnings: StateFileWarning[];
      /** The save replaced a file that could not be read (`EditOptions.overUnreadable`), so `edit` is not on the stack. */
      replacedUnreadable?: true;
    }
  /**
   * The edit changed nothing, so nothing was written and there is nothing to undo. It still
   * carries the revision the file holds — `undefined` when there is no file — because the
   * caller's next save has to be based on something.
   */
  | {
      kind: "unchanged";
      state: State;
      version: StateFileVersion | undefined;
      warnings: StateFileWarning[];
    }
  | EditRefused;

/**
 * An edit that did not happen, and why. `reapply` comes with `state-file-changed` for an edit that
 * opts in (`conflictsWith`) when the file as it now is could be read: what clicking again would do (#104).
 */
export type EditRefused = {
  kind: "refused";
  reason: EditRefusal;
  warnings: StateFileWarning[];
  reapply?: Reapply;
};

/**
 * A State File that is not there yet. Parsed rather than written out as a literal, so the
 * empty file this produces is exactly the one `parseStateFile` produces from `{}` — one
 * place decides what a new student's data starts as, and it is the schema.
 */
const newState = (): State => stateSchema.parse({ schemaVersion: CURRENT_STATE_SCHEMA_VERSION });

/** What reading the current State File can come back as. */
export type StateFileLoad =
  /**
   * `version` is the revision read, and `undefined` when there was no file: a new State
   * File is based on no revision, which is what a first save has to carry.
   */
  | { state: State; version: StateFileVersion | undefined; warnings: StateFileWarning[] }
  /** `version` comes with `state-file-unreadable` only: unreadable bytes still have a revision (#412). */
  | { refused: EditRefusal; warnings: StateFileWarning[]; version?: StateFileVersion };

/**
 * Reading is not guarded on the layout and writing is: a folder that is not a Workspace
 * holds no State File, which is an empty week rather than a failure, and a student who has
 * not accepted the layout yet should still see the screen. Writing into one is refused, as
 * `importCrawl` refuses it — nothing is written until they accept (docs/design.md,
 * "Storage").
 */

/**
 * Reads the State File, or hands back a new one when there is none.
 *
 * A file this build cannot read at all is **not** overwritten: it may be hand-edited, and
 * saving over it would cost the student everything in it, silently. The one exception is a
 * restore of a backup (`EditOptions.overUnreadable`, #412), whose save keeps those bytes in
 * `.backups/` first. That is the rule
 * `importCrawl` already follows for a stored Catalog (docs/design.md, "Storage").
 *
 * Two ways a file is unreadable, and both end here rather than in a new empty State. Bytes
 * that arrive and are not a State File the schema accepts are `state-file-unreadable`. A file
 * whose bytes cannot be *got at* — a mode bit, a directory in its place, failing hardware — is
 * the port's own refusal and comes back as `workspace-refused`; it used to arrive as
 * `undefined`, indistinguishable from no file at all, and this function then built a new empty
 * State and saved over it (#109).
 *
 * **A revision that is not in the port's format is the port's refusal too** (#311). This is where
 * every revision a page is ever served enters `app` from a read, so it is where the format
 * `isStateFileRevision` states is held to: an adapter that handed back the file's content, or a
 * path, as its revision would otherwise have it served to the page and carried back on the next
 * save. It is checked before the content is parsed, and the content is not handed out without
 * it, because content with no revision a save can honestly be based on is what #113 refuses.
 */
export async function readStateFile(
  workspace: Workspace,
  name: string,
): Promise<StateFileLoad> {
  let stored: { data: unknown; version: StateFileVersion } | undefined;
  try {
    stored = await workspace.readStateFile({ kind: "state", name });
  } catch (error) {
    if (error instanceof WorkspaceRefusedError) {
      return { refused: "workspace-refused", warnings: [] };
    }
    throw error;
  }
  if (stored === undefined) return { state: newState(), version: undefined, warnings: [] };

  // Each field read once, so what is checked is what is handed on: an adapter's object may be
  // anything, a getter answering one value to the check and another to the response included.
  const { data, version } = stored;
  if (!isStateFileRevision(version)) return { refused: "workspace-refused", warnings: [] };

  // a file is untrusted input whoever wrote it, so every read goes through the schema
  const parsed = parseStateFile(data);
  if (!parsed.state) return { refused: "state-file-unreadable", warnings: parsed.warnings, version };

  return { state: parsed.state, version, warnings: parsed.warnings };
}

/**
 * Applies one edit and saves.
 *
 * **Guarded on the revision the caller was looking at** (`docs/design.md`, "External
 * edits"). Two checks, and they answer different questions:
 *
 *   - here, before `apply` runs: is the student's *view* still current? An edit is a pure
 *     function of the State, so applying one to a State the student never saw produces a
 *     document nobody asked for — a Pick landing in a Variant someone else renamed. Their
 *     click meant something about what was on their screen, so a stale view is refused
 *     before the edit is applied rather than after it is written.
 *   - in the adapter, at the write: is the *file* still what was just read? Only the thing
 *     holding the file can answer that, and the window between this read and that write is
 *     real however short it is (`server/src/workspace.fs.ts`).
 *
 * The save is based on the revision this function read rather than on the one it was handed.
 * The two are equal by the time the check above has passed, and reading it from the file is
 * what makes that the *only* place a revision enters the write.
 *
 * `StateFileUnwritableError` is left to propagate rather than caught. It can only be
 * reached by a value the schema rejects, `apply` is a pure function over a `State` the
 * schema has already accepted, and the API validates every request body before a `State`
 * is built from it — so the writer's check is a redundant second line and not a domain
 * check. Turning it into a Warning would claim a student's edit was refused, and a
 * student's edit is never refused.
 */
export async function editStateFile(
  workspace: Workspace,
  name: string,
  editing: StateEditing,
  options: EditOptions,
): Promise<EditOutcome> {
  const status = await workspace.status();
  if (!status.ready) {
    return { kind: "refused", reason: "workspace-not-ready", warnings: [] };
  }

  const read = await readStateFile(workspace, name);
  const unreadable =
    "refused" in read && read.refused === "state-file-unreadable" && options.overUnreadable !== undefined;
  if ("refused" in read && !unreadable) {
    return { kind: "refused", reason: read.refused, warnings: read.warnings };
  }
  const loaded =
    "refused" in read ? { state: options.overUnreadable ?? newState(), version: read.version, warnings: read.warnings } : read;

  // The view the edit was made from is gone: another tab, Dropbox, git or an editor wrote
  // the file since. Refused rather than applied, and the caller reloads (#90).
  if (loaded.version !== options.basedOn) {
    return changedUnder(loaded.warnings, editing, unreadable ? undefined : loaded.state);
  }

  const previous = loaded.state;
  const next = editing.apply(previous);
  // an edit that changed nothing writes nothing: a save moves the Workspace's change
  // count, and a page reloading over an edit that did not happen is noise
  if (next === previous) {
    return {
      kind: "unchanged",
      state: previous,
      version: loaded.version,
      warnings: loaded.warnings,
    };
  }

  const save = writeStateFile(next, { basedOn: loaded.version });
  let version: StateFileVersion;
  try {
    version = await workspace.saveStateFile({ kind: "state", name }, save);
  } catch (error) {
    // The file changed between the read above and this write, which is the half of the
    // guard only the adapter can make. Distinct from a target it will not touch, and
    // checked first, because the two ask the student for different things.
    if (error instanceof StateFileChangedError) {
      // the State the edit would now meet is the one written in between, so it is read again;
      // a file that cannot be read now has nothing to report on
      const now = await readStateFile(workspace, name).catch(() => undefined);
      return changedUnder(loaded.warnings, editing, now === undefined || "refused" in now ? undefined : now.state);
    }
    // Before the base class it extends, or it would be worded as the State File's refusal.
    if (error instanceof BackupRefusedError) {
      return { kind: "refused", reason: "backup-refused", warnings: loaded.warnings };
    }
    if (error instanceof WorkspaceRefusedError) {
      return { kind: "refused", reason: "workspace-refused", warnings: loaded.warnings };
    }
    throw error;
  }

  // The revision the save hands back is held to the port's format as the one a read hands back
  // is (#311), and for the same reason: it is served to the page as what the next save is based
  // on. **The write may well have landed** — what is refused is passing on the adapter's account
  // of it, under a reason of its own that says so (#326), and the stack is told nothing, because a revision it cannot trust is no revision to
  // believe. The page's next read then meets the same adapter and is refused there too, or, if
  // that one is honest, sees a revision the stack did not write and starts it afresh.
  if (!isStateFileRevision(version)) {
    return { kind: "refused", reason: "save-revision-unreadable", warnings: loaded.warnings };
  }

  // Both revisions first, and on every save: the revision this edit found is how a stack
  // learns that somebody else wrote the file since its last one, and the revision it wrote is
  // what the stack has to believe next — even when this edit left it nothing to undo.
  options.history?.wrote({ basedOn: loaded.version, version });

  // pushed after the write and never before it: an edit that failed to save did not happen,
  // and an undo of it would write back a value the file never held
  const edit: StateEdit = { label: editing.label, at: Date.now(), previous: snapshotOf(previous) };
  // An edit that only set a preference is not on the stack: ADR-0013 keeps `settings` off
  // it, and an entry for one would undo to a document identical but for the language.
  if (!unreadable && movedOutsideSettings(previous, next)) options.history?.push(edit);

  return {
    kind: "saved",
    state: next,
    version,
    edit,
    warnings: loaded.warnings,
    ...(unreadable ? { replacedUnreadable: true as const } : {}),
  };
}

/** An edit that went through, saved or unchanged: the State it left and the revision the file holds. */
export type Landed = Extract<EditOutcome, { kind: "saved" | "unchanged" }>;

/**
 * `editStateFile`, then the answer a use case builds from what landed (#375). This is the one place
 * a use case that answers with a view turns the outcome into its result, so **a landed edit is never
 * answered with a 500 for a read that failed**: `answer` is handed the degrading reads
 * (`./reads.ts`), which cannot throw, and no use case has a flag of its own to remember.
 *
 * `unchanged` is answered exactly as `saved` is, because the answer is what hands the page the
 * revision its next save is based on — a page told nothing would have nothing to base it on.
 * A refusal is passed on as the use case's own refused result.
 *
 * **Nor for a view that throws** (#395): a throw from `answer`'s own computation after the edit
 * landed — the solver, a check — is answered `no-view`, the landed revision and Warnings without a
 * view, on a 200 the server marks `noView`. Every page reads that body as an edit that landed (#425):
 * it treats the revision on screen as spent, says the edit was saved, and re-reads for a view, so the
 * student is never told the edit failed.
 */
export async function editAndAnswer<Answer>(
  workspace: Workspace,
  name: string,
  editing: StateEditing,
  options: EditOptions,
  answer: (landed: Landed, reads: ViewReads) => Promise<Answer>,
): Promise<Answer | EditRefused | NoView> {
  const outcome = await editStateFile(workspace, name, editing, options);
  if (outcome.kind === "refused") return outcome;
  try {
    return await answer(outcome, degradingReads(workspace));
  } catch {
    return { kind: "no-view", version: outcome.version, warnings: outcome.warnings };
  }
}

/** An edit that landed and whose view could not be built (#395): what the file holds now, and no view. */
export type NoView = { kind: "no-view"; version: StateFileVersion | undefined; warnings: StateFileWarning[] };
