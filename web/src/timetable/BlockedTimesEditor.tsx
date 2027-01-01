import { useEffect, useId, useRef, useState } from "react";
import { t, type Language } from "../i18n/strings.ts";
import { TimeField } from "../TimeField.tsx";
import { typedClock } from "../when.ts";
import type { Day, Semester } from "./catalog.ts";
import type { BlockedRange } from "./blockedTimes.ts";
import type { BlockedTime, BlockedTimeWarning } from "./picks.ts";
import { Dialog } from "./Dialog.tsx";
import { focusWhenLost } from "./focus.ts";
import { Menu } from "./Menu.tsx";
import { SEMESTER_STRING, SEMESTERS } from "./SemesterMenu.tsx";
import { WEEK_DAYS } from "./week.ts";

/** Every Day a Blocked Time can fall on: the week, and Friday, which it brings onto the grid. */
const DAYS: readonly Day[] = [...WEEK_DAYS, "friday"];

export type BlockedTimesEditorProps = {
  language: Language;
  /** The Semester shown, which the copy control offers the other two of. */
  semester: Semester;
  /** The Semester's Blocked Times, or `undefined` while the State File has not been read. */
  blockedTimes: readonly BlockedTime[] | undefined;
  warnings: readonly BlockedTimeWarning[];
  /**
   * The edits, or `undefined` for *not now* — there is no revision to base a save on — in which
   * case every control that would write is disabled.
   */
  edits:
    | {
        /** Each answered with whether the save landed, which is what closes the form (#324). */
        add: (range: BlockedRange) => Promise<FormAnswer>;
        /** `was` is the Blocked Time the form was opened on: nothing is sent once `index` is another's (#453). */
        replace: (index: number, was: BlockedTime, range: BlockedRange) => Promise<FormAnswer>;
        remove: (index: number) => void;
        copyTo: (semester: Semester) => void;
      }
    | undefined;
  /** An edit waits for the Timetable to be read again, which the form says over a save of its own. */
  waiting: boolean;
};

/**
 * What became of a save the form sent: it landed, or it did not and `said` is why — `undefined`
 * when there is nothing to say beyond what the screen's own notices already say.
 */
export type FormAnswer = { landed: true } | { landed: false; said: string | undefined };

const EMPTY: BlockedRange = { day: "sunday", start: "08:00", end: "10:00", label: "" };

/**
 * The Semester's Blocked Times (#282, #484), which the screen calls time to keep free: pressing one
 * edits it, and beside "Add" they can all be copied to another Semester.
 *
 * The form is a dialog of ordinary fields, so it needs no mouse. The student types one range; a range
 * that ends before it starts wraps past midnight, and the server stores it as two rows (GLOSSARY.md,
 * Blocked Time) — this form does not need to know that rule, and the list then shows both rows,
 * which is the truth about what was stored.
 */
