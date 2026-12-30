/**
 * The Courses screen's strings (#564, #565): what it adds to the Timetable's, which name the Groups, the
 * Lesson Types, the days and what became of a Catalog.
 *
 * One of the tables `./strings.ts` composes into one `t()`; a string is added to the file of the
 * screen it is on, in both languages. Hebrew is typed against this file's English keys, so a key
 * missing from either language fails the typecheck.
 */
export const coursesEnglish = {
  courses: "Courses",
  coursesSemester: "Semester",
  coursesDepartment: "Department",
  coursesLessonType: "Lesson type",
  coursesAny: "Any",
  coursesCount: "{count} courses",
  coursesCountOne: "1 course",
  coursesNone: "The catalog has no courses in {semester}.",
  coursesClear: "Clear search and filters",
  /** On a Course while a filter about its Groups is set. */
  coursesGroupsMatching: "Matching groups: {count} of {total}",
} as const;

export const coursesHebrew: Record<keyof typeof coursesEnglish, string> = {
  courses: "קורסים",
  coursesSemester: "סמסטר",
  coursesDepartment: "מחלקה",
  coursesLessonType: "סוג שיעור",
  coursesAny: "הכול",
  coursesCount: "{count} קורסים",
  coursesCountOne: "קורס אחד",
  coursesNone: "אין בקטלוג קורסים ב{semester}.",
  coursesClear: "ניקוי החיפוש והסינון",
  coursesGroupsMatching: "קבוצות מתאימות: {count} מתוך {total}",
};
