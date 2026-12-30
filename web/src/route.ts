import { useCallback, useEffect, useState } from "react";

/**
 * Which screen is open, carried in the URL's **path** (#294): `/` is the Timetable, `/progress`
 * the Progress screen. A reload or a bookmark returns to it, and the browser's back and forward
 * buttons move between screens, because each move is a history entry.
 *
 * **The path and not the fragment**, because the fragment is the Launch Token's (ADR-0004): the
 * launcher prints `http://localhost:<port>/#t=<token>`, and `claimLaunchToken` in `./token.ts`
 * takes the token out of it before anything renders. A hash router would have to share that
 * fragment with it, and a route rewriting the hash before the token was read would lose the
 * token. The path is never touched by the token's claim — `replaceState` there keeps the pathname —
 * and the server already answers any extensionless path with the single page (`serveBuiltUi` in
 * `server/src/ui.ts`), so no server change is needed and none is made.
 *
 * No router dependency: one path per screen, a `pushState` to move and a `popstate` to follow back
 * and forward is the whole of what is needed, and a library would be a runtime dependency for it
 * (`docs/design.md`, "Supply chain").
 */

/** The part of `window` this needs, so a test can hand it a stand-in. */
export type LocationBrowser = {
  location: Pick<Location, "pathname" | "search">;
  history: Pick<History, "pushState">;
  addEventListener(type: "popstate", listener: () => void): void;
  removeEventListener(type: "popstate", listener: () => void): void;
  dispatchEvent(event: Event): boolean;
};

/**
 * The path the page is on, and how to move to another. Moving pushes a history entry, so back
 * returns; moving to the path already open does nothing, so a second click on the open screen's
 * link is not an entry back has to step over. With `plain` it is a move all the same while the URL has a
 * query: to the screen as its path alone shows it (#568).
 */
export function useLocationPath(browser?: LocationBrowser): [string, (path: string, plain?: boolean) => void] {
  // No window at all is a render to a string (`renderToStaticMarkup` in the node tests), which has
  // no URL and no history: it is drawn at the landing path and nothing can move it.
  const source = browser ?? (typeof window === "undefined" ? undefined : window);
  const [path, setPath] = useState(() => source?.location.pathname ?? "/");

  useEffect(() => {
    if (source === undefined) return;
    const follow = (): void => setPath(source.location.pathname);
    source.addEventListener("popstate", follow);
    return () => source.removeEventListener("popstate", follow);
  }, [source]);

  const go = useCallback(
    (to: string, plain = false): void => {
      if (source === undefined) return;
      const open = source.location.pathname === to;
      if (open && !(plain && source.location.search !== "")) return;
      source.history.pushState(null, "", to);
      setPath(to);
      // the path is the same, so the open screen has to be told, as it is of back and forward
      if (open) source.dispatchEvent(new PopStateEvent("popstate"));
    },
    [source],
  );

  return [path, go];
}

/**
 * What an in-app link does with a click (#474): a plain one goes by `go`, without loading the page. It is
 * an ordinary link still, so a middle click or a modified one opens a new tab as usual.
 */
export const onPlainClick =
  (go: () => void) =>
  (event: React.MouseEvent): void => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go();
  };

/** The landing screen's path. That screen need not stand first in the navigation (#488). */
const LANDING_PATH = "/";

/**
 * Which of the screens a path opens: the one whose path it is, and the landing screen — the first,
 * when none is at `/` — for any other path, so an old bookmark or a mistyped address still lands somewhere
 * rather than on nothing. The URL is left as it is: rewriting it is not this function's to do.
 */
export function screenFor<T extends { path: string }>(screens: readonly T[], path: string): T | undefined {
  const at = (wanted: string): T | undefined => screens.find((screen) => screen.path === wanted);
  return at(path) ?? at(LANDING_PATH) ?? screens[0];
}
