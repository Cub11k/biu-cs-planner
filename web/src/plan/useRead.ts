import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { fetchCourses, type CourseFacts } from "./plan.ts";

/**
 * One read a screen draws with and never edits through, re-asked as the screen's own answer is. One
 * that could not be had keeps what was last read, as the answer kept over it does (#406).
 */
export function useRead<T>(changes: number, read: () => Promise<T | undefined>, initial: T): T {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    let current = true;
    void read().then((fresh) => {
      if (current && fresh !== undefined) setValue(fresh);
    });
    return () => {
      current = false;
    };
    // `read` is a module function per call site, so the change count is the whole question
  }, [changes]);
  return value;
}

/** The Courses' names and credits, for Plan and Progress. */
export const readCourses = (): Promise<CourseFacts[] | undefined> => fetchCourses(api);
