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
  coursesNone: "The catalog has no courses in {semester}.",
  coursesClear: "Clear search and filters",
  /** On a Course while a filter about its Groups is set. */
  coursesGroupsMatching: "Matching groups: {count} of {total}",

  /** The page of one Course (#565). */
  courseCreditsUnknown: "credits not known",
  /** Of a Course in the URL that the Semester's catalog does not have. */
  courseNotOffered: "The catalog does not offer this course in {semester}.",
  courseGroups: "Groups",
  courseNoGroups: "The catalog has no groups for it.",
  /** Over each Offering's part, when the Course has several in the Semester. */
  courseOffering: "Offering {number}: {semester}",
  courseExam: "{moed}: {date} at {time}",
  courseExamsUnknown: "No exam dates are published yet.",
  courseExamsNone: "It has no exams.",
  courseExamsYear:
    "This is a year-long course, so these are the exams of the whole year. The catalog does not say which semester " +
    "each one is in.",
  coursePrerequisites: "Prerequisites",
  coursePrerequisitesNone: "The Requirements File gives none for this course.",
  coursePrerequisitesUnknown: "The Requirements File does not have this course, so its prerequisites are not known.",
  courseAllOf: "All of:",
  courseAnyOf: "Any of:",
  courseMinGrade: "with a grade of at least {grade}",
  courseConcurrent: "can be taken in the same semester",
  courseSetUnknown: "The Requirements File does not say which courses these are.",
  courseCountsNone: "None of its requirements takes this course.",
  /** When an Equivalence reads the Course as another number. */
  /** When the reader left a part of the Requirements File out. */
  courseProgramIncomplete: "Part of this Requirements File could not be read, so what is said here may not be all of it.",
  /** Of a Year-long Course's Group whose Meetings are all in its other Semester. */
  courseGroupElsewhere: "No meetings in {semester}",
  courseCountsAs: "In this program it counts as {course}.",
  courseProgramsReading: "Reading what your programs say of it…",
  courseProgramsUnread: "What your programs say of it could not be read.",
  courseNoProgram: "You have not chosen your program yet, so what it says of this course is not known.",
  courseChooseProgram: "Choose it under Progress",
  courseOpenTimetable: "Open the Timetable",
} as const;

export const coursesHebrew: Record<keyof typeof coursesEnglish, string> = {
  courses: "קורסים",
  coursesSemester: "סמסטר",
  coursesDepartment: "מחלקה",
  coursesLessonType: "סוג שיעור",
  coursesAny: "הכול",
  coursesNone: "אין בקטלוג קורסים ב{semester}.",
  coursesClear: "ניקוי החיפוש והסינון",
  coursesGroupsMatching: "קבוצות מתאימות: {count} מתוך {total}",

  courseCreditsUnknown: "מספר נ״ז לא ידוע",
  courseNotOffered: "הקורס הזה אינו מוצע בקטלוג ב{semester}.",
  courseGroups: "קבוצות",
  courseNoGroups: "אין לו קבוצות בקטלוג.",
  courseOffering: "היצע {number}: {semester}",
  courseExam: "{moed}: {date} בשעה {time}",
  courseExamsUnknown: "עדיין לא פורסמו מועדי בחינה.",
  courseExamsNone: "אין לו בחינות.",
  courseExamsYear: "זהו קורס שנתי, ולכן אלה הבחינות של כל השנה. הקטלוג אינו מציין באיזה סמסטר כל אחת מהן.",
  coursePrerequisites: "דרישות קדם",
  coursePrerequisitesNone: "קובץ הדרישות אינו מציין דרישות קדם לקורס הזה.",
  coursePrerequisitesUnknown: "הקורס הזה אינו מופיע בקובץ הדרישות, ולכן דרישות הקדם שלו אינן ידועות.",
  courseAllOf: "כל אלה:",
  courseAnyOf: "אחד מאלה:",
  courseMinGrade: "בציון {grade} לפחות",
  courseConcurrent: "אפשר ללמוד באותו סמסטר",
  courseSetUnknown: "קובץ הדרישות אינו מציין אילו קורסים אלה.",
  courseCountsNone: "אף אחת מהדרישות שלה אינה מקבלת את הקורס הזה.",
  courseProgramIncomplete: "חלק מקובץ הדרישות הזה לא ניתן היה לקריאה, ולכן ייתכן שלא הכול נאמר כאן.",
  courseGroupElsewhere: "אין לה מפגשים ב{semester}",
  courseCountsAs: "בתוכנית הלימודים הזו הוא נחשב כקורס {course}.",
  courseProgramsReading: "קורא מה תוכניות הלימודים שלך אומרות עליו…",
  courseProgramsUnread: "לא ניתן היה לקרוא מה תוכניות הלימודים שלך אומרות עליו.",
  courseNoProgram: "עדיין לא בחרת תוכנית לימודים, ולכן לא ידוע מה היא אומרת על הקורס הזה.",
  courseChooseProgram: "בחירת תוכנית לימודים במסך ההתקדמות",
  courseOpenTimetable: "פתיחת מערכת השעות",
};
