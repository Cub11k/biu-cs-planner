import { t, type Language } from "../i18n/strings.ts";

/** The Plan screen's path. Written out, since `../plan/PlanScreen.tsx` reads from this folder. */
const PLAN_PATH = "/plan";

/** A link to the Plan screen, for a Course the Plan put here (#484). It moves as `WorkspaceLink` does. */
export function PlanLink({ language }: { language: Language }): React.JSX.Element {
  return (
    <a
      href={PLAN_PATH}
      data-plan-link
      onClick={(event) => {
        // an ordinary link, so a middle click or a modified one opens a new tab as usual
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        window.history.pushState(null, "", PLAN_PATH);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }}
      className="link-button"
    >
      {t(language, "courseOpenPlan")}
    </a>
  );
}
