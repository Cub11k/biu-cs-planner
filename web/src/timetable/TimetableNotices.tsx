import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { unauthorizedSaid } from "../AppShell.tsx";
import { WorkspaceLink } from "../WorkspaceLink.tsx";
import type { Reapply, StateRefusal, TimetableResult } from "./picks.ts";

/** What the screen holds of the Timetable: nothing read yet, or the API's latest answer. */
export type TimetableState = { kind: "loading" } | TimetableResult;

/**
 * Why the API would not touch the State File, in words the student can act on. Exhaustive
 * against the contract, so a reason added to the API is a compile error here rather than a
 * sentence about an unreadable file shown for something else entirely.
 */
export const REFUSAL_STRING = {
  "workspace-not-ready": "workspaceNotReady",
  "state-file-unreadable": "picksUnreadable",
  "state-file-changed": "picksStale",
  // raised for a failed write as well as a read, so not `picksUnreadable` (#262)
  "workspace-refused": "picksRefused",
  // The State File read fine and the backup could not be made, so not `picksUnreadable` (#229).
  "backup-refused": "picksBackupRefused",
  // The save was made and its revision could not be read (#326): not `picksUnreadable`, which
  // says nothing changed. `settle` keeps the week and re-reads on it.
  "save-revision-unreadable": "saveUnconfirmed",
} as const satisfies Record<NonNullable<StateRefusal>, StringKey>;

/**
 * A click refused `state-file-changed`, said with what clicking again would now do (#104), and as
 * `picksStale` when the answer did not say.
 */
const STALE_SAID = {
  "still-possible": "picksStaleStillPossible",
  "already-done": "picksStaleAlreadyDone",
  "conflicts-now": "picksStaleConflicts",
} as const satisfies Record<Reapply, StringKey>;

export const staleSaid = (reapply: Reapply | undefined): StringKey =>
  reapply === undefined ? "picksStale" : STALE_SAID[reapply];

/**
 * The strip under the row of controls (#484): in one live region every account the screen owes the
 * student of what they just did, a click held, dropped or refused, and the shell's own notices. Each
 * stays until the next action. What was read of the Picks is said here for a screen reader alone, since
 * the week shows it, or says in its own place why there is none.
 */
export function TimetableNotices({
  language,
  tokenHeld,
  timetable,
  heldWaiting,
  heldEditCount,
  heldLost,
  staleSave,
  onReapply,
  planDiffStale,
  madeIn,
  unknownSave,
  readsKept,
  undoWaitsForRead,
  notices,
}: {
  language: Language;
  tokenHeld: boolean;
  timetable: TimetableState;
  /** That clicks are held for the first Timetable answer. */
  heldWaiting: boolean;
  heldEditCount: number;
  heldLost: boolean;
  /** The sentence for a click refused because the file had changed, while it is the account owed. */
  staleSave: StringKey | undefined;
  /** Re-sends a refused Pick that would still work (#409), while that is offered. */
  onReapply: (() => void) | undefined;
  planDiffStale: boolean;
  /** That a suggestion made a Variant in a Semester not shown (#584). */
  madeIn: string | undefined;
  unknownSave: StringKey | undefined;
  readsKept: number;
  /** Why undo and redo are off until a re-read lands, while the week shown is one kept (#345, #440). */
  undoWaitsForRead: StringKey | undefined;
  notices: React.ReactNode;
}): React.JSX.Element {
  const picks = picksNotice(language, timetable, tokenHeld);
  return (
    // A live region, because every sentence in it is an account of something the student cannot
    // otherwise tell happened. Nothing moves focus and a `mixed` tile does not change state when
    // clicked, so without this a screen-reader user's click is silently dropped, which is the failure
    // #111 is about, for them.
    <div role="status" tabIndex={-1} className="notice-strip">
      {picks === undefined ? null : <span className="sr-only">{picks}</span>}
      {/* only while it is true: once the answer is served the click is being saved
          rather than waiting, and the ink it produces is its own account */}
      {heldWaiting && timetable.kind !== "served" && <span>{t(language, "picksHeld")}</span>}
      {/* an edit waiting for a re-read, or behind others that did (#334, #345, #440) */}
      {heldEditCount > 0 && <span>{t(language, "picksHeldForReread")}</span>}
      {heldLost && <span>{t(language, "picksHeldLost")}</span>}
      {staleSave !== undefined && <span>{t(language, staleSave)}</span>}
      {onReapply !== undefined && (
        <button
          type="button"
          data-reapply
          onClick={(event) => {
            // the press takes the button away, and focus would fall to the top of the page
            event.currentTarget.parentElement?.focus();
            onReapply();
          }}
          className="button"
        >
          {t(language, "picksReapply")}
        </button>
      )}
      {planDiffStale && <span>{t(language, "planDiffStale")}</span>}
      {madeIn !== undefined && <span>{madeIn}</span>}
      {unknownSave !== undefined && <span>{t(language, unknownSave)}</span>}
      {/* the week is the last one read, kept over an answer nobody could read (#218) */}
      {readsKept > 0 && timetable.kind === "served" && <span>{t(language, "picksReadStale")}</span>}
      {/* the file has moved or may have, so the revision of the week shown is spent */}
      {undoWaitsForRead !== undefined && timetable.kind === "served" && <span>{t(language, undoWaitsForRead)}</span>}
      {/* the shell's own: the last press of undo or redo, the last preference */}
      {notices}
    </div>
  );
}

