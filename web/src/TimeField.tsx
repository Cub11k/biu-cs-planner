import { useId, useRef, useState } from "react";
import { t, type Language } from "./i18n/strings.ts";
import { formatClock } from "./timetable/week.ts";
import { typedClock } from "./when.ts";

/** What the list offers. Any other minute is typed. */
const HALF_HOURS = Array.from({ length: 48 }, (_, index) => formatClock(index * 30));

/**
 * A field for a time of day (#579), always in 24 hours: the browser's own draws them in the browser's
 * locale. It is typed in, or chosen from a list of half hours in the look of a `Menu`, which is the
 * browser's popover too: no dialog clips it, and Escape closes it and not the dialog around it.
 *
 * `onChange` is told the time once the field is left or Enter is pressed: `hh:mm`, or nothing for an
 * empty field and for what is not a time, which stays in the field with what to write said under it.
 */
export function TimeField({
  language,
  label,
  value,
  onChange,
  required = false,
  className = "",
  ...input
}: {
  language: Language;
  label: string;
  value: string;
  onChange: (clock: string) => void;
  /** An empty field is then no answer either. */
  required?: boolean;
  className?: string;
  name?: string;
  [mark: `data-${string}`]: string;
}): React.JSX.Element {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  /** What is typed and not taken yet, or was refused. */
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [refused, setRefused] = useState(false);
  const [open, setOpen] = useState(false);
  /** The time the arrows are at, which Enter takes. */
  const [active, setActive] = useState<string | undefined>(undefined);

  const isOpen = (): boolean => list.current!.matches(":popover-open");
  const hide = (): void => list.current!.hidePopover();
  /** In the list alone: `scrollIntoView` would move the dialog under it too. */
  const scrollTo = (time: string): void => {
    const option = list.current!.children[HALF_HOURS.indexOf(time)] as HTMLElement;
    list.current!.scrollTop = option.offsetTop - (list.current!.clientHeight - option.offsetHeight) / 2;
  };
  /** Opens it at the time in the field, or at the hour the first classes start. */
  const show = (byArrow: boolean): void => {
    const now = typedClock(typed ?? value);
    const near = now === undefined ? "08:00" : `${now.slice(0, 3)}${now.slice(3) < "30" ? "00" : "30"}`;
    if (!isOpen()) list.current!.showPopover();
    setActive(byArrow || near === now ? near : undefined);
    scrollTo(near);
  };

  const take = (time: string): void => {
    setTyped(undefined);
    setRefused(false);
    hide();
    onChange(time);
  };
  const leave = (): void => {
    hide();
    if (typed === undefined) return;
    const time = typedClock(typed);
    if (time !== undefined || (typed.trim() === "" && !required)) return take(time ?? "");
    setRefused(true);
    onChange("");
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen() || active === undefined) return show(true);
      const next = HALF_HOURS.indexOf(active) + (event.key === "ArrowDown" ? 1 : -1);
      const time = HALF_HOURS.at(next % HALF_HOURS.length)!;
      setActive(time);
      scrollTo(time);
    } else if (event.key === "Enter") {
      if (!isOpen() || active === undefined) return leave();
      // taken and not submitted: the next Enter is the form's
      event.preventDefault();
      take(active);
    }
  };

  return (
    <div className={`time-field ${className}`}>
      <label>
        {label}
        <span className="field">
          <input
            {...input}
            type="text"
            // digits are enough to write a time, and a phone then shows its number keys
            inputMode="numeric"
            autoComplete="off"
            dir="ltr"
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="none"
            aria-activedescendant={open && active !== undefined ? `${id}-${active}` : undefined}
            aria-required={required || undefined}
            aria-invalid={refused || undefined}
            aria-describedby={refused ? `${id}-refused` : undefined}
            value={typed ?? value}
            onChange={(event) => {
              hide();
              setRefused(false);
              setTyped(event.target.value);
            }}
            onClick={() => show(false)}
            onKeyDown={onKeyDown}
            onBlur={leave}
          />
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m4 6 4 4 4-4" />
          </svg>
        </span>
      </label>
      <ul
        ref={list}
        id={`${id}-list`}
        role="listbox"
        aria-label={label}
        popover="auto"
        // a list that scrolls is a stop for Tab of its own, and the arrows already reach all of it
        tabIndex={-1}
        className="menu-panel"
        onToggle={(event) => setOpen(event.newState === "open")}
        // the focus stays in the field, which would else close the list under the pointer
        onMouseDown={(event) => event.preventDefault()}
      >
        {HALF_HOURS.map((time) => (
          <li
            key={time}
            id={`${id}-${time}`}
            role="option"
            aria-selected={time === value}
            className={`menu-item ${time === active ? "is-active" : ""}`}
            onClick={() => take(time)}
          >
            {time}
          </li>
        ))}
      </ul>
      {/* there before it has anything to say, since a live region that arrives with its text may go unread */}
      <span id={`${id}-refused`} role="alert" className="time-refused">
        {refused && t(language, "timeNotRead")}
      </span>
    </div>
  );
}
