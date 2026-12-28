import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { t, type Language } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";

/**
 * A modal dialog over the Timetable (#484), drawn for as long as it is rendered. The browser's own
 * `<dialog>`: it keeps the focus inside, closes on Escape and gives the focus back to what opened it.
 * The element marked `data-autofocus` has the focus first; the close button, when none is.
 */
export function Dialog({
  language,
  title,
  onClose,
  children,
  ...marks
}: {
  language: Language;
  title: string;
  onClose: () => void;
  children: ReactNode;
  [mark: `data-${string}`]: string;
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    element?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    // closed before it is taken away, which is what gives the focus back
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={onClose} className="dialog" {...marks}>
      <header className="dialog-head">
        <h2 id={titleId} className="min-w-0 flex-1 text-lg font-semibold">
          {whole(title)}
        </h2>
        <button type="button" data-dialog-close="" aria-label={t(language, "dialogClose")} onClick={onClose} className="icon-button">
          <span aria-hidden="true">✕</span>
        </button>
      </header>
      <div className="p-4">{children}</div>
    </dialog>
  );
}
