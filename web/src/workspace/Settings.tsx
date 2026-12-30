import { useEffect, useId, useState } from "react";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import type { NumberSettings, SettingsChange } from "../settings.ts";

/** What was typed in a field over the number the file holds: still being typed, confirmed, or sent. */
type Typed = { text: string; is: "typing" | "confirmed" | "sent" };

/** The count a student typed, or `undefined` for what is not a whole number of 0 or more. */
export function countOf(text: string): number | undefined {
  const count = /^\d+$/.test(text.trim()) ? Number(text) : undefined;
  return Number.isSafeInteger(count) ? count : undefined;
}

export type SettingsProps = {
  language: Language;
  /** What the State File holds, or `undefined` while that is not known: then no number is shown (#184). */
  held: NumberSettings | undefined;
  /** Changes one, or `undefined` for *not now*: see `SettingsUse.choose`. */
  onChange: ((change: SettingsChange) => void) | undefined;
};

/**
 * The two numbers the checks go by (#542): Exam spacing and the credit load limit. They are saved as
 * the language is, off the undo stack (ADR-0013, ADR-0014), and the shell says what a refused save came to.
 */
export function Settings(props: SettingsProps): React.JSX.Element {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} data-settings className="mt-6">
      <h2 id={headingId} className="font-semibold">
        {t(props.language, "settingsHeading")}
      </h2>
      <NumberField {...props} setting="examSpacingDays" label="settingsSpacing" about="settingsSpacingAbout" />
      <NumberField {...props} setting="creditLoadLimit" label="settingsCreditLimit" about="settingsCreditLimitAbout" />
    </section>
  );
}

/** One of them. What is typed is sent once Enter or leaving the field confirms it, and not before. */
function NumberField({
  language,
  held,
  onChange,
  setting,
  label,
  about,
}: SettingsProps & { setting: keyof NumberSettings; label: StringKey; about: StringKey }): React.JSX.Element {
  const id = useId();
  const [typed, setTyped] = useState<Typed | undefined>(undefined);
  const stored = held?.[setting];
  const refused = typed?.is === "confirmed" && countOf(typed.text) === undefined;

  // an effect and not the press itself: the other field's save may be in flight, and this waits for it
  useEffect(() => {
    if (typed === undefined || typed.is === "typing" || refused || stored === undefined || onChange === undefined) return;
    const count = countOf(typed.text);
    // answered, whatever the answer: the field shows what the file holds again
    if (typed.is === "sent" || count === stored) return setTyped(undefined);
    setTyped({ ...typed, is: "sent" });
    onChange({ [setting]: count });
  });

  const confirm = (): void => setTyped((now) => (now?.is === "typing" ? { ...now, is: "confirmed" } : now));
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
        onChange={(event) => setTyped({ text: event.target.value, is: "typing" })}
        onBlur={confirm}
        onKeyDown={(event) => event.key === "Enter" && confirm()}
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
