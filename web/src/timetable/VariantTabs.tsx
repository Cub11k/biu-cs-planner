import { useRef, useState } from "react";
import { DIRECTION, t, type Language } from "../i18n/strings.ts";
import { Menu } from "./Menu.tsx";
import type { VariantTab } from "./picks.ts";

export type VariantTabsProps = {
  language: Language;
  /** Every Variant of the Timetable, in file order. */
  variants: readonly VariantTab[];
  /**
   * The Variant on the week, or `undefined` while the Timetable has not been read: its name, and
   * its position among `variants` — which is what tells two of one name apart (#322).
   */
  shown: { name: string; position: number | undefined } | undefined;
  onShow: (name: string, position: number) => void;
  /**
   * The id of the element the tabs control — the week (#324). Each tab names it in
   * `aria-controls`, and the panel names the selected tab back with `aria-labelledby`, using the
   * tab's id from `variantTabId`.
   */
  panelId: string;
  /**
   * The edits, or `undefined` for *not now* — the State File has not been read, or there is no
   * revision to base a save on — in which case every control that would write is disabled rather
   * than a button that sends a save which cannot succeed.
   */
  edits:
    | {
        create: () => void;
        duplicate: () => void;
        rename: (name: string) => void;
        remove: () => void;
        makePrimary: () => void;
        /** Marking the tab shown as the one registered with (#297): the screen asks first. */
        markRegistered: () => void;
        unmarkRegistered: () => void;
      }
    | undefined;
};

/**
 * Which tab is the one shown: the one at the position the answer named while it carries the name,
 * and otherwise the first of that name — so with two Variants of one name exactly one tab is
 * selected, and each can be (#322).
 */
export function shownTabIndex(
  variants: readonly VariantTab[],
  shown: { name: string; position: number | undefined } | undefined,
): number {
  if (shown === undefined) return -1;
  if (shown.position !== undefined && variants[shown.position]?.name === shown.name) {
    return shown.position;
  }
  return variants.findIndex((variant) => variant.name === shown.name);
}

/**
 * Where an arrow key moves the focus in a row of `count` tabs: the visual direction, so in Hebrew
 * the right arrow goes to the tab on the right, which is the previous one; Home and End go to the
 * ends. `undefined` for any other key.
 */
function tabKeyTarget(language: Language, from: number, count: number, key: string): number | undefined {
  const forward = DIRECTION[language] === "rtl" ? "ArrowLeft" : "ArrowRight";
  const backward = DIRECTION[language] === "rtl" ? "ArrowRight" : "ArrowLeft";
  const last = count - 1;
  if (key === forward) return from === last ? 0 : from + 1;
  if (key === backward) return from === 0 ? last : from - 1;
  if (key === "Home") return 0;
  if (key === "End") return last;
  return undefined;
}

/** The id of the tab at this position, for the panel's `aria-labelledby`. */
export const variantTabId = (panelId: string, index: number): string => `${panelId}-tab-${index}`;

/**
 * The Variant tabs above the week, and the menu of everything else a Variant can have done to it
 * (#281, #484; docs/design.md, "Screens").
 *
 * Choosing a tab is view state in the page and never a State File edit: it asks the API for that
 * Variant and nothing is written. Every other control here is an ordinary edit through the one
 * guarded writer, which is why each is one undo step and why a stale page has it refused.
 *
 * A tab list with a roving `tabIndex`: one Tab stop for the whole row, the arrow keys move between
 * tabs — the visual direction, so in Hebrew the right arrow goes to the tab on the right, which is
 * the previous one — and Enter or Space shows the tab focused. Switching is manual rather than on
 * focus, because showing a Variant asks the server, and arrowing past three tabs should not ask
 * three times.
 */
