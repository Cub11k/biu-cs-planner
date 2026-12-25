import { useEffect, useId, useRef, useState } from "react";
import { t, type Language } from "./i18n/strings.ts";
import { ICON, ICON_BUTTON } from "./HistoryControls.tsx";
import { SchemeControl, SEGMENT, SEGMENTS } from "./SchemeControl.tsx";

const LANGUAGES = [
  ["en", "languageEnglish"],
  ["he", "languageHebrew"],
] as const;

/**
 * The one menu at the end of the top bar (#483), for what is rarely needed: the language, the colour
 * scheme and, as its children, links to the screens the navigation leaves out.
 *
 * A disclosure and not an ARIA `menu`: it holds buttons and links, each reached by Tab. Escape and
 * following a link close it and put the focus back on its button; a press outside it only closes it.
 */
export function SettingsMenu({
  language,
  onLanguage,
  children,
}: {
  language: Language;
  /** `undefined` for *not now*: see `AppShellProps.onLanguage`. */
  onLanguage: ((language: Language) => void) | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const languageId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    // on the document: a language chosen disables its button while it is saved, which drops the focus
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div
      ref={root}
      className="relative"
      // focus moved on to the page, so the panel is not left over it; a press on nothing moves it nowhere
      onBlur={(event) => {
        if (event.relatedTarget !== null && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        data-menu
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={t(language, "menu")}
        title={t(language, "menu")}
        onClick={() => setOpen(!open)}
        className={`${ICON_BUTTON} ${open ? "bg-hint" : ""}`}
      >
        <svg {...ICON}>
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      {open && (
        <div
          id={panelId}
          data-menu-panel
          className="absolute end-0 top-full z-20 mt-1.5 min-w-58 rounded-lg border border-rule bg-paper p-1.5 shadow-lg"
        >
          <p id={languageId} className="px-2.5 pt-2 pb-1 text-sm text-ink-soft">
            {t(language, "languageLabel")}
          </p>
          <div role="group" aria-labelledby={languageId} className={SEGMENTS}>
            {LANGUAGES.map(([which, name]) => (
              <button
                key={which}
                type="button"
                data-language={which}
                lang={which}
                aria-pressed={which === language}
                // `disabled` and not `aria-disabled`: a switch that cannot be honoured is not a thing to
                // tab to and be refused by
                disabled={onLanguage === undefined}
                // the State File keeps the choice (#115, ADR-0014), so the one already made is not a save
                onClick={() => which !== language && onLanguage?.(which)}
                className={SEGMENT}
              >
                {t(language, name)}
              </button>
            ))}
          </div>
          <SchemeControl language={language} />
          <hr className="my-1.5 border-rule" />
          <div onClick={(event) => {
              if (!(event.target instanceof HTMLAnchorElement)) return;
              setOpen(false);
              button.current?.focus();
            }}>{children}</div>
        </div>
      )}
    </div>
  );
}
