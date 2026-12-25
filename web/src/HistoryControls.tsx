import { t, type Language } from "./i18n/strings.ts";

/** A button of the top bar that is an icon, and the icon: its word is its accessible name and its tooltip. */
export const ICON_BUTTON = "flex size-9 items-center justify-center rounded-lg text-ink enabled:hover:bg-hint disabled:opacity-35";
export const ICON = {
  viewBox: "0 0 24 24",
  "aria-hidden": true,
  className: "size-[18px] fill-none stroke-current stroke-[1.8] [stroke-linecap:round] [stroke-linejoin:round]",
} as const;

const PATHS = {
  undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  redo: "m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3",
} as const;

/**
 * Undo and redo, in the top bar beside the menu (#144, #483): two plain `<button>`s, each an icon
 * with its word as its name.
 *
 * The visible focus state is `index.css`'s `:focus-visible` rule — a solid 2px outline in
 * `--ink`, so it follows the scheme the student chose. `history.browser.test.tsx` asserts
 * that ring rather than `matches(":focus-visible")`, because Chromium draws a ring of its
 * own and a test that cannot tell them apart would pass with the rule deleted.
 *
 * **Presentational on purpose.** It holds no state, sends no request and decides nothing: it
 * is told whether each direction can be taken and calls back when one is asked for. Whether
 * undo is available is the server's answer (`GET /api/history`), whether there is a revision
 * to step from is the screen's, and both reach here already resolved into two booleans — so
 * there is no third opinion here about either.
 */
export function HistoryControls({
  language,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: {
  language: Language;
  /**
   * Already the conjunction of every reason the button may be pressed: the server saying the
   * stack is not empty, a revision on screen to step from, and no step already in flight.
   */
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}): React.JSX.Element {
  return (
    // `gap-1` between the pair, they are one control read
    // together. No directional class: the header's `dir` puts undo before redo in both languages,
    // which is on the right in Hebrew.
    <span className="flex items-center gap-1">
      <HistoryButton language={language} which="undo" enabled={canUndo} onPress={onUndo} />
      <HistoryButton language={language} which="redo" enabled={canRedo} onPress={onRedo} />
    </span>
  );
}

/**
 * One of the two. `disabled` rather than `aria-disabled`: an unavailable undo is not a thing
 * to tab to and be refused by, and `disabled` is the one a browser and a screen reader agree
 * about without help. The cost is that a disabled button is not focusable, which is why the
 * keyboard assertion drives the state where there *is* something to undo.
 */
function HistoryButton({
  language,
  which,
  enabled,
  onPress,
}: {
  language: Language;
  which: "undo" | "redo";
  enabled: boolean;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      // named for the test and the student alike: which of the two this is, in no language
      data-history={which}
      disabled={!enabled}
      onClick={onPress}
      aria-label={t(language, which)}
      title={t(language, which)}
      className={ICON_BUTTON}
    >
      <svg {...ICON}>
        <path d={PATHS[which]} />
      </svg>
    </button>
  );
}
