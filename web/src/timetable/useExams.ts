import { useEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import type { CatalogState } from "./CatalogPane.tsx";
import type { SemesterInUrl } from "./variantUrl.ts";
import { fetchExams, type ExamsState } from "./exams.ts";
import type { TimetableState } from "./TimetableNotices.tsx";

/**
 * The exam period's read (#419), and which Variant it is about. Asked again for every Timetable
 * answer that lands — a Pick, a step, a Workspace change, another tab — because the exam period
 * is the Picks' and every one of those is a new account of them. The one on screen stays until
 * the next read arrives, but only over the Variant it was read for — by position as well as
 * name, since two Variants can share one (#322, #428).
 */
export function useExams(timetable: TimetableState, catalog: CatalogState, { academicYear, semester }: SemesterInUrl): ExamsState {
  const [examRead, setExamRead] = useState<
    { variantName: string; variantPosition: number | undefined; state: ExamsState } | undefined
  >(undefined);
  const examAsked = useRef(0);
  useEffect(() => {
    if (timetable.kind !== "served" || timetable.picks.length === 0) return;
    const mine = (examAsked.current += 1);
    const about = { variantName: timetable.variantName, variantPosition: timetable.variantPosition };
    void fetchExams(api, { academicYear, semester, variant: about.variantName, position: about.variantPosition }).then(
      (period) => {
        // an older read answering after a newer one was asked is not the account on screen
        if (examAsked.current !== mine) return;
        setExamRead({ ...about, state: period === undefined ? { kind: "unread" } : { kind: "served", period } });
      },
    );
  }, [timetable, academicYear, semester]);
  return timetable.kind !== "served"
    ? { kind: "loading" }
    : timetable.picks.length === 0
      ? { kind: "none-picked" }
      : catalog.kind === "not-served" || catalog.kind === "refused"
        ? { kind: "no-catalog" }
        : examRead?.variantName === timetable.variantName && examRead.variantPosition === timetable.variantPosition
          ? examRead.state
          : { kind: "loading" };
}
