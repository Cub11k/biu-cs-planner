import { t, type Language } from "../i18n/strings.ts";
import { InAppLink } from "../WorkspaceLink.tsx";

/** The Plan screen's path. Written out, since `../plan/PlanScreen.tsx` reads from this folder. */
const PLAN_PATH = "/plan";

/** A link to the Plan screen, for a Course the Plan put here (#484). */
export function PlanLink({ language }: { language: Language }): React.JSX.Element {
  return (
    <InAppLink href={PLAN_PATH} data-plan-link="" className="link-button">
      {t(language, "courseOpenPlan")}
    </InAppLink>
  );
}