export function BlockedTimesEditor({
  language,
  semester,
  blockedTimes,
  warnings,
  edits,
  waiting,
}: BlockedTimesEditorProps): React.JSX.Element {
  /** The form: closed, a new Blocked Time, or the one at this position, as it was when opened. */
  const [editing, setEditing] = useState<"new" | { index: number; was: BlockedTime } | undefined>(undefined);
  const [range, setRange] = useState<BlockedRange>(EMPTY);
  /** Why the last save from the form did not land, shown beside it until the next try. */
  const [notSaved, setNotSaved] = useState<string | undefined>(undefined);
  /** A save from the form is in flight, so a second press cannot send it twice. */
  const [saving, setSaving] = useState(false);
  const headingId = useId();
  const section = useRef<HTMLElement>(null);
  /** The row to give the focus to once its form closes: an edit draws a new row, with a new button. */
  const edited = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (editing !== undefined || edited.current === undefined) return;
    section.current?.querySelector<HTMLElement>(`[data-blocked-row="${edited.current}"] button`)?.focus();
    edited.current = undefined;
  }, [editing]);
  /** The row whose removal was pressed, and how many there were: its button leaves with it (#493). */
  const removed = useRef<{ index: number; of: number } | undefined>(undefined);
  useEffect(() => {
    if (removed.current === undefined || blockedTimes === undefined || blockedTimes.length >= removed.current.of) return;
    const next = Math.min(removed.current.index, blockedTimes.length - 1);
    removed.current = undefined;
    focusWhenLost(
      // the button that opens the row and names it, and not the one that would remove it too
      section.current?.querySelector<HTMLElement>(`[data-blocked-row="${next}"] [data-blocked-action="edit"]`),
      section.current?.querySelector<HTMLElement>('[data-blocked-action="new"]'),
    );
  }, [blockedTimes]);

  const open = (index?: number): void => {
    const held = index === undefined ? undefined : blockedTimes?.[index];
    setRange(
      held === undefined
        ? EMPTY
        : { day: held.day, start: held.start, end: held.end, label: held.label },
    );
    setEditing(index === undefined || held === undefined ? "new" : { index, was: held });
    setNotSaved(undefined);
  };

  /**
   * The form closes only once the answer says the save landed (#324). Closing it as the request
   * left lost what the student typed whenever the save was then refused — a stale revision is the
   * ordinary way — so it stays open with its input, and says why beside it.
   */
  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (edits === undefined || editing === undefined) return;
    // from the fields and not from `range`: a press that moves no focus leaves a time typed and not taken
    const fields = event.currentTarget.elements;
    const [from, until] = ["start", "end"].map((name) => fields.namedItem(name) as HTMLInputElement) as [HTMLInputElement, HTMLInputElement];
    const [start, end] = [typedClock(from.value), typedClock(until.value)];
    if (start === undefined || end === undefined) {
      const wrong = start === undefined ? from : until;
      // left, so that it says what is wrong with it, and gone back to
      wrong.blur();
      wrong.focus();
      return;
    }
    const typed = { ...range, start, end };
    const sent = editing === "new" ? edits.add(typed) : edits.replace(editing.index, editing.was, typed);
    setSaving(true);
    setNotSaved(undefined);
    void sent.then((answer) => {
      setSaving(false);
      if (answer.landed) {
        edited.current = editing === "new" ? undefined : editing.index;
        setEditing(undefined);
      } else setNotSaved(answer.said ?? "");
    });
  };

  const saidOf = (blocked: BlockedTime): string => blocked.label || t(language, "blockedUnlabelled");
  const kept = blockedTimes !== undefined && blockedTimes.length > 0;
  return (
    <section ref={section} aria-labelledby={headingId} data-blocked-times="">
      <div className="side-heading">
        <h2 id={headingId} className="flex-1">
          {t(language, "blockedHeading")}
        </h2>
        {kept && (
          <Menu
            name="copy-blocked"
            opener={t(language, "blockedCopy")}
            openerClass="link-button text-sm"
            disabled={edits === undefined}
            end
          >
            {(close) =>
              SEMESTERS.filter((other) => other !== semester).map((other) => (
                <button
                  key={other}
                  type="button"
                  data-blocked-action="copy"
                  data-copy-to={other}
                  onClick={() => {
                    close();
                    edits?.copyTo(other);
                  }}
                  className="menu-item"
                >
                  {t(language, SEMESTER_STRING[other])}
                </button>
              ))
            }
          </Menu>
        )}
        <button
          type="button"
          data-blocked-action="new"
          aria-describedby={headingId}
          disabled={edits === undefined}
          onClick={() => open()}
          className="link-button text-sm"
        >
          {t(language, "blockedAdd")}
        </button>
      </div>

      {blockedTimes !== undefined && blockedTimes.length === 0 && (
        <p className="text-sm text-ink-soft">{t(language, "blockedNone")}</p>
      )}
      {kept && (
        <ul>
          {blockedTimes.map((blocked, index) => (
            <li
              // by what it is and not its place alone: a button pressed again must never be another's (#453)
              key={`${index}:${blocked.day}:${blocked.start}`}
              className="flex items-center gap-1 text-sm"
              data-blocked-row={index}
            >
              <button
                type="button"
                data-blocked-action="edit"
                title={t(language, "blockedEdit", { what: saidOf(blocked) })}
                disabled={edits === undefined}
                onClick={() => open(index)}
                className="menu-item min-w-0 flex-1"
              >
                {saidOf(blocked)}, {t(language, blocked.day)}{" "}
                <bdi dir="ltr">
                  {blocked.start}–{blocked.end}
                </bdi>
                {warnings.some((warning) => warning.index === index) && (
                  <span className="tag is-warn ms-1.5">{t(language, "blockedDoesNotAdvance")}</span>
                )}
              </button>
              <button
                type="button"
                data-blocked-action="remove"
                aria-label={t(language, "blockedRemove", { what: saidOf(blocked) })}
                disabled={edits === undefined}
                onClick={() => {
                  removed.current = { index, of: blockedTimes.length };
                  edits?.remove(index);
                }}
                className="icon-button"
              >
                <span aria-hidden="true">✕</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing !== undefined && (
        <Dialog
          language={language}
          title={t(language, editing === "new" ? "blockedNewTitle" : "blockedEditTitle")}
          onClose={() => setEditing(undefined)}
          data-blocked-dialog=""
        >
          <form onSubmit={submit} className="blocked-form flex flex-col items-start gap-3.5">
            {/* there before it has anything to say, since a live region that arrives with its text may go unread */}
            <div role="alert">
              {notSaved !== undefined && (
                <p className="blocked-not-saved" data-blocked-not-saved="">
                  {t(language, "blockedNotSaved")} {notSaved}
                </p>
              )}
              {saving && waiting && <p data-blocked-waiting="">{t(language, "picksHeldForReread")}</p>}
            </div>
            <label className="w-full">
              {t(language, "blockedLabel")}
              <input
                data-autofocus=""
                data-blocked-field="label"
                value={range.label}
                maxLength={200}
                onChange={(event) => setRange({ ...range, label: event.target.value })}
                className="field block w-full"
              />
            </label>
            <div className="flex flex-wrap gap-3">
              <label>
                {t(language, "blockedDay")}
                <select
                  data-blocked-field="day"
                  value={range.day}
                  onChange={(event) => setRange({ ...range, day: event.target.value as Day })}
                  className="field block"
                >
                  {DAYS.map((day) => (
                    <option key={day} value={day}>
                      {t(language, day)}
                    </option>
                  ))}
                </select>
              </label>
              {/* kept beside each other where the Day has no room with them */}
              <div className="flex gap-3">
                <TimeField
                  language={language}
                  label={t(language, "blockedStart")}
                  name="start"
                  data-blocked-field="start"
                  required
                  value={range.start}
                  onChange={(start) => setRange({ ...range, start })}
                  className="w-28"
                />
                <TimeField
                  language={language}
                  label={t(language, "blockedEnd")}
                  name="end"
                  data-blocked-field="end"
                  required
                  value={range.end}
                  onChange={(end) => setRange({ ...range, end })}
                  className="w-28"
                />
              </div>
            </div>
            <p className="text-sm text-ink-soft">{t(language, "blockedWrapHint")}</p>
            <span className="flex gap-2">
              <button
                type="submit"
                data-blocked-action="save"
                disabled={saving || edits === undefined}
                className="button is-main"
              >
                {t(language, "blockedSave")}
              </button>
              <button
                type="button"
                // a time field is left by the press, and what it then says under it would move this button away
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setEditing(undefined)}
                className="button"
              >
                {t(language, "blockedCancel")}
              </button>
            </span>
          </form>
        </Dialog>
      )}
    </section>
  );
}
