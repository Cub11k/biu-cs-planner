import { t, type Language } from "./i18n/strings.ts";
import { WORKSPACE_SCREEN } from "./workspace/WorkspaceScreen.tsx";

/**
 * A link to the Workspace screen, for a sentence saying data is missing that is imported there
 * (#464). It moves as the navigation does, without loading the page again: a browser that keeps no
 * storage would lose its launch token to a reload (`./token.ts`). The shell hears of it as it hears
 * of back and forward, by `popstate` (`./route.ts`).
 */
export function WorkspaceLink({ language }: { language: Language }): React.JSX.Element {
  return (
    <a
      href={WORKSPACE_SCREEN.path}
      data-workspace-link
      onClick={(event) => {
        // an ordinary link, so a middle click or a modified one opens a new tab as usual
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        window.history.pushState(null, "", WORKSPACE_SCREEN.path);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }}
      className="text-ink underline"
    >
      {t(language, "openWorkspaceScreen")}
    </a>
  );
}
