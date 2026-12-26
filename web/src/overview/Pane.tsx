import { useId, useLayoutEffect, useRef, useState } from "react";
import { t, type Language } from "../i18n/strings.ts";
import { InAppLink } from "../WorkspaceLink.tsx";

/** What is hidden with the entries a pane has no room for, and is no entry itself. */
const BESIDE = "header, h2, h3, h4, p, .exam-name, .hour-label, .untimed > span";

/**
 * One pane of the Overview (#488): a preview of a screen, and the one link to it. The link is the
 * pane's name, stretched by the style sheet over all of it, so the whole pane is pressed and what is
 * previewed still reads as itself rather than as one long link.
 *
 * It shows the start of its content and never part of an entry: one that does not fit whole is
 * hidden, to a screen reader too, and the foot counts them. A block of the week is the exception: it is
 * counted but drawn as far as it goes, or its hours would look free.
 */
export function Pane({
  language,
  name,
  title,
  beside,
  href,
  entries,
  onSpare,
  children,
}: {
  language: Language;
  /** `data-pane`, for the style sheet and a test to find it by. */
  name: string;
  title: string;
  /** Said after the title, as part of the link's name: the Variant shown. */
  beside?: string | undefined;
  href: string;
  /** A selector for what the foot counts, none of them inside another. */
  entries: string;
  /** Hears how much height is left over, or how much is missing, for a drawing that can take it up. */
  onSpare?: ((px: number) => void) | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  const headingId = useId();
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLParagraphElement>(null);
  /** How many entries are hidden, or `undefined` when everything fits. */
  const [more, setMore] = useState<number | undefined>(undefined);

  // after every render, since any of them may have drawn other entries
  useLayoutEffect(() => {
    const [outer, inner] = [box.current!, content.current!];
    const fit = (): void => {
      const spare = outer.clientHeight - inner.offsetHeight;
      onSpare?.(spare);
      const over = spare < 0;
      // measured again once the foot has its words, which are what give it its height
      const limit = over ? foot.current!.getBoundingClientRect().top : Infinity;
      let hidden = 0;
      for (const element of inner.querySelectorAll<HTMLElement>(`${entries}, ${BESIDE}`)) {
        const { top, bottom } = element.getBoundingClientRect();
        const cut = bottom > limit;
        element.style.visibility = cut && (top >= limit || !element.matches(".day-column *")) ? "hidden" : "";
        if (cut && element.matches(entries)) hidden += 1;
      }
      setMore(over ? hidden : undefined);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  });

  return (
    <section aria-labelledby={headingId} data-pane={name} className="overview-pane">
      <h2 id={headingId} className="px-3.5 pt-2 pb-1.5 font-semibold">
        <InAppLink href={href} className="overview-link">
          {title}
          {beside === undefined ? null : (
            <>
              {" "}
              <span className="ms-1 text-sm font-normal text-ink-soft">{beside}</span>
            </>
          )}
        </InAppLink>
      </h2>
      <div ref={box} className="overview-body">
        <div ref={content}>{children}</div>
        <p ref={foot} data-more={more} className={`overview-more ${more === undefined ? "invisible" : ""}`}>
          {more === undefined ? null : more === 0 ? t(language, "overviewMoreUncounted") : t(language, more === 1 ? "overviewMoreOne" : "overviewMore", { count: more })}
        </p>
      </div>
    </section>
  );
}
