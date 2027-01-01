import { InAppLink } from "./InAppLink.tsx";
import { t, type Language } from "./i18n/strings.ts";
import { WORKSPACE_SCREEN } from "./workspace/WorkspaceScreen.tsx";

/** A link to the Workspace screen, for a sentence saying data is missing that is imported there (#464). */
export function WorkspaceLink({ language }: { language: Language }): React.JSX.Element {
  return (
    <InAppLink href={WORKSPACE_SCREEN.path} data-workspace-link="" className="text-ink underline">
      {t(language, "openWorkspaceScreen")}
    </InAppLink>
  );
}
