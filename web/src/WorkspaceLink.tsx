import { t, type Language } from "./i18n/strings.ts";
import { WORKSPACE_SCREEN } from "./workspace/WorkspaceScreen.tsx";

/**
 * A link from inside a screen to another. It moves as the navigation does, without loading the page
 * again: a browser that keeps no storage would lose its launch token to a reload (`./token.ts`). The
 * shell hears of it as it hears of back and forward, by `popstate` (`./route.ts`).
 */
export function InAppLink({ href, ...rest }: React.ComponentProps<"a"> & { href: string }): React.JSX.Element {
  return (
    <a
      href={href}
      onClick={(event) => {
        // an ordinary link, so a middle click or a modified one opens a new tab as usual
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        window.history.pushState(null, "", href);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }}
      {...rest}
    />
  );
}

/** A link to the Workspace screen, for a sentence saying data is missing that is imported there (#464). */
export function WorkspaceLink({ language }: { language: Language }): React.JSX.Element {
  return (
    <InAppLink href={WORKSPACE_SCREEN.path} data-workspace-link="" className="text-ink underline">
      {t(language, "openWorkspaceScreen")}
    </InAppLink>
  );
}