export function VariantTabs({
  language,
  variants,
  shown,
  onShow,
  panelId,
  edits,
}: VariantTabsProps): React.JSX.Element {
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);

  const shownAt = shownTabIndex(variants, shown);
  const current = shownAt === -1 ? undefined : variants[shownAt];
  const focusable = Math.max(0, shownAt);

  const moveFocus = (from: number, key: string): void => {
    const to = tabKeyTarget(language, from, variants.length, key);
    if (to !== undefined) tabs.current[to]?.focus();
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {variants.length > 0 && (
        <div role="tablist" aria-label={t(language, "variantTabs")} className="segments">
          {variants.map((variant, index) => {
            const selected = index === shownAt;
            return (
              <button
                // two Variants can share a name, which is a Warning and not something to crash on
                key={`${index}:${variant.name}`}
                ref={(element) => {
                  tabs.current[index] = element;
                }}
                type="button"
                role="tab"
                id={variantTabId(panelId, index)}
                aria-controls={panelId}
                aria-selected={selected}
                tabIndex={index === focusable ? 0 : -1}
                data-variant={variant.name}
                data-primary={variant.primary}
                onClick={() => onShow(variant.name, index)}
                onKeyDown={(event) => moveFocus(index, event.key)}
                className={`variant-tab ${selected ? "is-selected" : ""}`}
              >
                {/* isolated: a student's own name, in either script, inside the UI's direction */}
                <bdi>{variant.name}</bdi>
                {variant.primary && (
                  <span className="variant-primary ms-1.5 text-xs">
                    {t(language, "variantPrimaryMark")}
                  </span>
                )}
                {/* the Variant the student registered with (#297): a fact about it, as primary is */}
                {variant.registered === true && (
                  <span className="variant-registered ms-1.5 text-xs" data-registered-mark="">
                    {t(language, "variantRegisteredMark")}
                  </span>
                )}
                {/* a Group picked in it has moved or is gone (#586) */}
                {(["moved", "gone"] as const).map(
                  (kind) =>
                    variant[kind] === true && (
                      <span key={kind} className="tag is-warn ms-1.5 px-1.5 text-xs" data-variant-change={kind}>
                        {t(language, kind === "moved" ? "variantMoved" : "variantGone")}
                      </span>
                    ),
                )}
              </button>
            );
          })}
        </div>
      )}

      <Menu
        name="variant"
        label={t(language, "variantMenu")}
        opener={<span aria-hidden="true">⋯</span>}
        openerClass="icon-button"
        disabled={edits === undefined}
      >
        {(close) => {
          const item = (
            action: string,
            said: string,
            press: (() => void) | undefined,
            look = "",
          ): React.JSX.Element => (
            <button
              type="button"
              data-variant-action={action}
              disabled={edits === undefined || press === undefined}
              onClick={() => {
                close();
                press?.();
              }}
              className={`menu-item ${look}`}
            >
              {said}
            </button>
          );
          // all but the first act on the tab shown, so there has to be one
          const on = current === undefined ? undefined : edits;
          return (
            <>
              {item("create", t(language, "variantNew"), edits?.create)}
              {item("duplicate", t(language, "variantDuplicate"), on?.duplicate)}
              <div className="menu-section">
                {current !== undefined && (
                  // a fresh field for another tab, and for one renamed
                  <NameForm
                    key={`${shownAt}:${current.name}`}
                    language={language}
                    name={current.name}
                    onRename={on?.rename}
                    onDone={close}
                  />
                )}
              </div>
              {item("primary", t(language, "variantMakePrimary"), current?.primary === true ? undefined : on?.makePrimary)}
              {/* one item that says what pressing it would do to the tab shown */}
              {current?.registered === true
                ? item("unmark-registered", t(language, "variantUnmarkRegistered"), on?.unmarkRegistered)
                : item("mark-registered", t(language, "variantMarkRegistered"), on?.markRegistered)}
              <div className="menu-section">{item("delete", t(language, "variantDelete"), on?.remove, "text-red-pen")}</div>
            </>
          );
        }}
      </Menu>
    </div>
  );
}

/** The name of the Variant shown, to change in place. A rename to nothing is not a name. */
function NameForm({
  language,
  name,
  onRename,
  onDone,
}: {
  language: Language;
  name: string;
  onRename: ((name: string) => void) | undefined;
  onDone: () => void;
}): React.JSX.Element {
  const [typed, setTyped] = useState(name);
  const next = typed.trim();
  return (
    <form
      className="flex items-end gap-2 px-2.5 py-1"
      onSubmit={(event) => {
        event.preventDefault();
        onDone();
        onRename?.(next);
      }}
    >
      <label className="min-w-0 flex-1 text-sm text-ink-soft">
        {t(language, "variantNameRename")}
        <input
          data-variant-name=""
          value={typed}
          maxLength={200}
          onChange={(event) => setTyped(event.target.value)}
          className="field block w-full text-ink"
        />
      </label>
      <button
        type="submit"
        data-variant-action="save"
        disabled={onRename === undefined || next === "" || next === name}
        className="button"
      >
        {t(language, "variantSave")}
      </button>
    </form>
  );
}