/**
 * Why there is no week, where it would have been drawn (#484), with the way to the Workspace screen when
 * the fix is there.
 */
export function WeekUnread({
  language,
  tokenHeld,
  timetable,
  link = true,
}: {
  language: Language;
  tokenHeld: boolean;
  /** `false` where the reason is said and the way there is somewhere else. */
  link?: boolean;
  timetable: Exclude<TimetableState, { kind: "loading" | "served" }>;
}): React.JSX.Element {
  const fixedInWorkspace =
    timetable.kind === "refused" &&
    (timetable.reason === undefined ||
      timetable.reason === "state-file-unreadable" ||
      timetable.reason === "workspace-not-ready");
  return (
    <div data-week-unread="" className="flex flex-col items-start gap-2.5 px-6 py-7">
      <p>{picksNotice(language, timetable, tokenHeld)}</p>
      {link && fixedInWorkspace && <WorkspaceLink language={language} />}
    </div>
  );
}

/**
 * What the screen says about the Picks — and what it does **not** say.
 *
 * Only a served answer knows how many Picks there are. Falling back to an empty list and
 * counting that would put "Nothing picked yet" on screen for a server that is not
 * answering, which is an affirmative false statement about a student's own data: their
 * Picks are on disk and this page simply cannot see them. Each of the other four answers
 * says what it actually is, as the Catalog half of this screen already does.
 *
 * **The rule this is one case of (#184): the screen never makes an affirmative statement about a
 * student's data from an answer that carries none.** Data the page had read is kept and labelled
 * stale; data it never read is never drawn as known. The Course list says once that the Picks are
 * unread (#119), and the Clashes' `[]` holds only by the invariant written beside it (#120).
 */
function picksNotice(
  language: Language,
  timetable: TimetableState,
  tokenHeld: boolean,
): string | undefined {
  switch (timetable.kind) {
    // the first read is in flight and there is nothing honest to say yet
    case "loading":
      return undefined;
    case "unreachable":
      return t(language, "apiUnreachable");
    case "unauthorized":
      return unauthorizedSaid(language, tokenHeld);
    // An answer that arrived and could not be read. Not `picksUnreadable`: that sentence says
    // the saved Picks could not be read, and nothing about an unparseable body says the State
    // File was reached at all (#171). `no-view` answers an edit alone, and a read answered with
    // one brought no Picks.
    case "unreadable-answer":
    case "no-view":
      return t(language, "picksAnswerUnreadable");
    case "refused":
      return t(
        language,
        // no reason, and a read: an edit refused with none never replaces the week (`settle`, #436)
        timetable.reason === undefined ? "picksUnreadable" : REFUSAL_STRING[timetable.reason],
      );
    case "served":
      return picksSaid(language, timetable.picks.length);
  }
}

/** One Pick is not "1 groups picked", and Hebrew's singular is a different word again. */
function picksSaid(language: Language, count: number): string {
  if (count === 0) return t(language, "picksNone");
  return count === 1 ? t(language, "picksCountOne") : t(language, "picksCount", { count });
}
