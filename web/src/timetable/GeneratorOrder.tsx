import { useId, useLayoutEffect, useRef, useState } from "react";
import { ICON } from "../HistoryControls.tsx";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import type { Order, OrderKey } from "./generator.ts";

/** What the suggestions are ranked by, in the default order. */
export const DEFAULT_ORDER: Order = ["blocked-time", "free-days", "gaps", "start"];

const KEY_STRING: Record<OrderKey, StringKey> = {
  "blocked-time": "generatorKeyBlocked",
  "free-days": "generatorKeyFreeDays",
  gaps: "generatorKeyGaps",
  start: "generatorKeyStart",
};

const MOVES = [
  { by: -1, said: "generatorKeyUp", icon: "m6 15 6-6 6 6" },
  { by: 1, said: "generatorKeyDown", icon: "m6 9 6 6 6-6" },
] as const;

/**
 * The order the suggestions are ranked in (#582): said on one line, which opens to move any of the four
 * keys up or down. Closed until the student opens it, so that the suggestions stay near the top.
 */
export function GeneratorOrder({
  language,
  order,
  onOrder,
}: {
  language: Language;
  order: Order;
  onOrder: (order: Order) => void;
}): React.JSX.Element {
  const id = useId();
  const [said, setSaid] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const summary = useRef<HTMLElement>(null);
  /** The button pressed: its row may be taken out and put back where it goes, which drops the focus. */
  const pressed = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (pressed.current === undefined) return;
    list.current?.querySelector<HTMLElement>(`[data-move="${pressed.current}"]`)?.focus();
    pressed.current = undefined;
  }, [order]);

  const move = (key: OrderKey, by: number): void => {
    const from = order.indexOf(key);
    const to = from + by;
    if (to < 0 || to >= order.length) return;
    const next = order.filter((each) => each !== key);
    next.splice(to, 0, key);
    pressed.current = `${key} ${by}`;
    setSaid(t(language, "generatorKeyMoved", { key: t(language, KEY_STRING[key]), place: to + 1, count: order.length }));
    onOrder(next);
  };

  return (
    <details data-generator="order" className="group mb-3">
      <summary ref={summary} className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="font-semibold">{t(language, "generatorOrder")}</span>{" "}
          <span data-generator="order-said" className="text-ink-soft">
            {order.map((key) => t(language, KEY_STRING[key])).join(t(language, "generatorSeparator"))}
          </span>
        </span>
        <svg {...ICON} className={`${ICON.className} flex-none text-ink-soft group-open:rotate-180`}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <ol ref={list} className="mt-1 max-w-sm">
        {order.map((key, index) => (
          <li key={key} data-generator-key={key} className="flex items-center gap-1">
            <span id={`${id}-${key}`} className="min-w-0 flex-1">
              {index + 1}. {t(language, KEY_STRING[key])}
            </span>
            {MOVES.map(({ by, said, icon }) => (
              <button
                key={by}
                type="button"
                data-move={`${key} ${by}`}
                aria-label={t(language, said, { key: t(language, KEY_STRING[key]) })}
                // not `disabled`, which would take the focus from a key just moved to the end
                aria-disabled={order[index + by] === undefined}
                onClick={() => move(key, by)}
                className="icon-button"
              >
                <svg {...ICON}>
                  <path d={icon} />
                </svg>
              </button>
            ))}
          </li>
        ))}
      </ol>
      {order.join() !== DEFAULT_ORDER.join() && (
        <button
          type="button"
          data-generator="order-default"
          onClick={() => {
            // the press takes the button away
            summary.current?.focus();
            setSaid(t(language, "generatorOrderIsDefault"));
            onOrder(DEFAULT_ORDER);
          }}
          className="link-button"
        >
          {t(language, "generatorOrderDefault")}
        </button>
      )}
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </details>
  );
}
