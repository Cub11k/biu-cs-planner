import { useEffect, useId, useRef, useState } from "react";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import type { NumberSettings, SettingsChange } from "../settings.ts";

/** What was typed in a field over the number the file holds: still being typed, confirmed, or sent. */
type Typed = { text: string; is: "typing" | "confirmed" | "sent" };

/** The count a student typed, or `undefined` for what is not a whole number of 0 or more. */
export function countOf(text: string): number | undefined {
  const count = /^\d+$/.test(text.trim()) ? Number(text) : undefined;
  return Number.isSafeInteger(count) ? count : undefined;
}

const NUMBERS = [
  { setting: "examSpacingDays", label: "settingsSpacing", about: "settingsSpacingAbout" },
  { setting: "creditLoadLimit", label: "settingsCreditLimit", about: "settingsCreditLimitAbout" },
] as const;

export type SettingsProps = {
  language: Language;
  /** What the State File holds, or `undefined` while that is not known: then no number is shown (#184). */
  held: NumberSettings | undefined;
  /** Changes one, or `undefined` for *not now*: see `SettingsUse.choose`. */
  onChange: ((change: SettingsChange) => void) | undefined;
  /** The shell is saying that the last change to a preference was not saved, or may not have been. */
  notSaved: boolean;
};

/**
 * The two numbers the checks go by (#542): Exam spacing and the credit load limit. They are saved as
 * the language is, off the undo stack (ADR-0013, ADR-0014), and the shell says what a refused save came to.
 */
export function Settings({ language, held, onChange, notSaved }: SettingsProps): React.JSX.Element {
  const headingId = useId();
  const [typed, setTyped] = useState<{ [K in keyof NumberSettings]?: Typed | undefined }>({});
  /** A number was due while a change was in flight, whose answer it waits for. */
  const waited = useRef(false);

  // an effect and not the press itself: another change may be in flight, and one goes out at a time
  useEffect(() => {
    const due = NUMBERS.filter(({ setting }) => {
      const field = typed[setting];
      return field !== undefined && field.is !== "typing" && countOf(field.text) !== undefined;
    });
    if (due.length === 0 || onChange === undefined) {
      waited.current = due.length > 0;
      return;
    }
    if (held === undefined) return;
    // sending one after a save that failed would take down the sentence about it
    const givenUp = waited.current && notSaved;
    waited.current = false;
    const next: typeof typed = {};
    let change: SettingsChange | undefined;
    for (const { setting } of due) {
      const { text, is } = typed[setting]!;
      const count = countOf(text)!;
      // answered, whatever the answer: the field shows what the file holds again
      if (is === "sent" || givenUp || count === held[setting]) next[setting] = undefined;
      else if (change === undefined) {
        next[setting] = { text, is: "sent" };
        change = { [setting]: count };
      }
    }
    // only over what this render saw: a student may have typed since, before this effect ran
    setTyped((now) => ({
      ...now,
      ...Object.fromEntries(Object.entries(next).filter(([setting]) => now[setting as keyof NumberSettings] === typed[setting as keyof NumberSettings])),
    }));
    if (change !== undefined) onChange(change);
  });

  return (
    <section aria-labelledby={headingId} data-settings className="mt-6">
      <h2 id={headingId} className="font-semibold">
        {t(language, "settingsHeading")}
      </h2>
      {NUMBERS.map(({ setting, label, about }) => (
        <NumberField
          key={setting}
          language={language}
          setting={setting}
          label={label}
          about={about}
          stored={held?.[setting]}
          typed={typed[setting]}
          onType={(text) => setTyped((now) => ({ ...now, [setting]: { text, is: "typing" } }))}
          onConfirm={() =>
            setTyped((now) => {
              const field = now[setting];
              return field?.is === "typing" ? { ...now, [setting]: { ...field, is: "confirmed" } } : now;
            })
          }
        />
      ))}
    </section>
  );
}

/** One of them. What is typed is confirmed by Enter or by leaving the field, and not before. */
function NumberField({
  language,
  setting,
  label,
  about,
  stored,
  typed,
  onType,
  onConfirm,
}: {
  language: Language;
  setting: keyof NumberSettings;
  label: StringKey;
  about: StringKey;
  stored: number | undefined;
  typed: Typed | undefined;
  onType: (text: string) => void;
  onConfirm: () => void;
}): React.JSX.Element {
  const id = useId();
  const refused = typed?.is === "confirmed" && countOf(typed.text) === undefined;
  return (
    <div className="mt-3">
      <label htmlFor={id}>{t(language, label)}</label>
      <p id={`${id}-about`} className="text-sm text-ink-soft">
        {t(language, about)}
      </p>
      <input
        id={id}
        data-setting={setting}
        // not `type="number"`, which hands over nothing for what is no number, and steps under a wheel
        inputMode="numeric"
        dir="ltr"
        autoComplete="off"
        value={typed?.text ?? stored ?? ""}
        disabled={stored === undefined}
        aria-invalid={refused}
        aria-describedby={refused ? `${id}-not ${id}-about` : `${id}-about`}
        onChange={(event) => onType(event.target.value)}
        onBlur={onConfirm}
        onKeyDown={(event) => event.key === "Enter" && onConfirm()}
        className="field mt-1 w-24"
      />
      {refused && (
        <p id={`${id}-not`} role="alert" data-setting-refused className="mt-1 text-[var(--not-saved)]">
          {t(language, "settingsNotACount")}
        </p>
      )}
    </div>
  );
}
