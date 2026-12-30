import { t, type Language } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { Dialog } from "./Dialog.tsx";
import { planDiffApply, planDiffKey, planDiffSaid } from "./PlanDiffsPanel.tsx";
import { isActionable } from "./planDiffs.ts";
import type { RegistrationPreview } from "./registration.ts";

export type RegistrationConfirmProps = {
  language: Language;
  /** The Variant being marked, as the student named it. */
  variant: string;
  /** What "apply all" would do, read before this was shown; `unavailable` offers only the mark. */
  preview: RegistrationPreview;
  nameOf: (courseNumber: string) => string;
  onApplyAll: () => void;
  onOnlyMark: () => void;
  onCancel: () => void;
};

/**
 * The one confirmation marking a Variant registered asks (#297; docs/design.md, "Plan Diff"): every
 * change "apply all" would make to the Plan, listed before anything is written — the Plan Diffs,
 * the `not-offered` ones among them saying they are not applied, and the Courses that would become
 * registered — then "apply all", "only mark" and cancel. Nothing reaches the Plan but by the first
 * (ADR-0008).
 *
 * A dialog (#484), with the focus on the answer the question is about; Escape cancels it.
 */
export function RegistrationConfirm({
  language,
  variant,
  preview,
  nameOf,
  onApplyAll,
  onOnlyMark,
  onCancel,
}: RegistrationConfirmProps): React.JSX.Element {
  const served = preview.kind === "served" ? preview : undefined;
  return (
    <Dialog
      language={language}
      title={t(language, "registrationHeading", { name: variant })}
      onClose={onCancel}
      data-registration-confirm=""
    >
      <div className="flex flex-col items-start gap-3">
        {served === undefined ? (
          <p>{t(language, "registrationUnavailable")}</p>
        ) : served.planDiffs.length === 0 && served.registers.length === 0 ? (
          <p>{t(language, "registrationNothing")}</p>
        ) : (
          <>
            <p>{t(language, "registrationIntro")}</p>
            <ul className="list-disc space-y-1 ps-5" data-registration-changes="">
              {served.planDiffs.map((diff) => {
                const said = planDiffSaid(language, diff, nameOf(diff.courseNumber));
                return (
                  <li key={planDiffKey(diff)} data-registration-change={planDiffKey(diff)}>
                    {whole(
                      isActionable(diff)
                        ? t(language, "registrationApplies", { said, apply: planDiffApply(language, diff) })
                        : t(language, "registrationNotApplied", { said }),
                    )}
                  </li>
                );
              })}
              {served.registers.length > 0 && (
                <li data-registration-change="registers">
                  {whole(
                    t(language, "registrationRegisters", {
                      courses: served.registers.map(nameOf).join(t(language, "registrationSeparator")),
                    }),
                  )}
                </li>
              )}
            </ul>
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {served !== undefined && (
            <button
              type="button"
              data-registration="apply"
              data-autofocus=""
              onClick={onApplyAll}
              className="button is-main"
            >
              {t(language, "registrationApplyAll")}
            </button>
          )}
          <button
            type="button"
            data-registration="mark"
            {...(served === undefined ? { "data-autofocus": "" } : {})}
            onClick={onOnlyMark}
            className="button"
          >
            {t(language, "registrationOnlyMark")}
          </button>
          <button type="button" data-registration="cancel" onClick={onCancel} className="button">
            {t(language, "registrationCancel")}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
