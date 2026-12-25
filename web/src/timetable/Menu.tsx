import { useId, useRef, type ReactNode } from "react";

/**
 * A button and the short list of rare actions it opens (#484). The browser's own popover: it closes on
 * Escape and on a press outside, gives the focus back to the button, and tells a screen reader whether
 * it is open. With no inset set it stands where it is in the document, which is right under its button.
 */
export function Menu({
  name,
  label,
  opener,
  openerClass,
  disabled = false,
  end = false,
  onClosed,
  children,
}: {
  /** `data-menu` on the button, for a test to find it by. */
  name: string;
  /** What the button is called, when what it shows does not say. */
  label?: string;
  opener: ReactNode;
  openerClass: string;
  disabled?: boolean;
  /** Under the button's end edge, for one near the end side of its pane. */
  end?: boolean;
  onClosed?: () => void;
  children: (close: () => void) => ReactNode;
}): React.JSX.Element {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  return (
    <div className={`menu ${end ? "is-end" : ""}`}>
      <button
        type="button"
        data-menu={name}
        popoverTarget={id}
        aria-label={label}
        title={label}
        disabled={disabled}
        className={openerClass}
      >
        {opener}
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        className="menu-panel"
        onToggle={(event) => {
          if (event.newState === "closed") onClosed?.();
        }}
      >
        {children(() => panel.current?.hidePopover())}
      </div>
    </div>
  );
}
