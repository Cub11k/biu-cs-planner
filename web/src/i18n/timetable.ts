/**
 * The Timetable screen's strings: the Catalog pane, the week and its Picks, the Exam Timeline and the Exam Calendar, Variants, the Tray,
 * Plan Diffs and registration, Blocked Times, and the names of Days and Lesson Types.
 *
 * One of the tables `./strings.ts` composes into one `t()`; a string is added to the file of the
 * screen it is on, in both languages. Hebrew is typed against this file's English keys, so a key
 * missing from either language fails the typecheck.
 */
export const timetableEnglish = {
  timetable: "Timetable",
  academicYear: "{first}-{second}",
  semesterFall: "Semester A",
  semesterSpring: "Semester B",
  semesterSummer: "Summer",

  /** The Semester menu above the week (#484, #418). */
  yearControl: "Academic year",
  yearPrevious: "Previous academic year",
  yearNext: "Next academic year",

  /** The choice in the row above the week (#485): the week, or the Exams in its place. */
  viewChoice: "Week or exams",
  viewWeek: "Week",
  viewExams: "Exams",
  /** The choice over the Exams (#573): the Exam Timeline, or the Exam Calendar in its place. */
  examsChoice: "Timeline or calendar",
  examsTimeline: "Timeline",
  examsCalendar: "Calendar",

  /**
   * The Exam Timeline (#485) and the Exam Calendar (#573). Every sentence after `examsNonePicked` is about an answer that carried the
   * exam period: one that did not is `examsUnread`, never an empty timeline (#184's ruling).
   */
  examsHeading: "Exam period",
  examsLoading: "Reading the exam dates…",
  examsUnread: "The exam dates could not be read, so none are shown.",
  examsNonePicked: "No exam dates yet. Pick a group to see its course's exams.",
  examsNone: "None of the picked courses has a published exam.",
  examMoedA: "Moed A",
  examMoedB: "Moed B",
  examMoedC: "Moed C",
  examDaysBetween: "Days between exams",
  /** What a card says to a screen reader and on hover, one after another. */
  examSitting: "{course}, {moed}: {date} at {time}",
  examGap: "{days} days after the exam before",
  examGapOne: "1 day after the exam before",
  examSameDay: "Same day as {courses}",
  examSpacing: "Fewer than {spacing} days from {count} other exams",
  examSpacingOne: "Fewer than {spacing} days from another exam",
  /** On a card where there is no axis to show it. */
  examAfterAnother: "{days} days after another",
  examAfterAnotherOne: "1 day after another",
  examUnpublished: "No published exam yet: {courses}. This is not the whole exam period.",
  /** In the line under the week, where each opens the Exams. */
  weekExamClash: "Exam clash on {date}: {courses}",
  weekExamGaps: "{count} exam gaps under {spacing} days",
  weekExamGapsOne: "1 exam gap under {spacing} days",
  /** #214's stopgap: a Catalog Exam records no Semester, so a Year-long Course's sittings are listed apart. */
  examYearLongHeading: "Year-long courses, no semester recorded",
  examYearLongWhy:
    "The catalog does not say which semester each of these sittings is in, so they are listed here " +
    "and left out of the spacing check.",

  catalogSearch: "Search by name or number",
  catalogLoading: "Loading the catalog…",
  catalogEmpty: "No course matches",
  catalogMissing: "No catalog for {year} yet. Import a crawl of Shoham to fill it.",
  catalogUnreadable: "The catalog for {year} is there, but could not be read:",

  warningFileUnreadable: "The catalog file is not a catalog this app can read.",
  warningSchemaTooNew: "The catalog was written by a newer version of the app.",
  warningSchemaUnsupported: "The catalog's schema version is not one this app reads.",
  /**
   * Not a Warning: the Workspace refusing the Catalog is a refusal (#149), and the key says so
   * (#357). It sits beside the Catalog Warnings because the screen lists it with them.
   */
  catalogRefusedByWorkspace: "The workspace would not read the catalog file.",

  /** A Pick over a Blocked Time, named by the Blocked Time's own label. */
  clashWithBlocked: "{group} clashes with “{label}”.",

  pickedLabel: "Picked:",
  picksNone: "Nothing picked yet.",
  picksCount: "{count} groups picked.",
  picksCountOne: "1 group picked.",
  picksUnreadable: "Your saved picks could not be read, so the week shows none of them.",
  /**
   * The folder, not the Picks — which is why this one key in the middle of the Picks block
   * carries no pane prefix. It was `picksNotSaved` until #217, named when a click on a Group
   * was the only thing that could be refused, and all three of the refusal maps in
   * `../timetable/TimetableScreen.tsx` now answer `workspace-not-ready` with it: a Pick, an
   * undo or redo, and a change to a preference. Their comments say why, in as many words —
   * "this folder is not a workspace yet, so nothing can be saved in it" is the whole truth for
   * any of them, which is exactly the property a pane in the key would have contradicted.
   */
  workspaceNotReady: "This folder is not a workspace yet, so nothing can be saved in it.",
  picksStale:
    "The file changed since this page read it, so your click was not saved. " +
    "The week is the file as it is now — click again if you still want it.",
  /**
   * `picksStale` with what clicking again would do to the file as it now is (#104), which the
   * server works out by re-running the refused edit. Nothing is re-applied until the student asks.
   */
  picksStaleStillPossible:
    "The file changed since this page read it, so your click was not saved. " +
    "It would still work on the file as it is now — click again if you still want it.",
  picksStaleAlreadyDone:
    "The file changed since this page read it, so your click was not saved — " +
    "but the file already has that change, so there is nothing to click again.",
  picksStaleConflicts:
    "The file changed since this page read it, so your click was not saved. " +
    "Clicking again now would replace what the file holds — the Group now in that Lesson Type, " +
    "or a Variant that was removed. Check the week before you do.",
  /** `historyBackupRefused`'s sentence, for a click on a Group. */
  picksBackupRefused:
    "The app could not make a backup of your saved work before changing it, so your click was " +
    "not saved.",
  /**
   * A click made before the saved Picks had arrived. It is kept rather than sent on a
   * guess about a file the page has not read, so this says where it went (#111).
   */
  picksHeld: "Your saved picks are still loading. Your click is waiting for them.",
  /**
   * …and a click that was not saved, when no sentence of its own says so. It names no cause on
   * purpose, because there are several: a file that could not be read, a server out of reach, a
   * student who left the week, something the click named that is gone, a refusal with no reason.
   */
  picksHeldLost: "Your click was not saved.",
  /**
   * An edit made while the page re-reads a file that changed or may have (#334, #440), while an undo or
   * redo is on its way (#455), or while an earlier
   * edit is still being saved (#345, #566): it is held, and sent once the page has caught up.
   */
  picksHeldForReread: "Your change is waiting for the page to catch up with the file, and will be sent then.",
  /**
   * A re-read whose answer could not be read, over a week the page had read (#218): the week stays,
   * as the last one read, and this says so.
   */
  picksReadStale:
    "The file could not be read again just now, so this is the week as it was last read. It may be out of date.",
  /**
   * Beside `picksReadStale` when the edit or the undo before that re-read may have moved the file
   * (#345): undo and redo stay off until a read lands, and this says why.
   */
  undoWaitsForRead: "Undo and redo are off until the file can be read again, since your last change may have moved it.",
  /** The same wait after a click, an undo or a redo refused because the file changed elsewhere (#440, #455): no blame on the student's change. */
  undoWaitsForReadElsewhere: "Undo and redo are off until the file can be read again, since it changed somewhere else.",
  /** The button beside `picksStaleStillPossible` for a refused Pick (#409): sends that click again. */
  picksReapply: "Do it again",
  /** Beside the Blocked Time form when its save did not land; the reason follows it (#324). */
  blockedNotSaved: "Not saved. What you typed is still here.",
  /** …when the Blocked Time the form was opened on is no longer where it was in the list (#453). */
  blockedChanged:
    "The time to keep free that you were editing was changed, moved or removed since you opened this form. " +
    "Cancel, and edit it again from the list.",

  /**
   * The Variant tabs above the week and their menu (#281, #484). A Variant's own name is the student's text and is
   * never translated; these are the words around it.
   */
  variantTabs: "Variants",
  variantPrimaryMark: "primary",
  variantNew: "New variant",
  variantDuplicate: "Duplicate this variant",
  variantMakePrimary: "Make primary",
  variantDelete: "Delete variant",
  variantNameRename: "Name",
  variantSave: "Save",
  /** Warnings and never refusals: the edit went through, and the tabs show it. */
  variantNameNotUnique: "Two variants are named “{name}”. Rename one so each tab says which it is.",
  variantPrimaryNotUnique:
    "This timetable does not have exactly one primary variant. Mark the one you register with.",

  /**
   * The Tray (#283): the Courses of the Variant shown, which the screen calls "Courses" (#484).
   */
  trayHeading: "Courses",
  trayEmpty: "Add the courses you want this semester. Then choose a group for each, or let the app suggest a week.",
  /** A Course this Semester's catalog does not have, so what it needs is not known. */
  trayChipsUnknown: "Not in this semester's catalog, so what it needs is not known.",
  trayRemove: "Remove course",
  trayAdd: "Add",
  trayAddCourse: "Add {course}",

  /**
   * Plan Diffs (#296, #484): where the Variant shown and the Plan disagree, a few words each in the
   * list under the Courses. The `Said` sentences are the registration dialog's.
   */
  planDiffBadgeAdd: "Only in this timetable",
  planDiffBadgeDrop: "Only in your Plan",
  planDiffBadgeMove: "Offered in {semester}",
  planDiffBadgeMoveHere: "In your Plan in {semester}",
  planDiffBadgeMoveHeld: "Offered in {semester}, where your Plan already has it",
  planDiffBadgeNotOffered: "Not in this year's catalog",
  planDiffApplyAdd: "Add to Plan",
  planDiffApplyDrop: "Drop from Plan",
  planDiffApplyMove: "Move to {semester} in Plan",
  planDiffApplyMoveHere: "Move to this semester in Plan",
  planDiffsHeading: "Not the same as your Plan",
  planDiffSaidAdd: "{course} is in this variant but not in your plan for this semester.",
  planDiffSaidDrop: "{course} is planned for this semester but not scheduled in this variant.",
  planDiffSaidMove: "{course} is planned for this semester, but this year's catalog offers it in {semester}.",
  planDiffSaidMoveHere: "{course} is in this variant, and your plan has it in {semester}.",
  planDiffSaidMoveHeld:
    "{course} is planned for this semester, but this year's catalog offers it in {semester}, where your plan already has it.",
  planDiffSaidNotOffered: "{course} is planned for this semester, but is not in this year's catalog.",
  /** An apply refused because that Plan Diff is no longer there; the screen re-reads. */
  planDiffStale: "That difference is no longer there: your plan or the catalog changed. What is left is shown.",

  /**
   * Marking the Variant a student registered with (#297), and the one confirmation that offers to
   * bring the Plan along. Nothing reaches the Plan unless "apply all" is pressed (ADR-0008).
   */
  variantRegisteredMark: "registered",
  variantMarkRegistered: "I registered with this one",
  variantUnmarkRegistered: "Unmark registered",
  variantRegisteredNotUnique:
    "More than one variant of this timetable is marked registered. Mark the one you registered with.",
  registrationHeading: "Mark {name} as the variant you registered with",
  registrationIntro: "Applying all brings your plan in line with this variant:",
  /** A Plan Diff "apply all" would apply, and the apply it is: the sentence, then what it does. */
  registrationApplies: "{said} {apply}.",
  /** A `not-offered` Plan Diff: listed so nothing is hidden, and never applied. */
  registrationNotApplied: "{said} Nothing to apply.",
  registrationRegisters: "Set to registered in your plan: {courses}.",
  registrationSeparator: ", ",
  registrationNothing: "Your plan already says what this variant holds.",
  registrationApplyAll: "Apply all and mark registered",
  registrationOnlyMark: "Only mark registered",
  registrationCancel: "Cancel",
  registrationUnavailable: "What applying all would change could not be read, so only marking is offered.",

  /**
   * Blocked Times (#282): weekly time the student keeps free. A range typed past midnight is
   * stored as two rows, which the hint says so the list showing two is no surprise.
   */
  blockedHeading: "Time to keep free",
  blockedNone: "Work, a commute, anything.",
  blockedUnlabelled: "(no label)",
  blockedDoesNotAdvance: "keeps no time free",
  blockedEdit: "Edit {what}",
  blockedRemove: "Remove {what}",
  blockedAdd: "Add",
  blockedCopy: "Copy to…",
  blockedDay: "Day",
  blockedStart: "From",
  blockedEnd: "Until",
  blockedLabel: "What for",
  /** Under a time field that holds no time. */
  timeNotRead: "Write a time, like 09:30.",
  blockedWrapHint: "Until earlier than from runs past midnight, and is listed as two.",
  blockedSave: "Save",
  blockedCancel: "Cancel",

  // --- #484: the Course list and panel, the menus and dialogs, and the line under the week ---
  semesterShown: "{semester}, {year}",
  dialogClose: "Close",
  variantMenu: "Variant actions",
  trayNothingPicked: "Nothing picked yet",
  /** No article before the Lesson Type, which no one article is right for: an exam, department hours (#493). */
  trayPick: "Pick: {lessonType}",
  trayClash: "Clash",
  trayReady: "Ready",
  trayNotInCatalog: "Not in catalog",
  trayYearLong: "year-long",
  courseCredits: "{count} credits",
  courseCreditsOne: "1 credit",
  courseCreditsYear: "{count} credits over the year",
  trayAddOpen: "Add a course",
  trayAddTitle: "Add a course to {semester}",
  courseBack: "All courses",
  courseLooking: "You are only looking. Picking a group adds the course too.",
  courseAdd: "Add to this semester",
  courseFromPlan: "It is here because your Plan has it this semester. To take it out, change the Plan.",
  courseOpenPlan: "Open the Plan",
  groupNumber: "group {number}",
  groupClashes: "Clashes with {what}",
  groupClashesWith: "{course}, {lessonType}",
  clashWithGroup: "{group} clashes with {other}.",
  weekLine: "What to look at in this week",
  weekLineUnfold: "Show all {count}",
  weekLineFold: "Show only the first",
  weekNeedsGroup: "{course}, pick a group: {lessonType}",
  weekNeedGroups: "{count} courses still need a group",
  weekMissingNoCatalog: "What is missing is not known without a catalog.",
  weekMissingUnknown: "What is missing is not known for a course that is not in the catalog.",
  weekAllSet: "Everything is picked and nothing clashes.",
  blockedNewTitle: "Add time to keep free",
  blockedEditTitle: "Change time to keep free",
  noFixedTime: "No fixed time",
  groupsCount: "{count} groups",
  groupsCountOne: "1 group",
  weekMoreGroups: "+{count} more",
  weekMoreGroupsLabel: "+{count} more: open the list of groups of {course}",

  sunday: "Sunday",
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",

  lessonLecture: "Lecture",
  lessonTirgul: "Tirgul",
  lessonLab: "Lab",
  lessonSeminar: "Seminar",
  lessonWorkshop: "Workshop",
  lessonProject: "Project",
  lessonSupport: "Support class",
  lessonGuidance: "Guidance",
  lessonColloquiumRequired: "Colloquium (required)",
  lessonColloquiumElective: "Colloquium (elective)",
  lessonDepartmentHours: "Department hours",
  lessonThesis: "Thesis",
  lessonDissertation: "Dissertation",
  lessonExam: "Exam",
  lessonRegistration: "Registration",

  // #363 (declared block, the Plan Diffs row): a `drop` another Semester's primary Variant is scheduling
  planDiffBadgeScheduledElsewhere: "Being scheduled in {semester}",
  planDiffSaidScheduledElsewhere: "{course} is planned for this semester, and is being scheduled in {semester}.",

  // --- #586: a Pick the catalog no longer agrees with ---
  /** On the block, the course's row and its group. "Changed" alone is the block's, which has no room for more. */
  pickMoved: "Changed since you picked it",
  pickGone: "No longer offered",
  pickMovedShort: "Changed",
  pickGoneShort: "Not offered",
  /** On a tab, where "changed" would read as the variant having been. */
  variantMoved: "new times",
  variantGone: "group gone",
  /** The row of a course, which has several groups: "Tirgul 02: no longer offered". */
  trayPickMoved: "{group}: changed since you picked it",
  trayPickGone: "{group}: no longer offered",
  pickMovedTimes: "When picked: {before}. Now: {after}.",
  pickMovedClashes: "At its new times it would clash with {what}.",
  pickUseNewTimes: "Use the new times",
  picksUseNewTimes: "Use all the new times",
  picksMovedCount: "{count} groups changed since you picked them. The week shows the old times.",
  picksMovedCountOne: "1 group changed since you picked it. The week shows the old times.",
  pickGoneWhatNow: "Choose another group, or press this one to remove it.",
  /** When the course has no other group of its lesson type. */
  pickGoneNoOther: "No other group of this kind is offered. Press this one to remove it.",
  weekPickMoved: "{group} changed since you picked it. Now: {after}.",
  weekPickGone: "{group} is no longer offered.",

  // --- #184's row (#119, #262): declared block, kept at the end of the table ---
  /**
   * Above the Course list while the Picks are not read — loading, refused, or unreadable (#119). Once
   * for the list rather than per row: there is no "unknown" spelling of "Lecture 01 · Tirgul 03", and
   * a row with no line would read as a Course with nothing picked.
   */
  catalogPicksUnread: "Your picks have not been read, so this list does not show them.",
  /**
   * `workspace-refused` (#262), on a read and on a save alike: the reason is raised for a failed
   * write as well as a failed read, so this names both and claims neither, as `settingsFileRefused`
   * does — and says nothing about what the week shows, which differs between the two.
   */
  picksRefused: "The file your picks are saved in could not be read or written.",
} as const;

export const timetableHebrew: Record<keyof typeof timetableEnglish, string> = {
  timetable: "מערכת שעות",
  academicYear: "{first}-{second}",
  semesterFall: "סמסטר א",
  semesterSpring: "סמסטר ב",
  semesterSummer: "קיץ",

  yearControl: "שנה אקדמית",
  yearPrevious: "השנה האקדמית הקודמת",
  yearNext: "השנה האקדמית הבאה",

  viewChoice: "שבוע או בחינות",
  viewWeek: "שבוע",
  viewExams: "בחינות",
  examsChoice: "ציר זמן או לוח שנה",
  examsTimeline: "ציר זמן",
  examsCalendar: "לוח שנה",

  examsHeading: "תקופת הבחינות",
  examsLoading: "קורא את מועדי הבחינות…",
  examsUnread: "לא ניתן היה לקרוא את מועדי הבחינות, ולכן אף אחד מהם אינו מוצג.",
  examsNonePicked: "אין עדיין מועדי בחינות. בחרו קבוצה כדי לראות את הבחינות של הקורס שלה.",
  examsNone: "לאף אחד מהקורסים שנבחרו אין בחינה שפורסמה.",
  examMoedA: "מועד א",
  examMoedB: "מועד ב",
  examMoedC: "מועד ג",
  examDaysBetween: "ימים בין בחינות",
  examSitting: "{course}, {moed}: {date} בשעה {time}",
  examGap: "{days} ימים אחרי הבחינה הקודמת",
  examGapOne: "יום אחד אחרי הבחינה הקודמת",
  examSameDay: "באותו יום עם {courses}",
  examSpacing: "פחות מ־{spacing} ימים מ־{count} בחינות אחרות",
  examSpacingOne: "פחות מ־{spacing} ימים מבחינה אחרת",
  examAfterAnother: "{days} ימים אחרי אחרת",
  examAfterAnotherOne: "יום אחד אחרי אחרת",
  examUnpublished: "עדיין ללא בחינה שפורסמה: {courses}. זו אינה כל תקופת הבחינות.",
  weekExamClash: "התנגשות בחינות, {date}: {courses}",
  weekExamGaps: "{count} מרווחי בחינות מתחת ל־{spacing} ימים",
  weekExamGapsOne: "מרווח בחינות אחד מתחת ל־{spacing} ימים",
  examYearLongHeading: "קורסים שנתיים, ללא סמסטר",
  examYearLongWhy:
    "הקטלוג אינו מציין לאיזה סמסטר שייך כל אחד מהמועדים האלה, ולכן הם מוצגים כאן ואינם נכללים " +
    "בבדיקת המרווח בין הבחינות.",

  catalogSearch: "חיפוש לפי שם או מספר",
  catalogLoading: "טוען את הקטלוג…",
  catalogEmpty: "אין קורס מתאים",
  catalogMissing: "אין עדיין קטלוג לשנת {year}. ייבאו זחילה משוהם כדי למלא אותו.",
  catalogUnreadable: "הקטלוג לשנת {year} קיים, אך לא ניתן לקרוא אותו:",

  warningFileUnreadable: "הקובץ אינו קטלוג שהיישום יודע לקרוא.",
  warningSchemaTooNew: "הקטלוג נכתב בגרסה חדשה יותר של היישום.",
  warningSchemaUnsupported: "גרסת הסכימה של הקטלוג אינה נתמכת ביישום הזה.",
  catalogRefusedByWorkspace: "סביבת העבודה סירבה לקרוא את קובץ הקטלוג.",

  clashWithBlocked: "{group} מתנגשת עם „{label}”.",

  pickedLabel: "נבחרו:",
  picksNone: "עדיין לא נבחרה אף קבוצה.",
  picksCount: "{count} קבוצות נבחרו.",
  picksCountOne: "קבוצה אחת נבחרה.",
  picksUnreadable: "לא ניתן לקרוא את הבחירות השמורות, ולכן הן אינן מוצגות בשבוע.",
  workspaceNotReady: "התיקייה הזו אינה עדיין סביבת עבודה, ולכן לא ניתן לשמור בה דבר.",
  picksStale:
    "הקובץ השתנה מאז שהדף קרא אותו, ולכן הלחיצה לא נשמרה. " +
    "השבוע מוצג כפי שהקובץ נראה עכשיו — לחצו שוב אם עדיין תרצו את הבחירה.",
  picksStaleStillPossible:
    "הקובץ השתנה מאז שהדף קרא אותו, ולכן הלחיצה לא נשמרה. " +
    "היא עדיין תעבוד על הקובץ כפי שהוא עכשיו — לחצו שוב אם עדיין תרצו אותה.",
  picksStaleAlreadyDone:
    "הקובץ השתנה מאז שהדף קרא אותו, ולכן הלחיצה לא נשמרה — " +
    "אבל השינוי הזה כבר נמצא בקובץ, כך שאין צורך ללחוץ שוב.",
  picksStaleConflicts:
    "הקובץ השתנה מאז שהדף קרא אותו, ולכן הלחיצה לא נשמרה. " +
    "לחיצה נוספת עכשיו תחליף את מה שנמצא בקובץ — את הקבוצה שנמצאת עכשיו באותו סוג שיעור, " +
    "או חלופה שנמחקה. בדקו את השבוע לפני כן.",
  picksBackupRefused:
    "היישום לא הצליח ליצור גיבוי של העבודה השמורה שלכם לפני שינויה, ולכן הלחיצה לא נשמרה.",
  picksHeld: "הבחירות השמורות עדיין נטענות. הלחיצה שלכם ממתינה להן.",
  picksHeldLost: "הלחיצה שלכם לא נשמרה.",
  blockedNotSaved: "לא נשמר. מה שהקלדתם עדיין כאן.",
  blockedChanged:
    "הזמן שביקשתם להשאיר פנוי ושערכתם השתנה, זז או הוסר מאז שפתחתם את הטופס. בטלו, וערכו אותו שוב מהרשימה.",
  picksHeldForReread: "השינוי שלכם ממתין עד שהדף יתעדכן מול הקובץ, ויישלח אז.",
  picksReadStale: "לא ניתן היה לקרוא שוב את הקובץ כרגע, ולכן זה השבוע כפי שנקרא לאחרונה. ייתכן שאינו עדכני.",
  undoWaitsForRead: "ביטול וביצוע מחדש כבויים עד שאפשר יהיה לקרוא שוב את הקובץ, כי ייתכן שהשינוי האחרון שלכם שינה אותו.",
  undoWaitsForReadElsewhere: "ביטול וביצוע מחדש כבויים עד שאפשר יהיה לקרוא שוב את הקובץ, כי הוא השתנה במקום אחר.",
  picksReapply: "שלחו שוב את הלחיצה",

  variantTabs: "חלופות",
  variantPrimaryMark: "ראשית",
  variantNew: "חלופה חדשה",
  variantDuplicate: "שכפול החלופה",
  variantMakePrimary: "קביעה כראשית",
  variantDelete: "מחיקת החלופה",
  variantNameRename: "שם",
  variantSave: "שמירה",
  variantNameNotUnique: "שתי חלופות נקראות „{name}”. שנו את שמה של אחת מהן כדי שכל לשונית תאמר מהי.",
  variantPrimaryNotUnique: "למערכת השעות הזו אין בדיוק חלופה ראשית אחת. סמנו את זו שאיתה תירשמו.",

  trayHeading: "קורסים",
  trayEmpty: "הוסיפו את הקורסים שתרצו בסמסטר הזה. אחר כך בחרו קבוצה לכל קורס, או בקשו הצעה לשבוע.",
  trayChipsUnknown: "הקורס אינו בקטלוג של הסמסטר הזה, ולכן לא ידוע מה הוא דורש.",
  trayRemove: "הסרת הקורס",
  trayAdd: "הוספה",
  trayAddCourse: "הוספת {course}",

  planDiffBadgeAdd: "רק במערכת הזו",
  planDiffBadgeDrop: "רק בתוכנית",
  planDiffBadgeMove: "ניתן ב{semester}",
  planDiffBadgeMoveHere: "בתוכנית שלך ב{semester}",
  planDiffBadgeMoveHeld: "ניתן ב{semester}, וכבר נמצא שם בתוכנית",
  planDiffBadgeNotOffered: "לא בקטלוג של השנה",
  planDiffApplyAdd: "הוספה לתוכנית",
  planDiffApplyDrop: "הסרה מהתוכנית",
  planDiffApplyMove: "העברה ל{semester} בתוכנית",
  planDiffApplyMoveHere: "העברה לסמסטר הזה בתוכנית",
  planDiffsHeading: "שונה מהתוכנית שלך",
  planDiffSaidAdd: "{course} נמצא בחלופה הזו אך לא בתוכנית שלך לסמסטר הזה.",
  planDiffSaidDrop: "{course} מתוכנן לסמסטר הזה אך לא משובץ בחלופה הזו.",
  planDiffSaidMove: "{course} מתוכנן לסמסטר הזה, אך הקטלוג של השנה מציע אותו ב{semester}.",
  planDiffSaidMoveHere: "{course} נמצא בחלופה הזו, והתוכנית שלך מציבה אותו ב{semester}.",
  planDiffSaidMoveHeld: "{course} מתוכנן לסמסטר הזה, אך הקטלוג של השנה מציע אותו ב{semester}, שם הוא כבר בתוכנית שלך.",
  planDiffSaidNotOffered: "{course} מתוכנן לסמסטר הזה, אך אינו בקטלוג של השנה.",
  planDiffStale: "ההבדל הזה כבר אינו קיים: התוכנית או הקטלוג השתנו. מוצג מה שנותר.",

  variantRegisteredMark: "רשומה",
  variantMarkRegistered: "נרשמתי עם החלופה הזו",
  variantUnmarkRegistered: "ביטול סימון רשומה",
  variantRegisteredNotUnique: "יותר מחלופה אחת במערכת השעות הזו מסומנת כרשומה. סמנו את זו שאיתה נרשמתם.",
  registrationHeading: "סימון {name} כחלופה שאיתה נרשמת",
  registrationIntro: "החלת הכול תתאים את התוכנית שלך לחלופה הזו:",
  registrationApplies: "{said} {apply}.",
  registrationNotApplied: "{said} אין מה להחיל.",
  registrationRegisters: "יסומנו כרשומים בתוכנית שלך: {courses}.",
  registrationSeparator: ", ",
  registrationNothing: "התוכנית שלך כבר תואמת את מה שבחלופה הזו.",
  registrationApplyAll: "החלת הכול וסימון כרשומה",
  registrationOnlyMark: "סימון כרשומה בלבד",
  registrationCancel: "ביטול",
  registrationUnavailable: "לא ניתן היה לקרוא מה תשנה החלת הכול, ולכן מוצע סימון בלבד.",

  blockedHeading: "זמן להשאיר פנוי",
  blockedNone: "עבודה, נסיעה, כל דבר.",
  blockedUnlabelled: "(ללא תווית)",
  blockedDoesNotAdvance: "אינו שומר זמן פנוי",
  blockedEdit: "עריכת {what}",
  blockedRemove: "הסרת {what}",
  blockedAdd: "הוספה",
  blockedCopy: "העתקה אל…",
  blockedDay: "יום",
  blockedStart: "משעה",
  blockedEnd: "עד שעה",
  blockedLabel: "בשביל מה",
  timeNotRead: "יש לכתוב שעה, למשל 09:30.",
  blockedWrapHint: "שעת סיום מוקדמת משעת ההתחלה עוברת את חצות, ומופיעה ברשימה כשתי שורות.",
  blockedSave: "שמירה",
  blockedCancel: "ביטול",

  semesterShown: "{semester}, {year}",
  dialogClose: "סגירה",
  variantMenu: "פעולות על החלופה",
  trayNothingPicked: "עדיין לא נבחר דבר",
  trayPick: "חסרה קבוצה: {lessonType}",
  trayClash: "התנגשות",
  trayReady: "מוכן",
  trayNotInCatalog: "לא בקטלוג",
  trayYearLong: "שנתי",
  courseCredits: "{count} נ״ז",
  courseCreditsOne: "נ״ז אחת",
  courseCreditsYear: "{count} נ״ז לאורך השנה",
  trayAddOpen: "הוספת קורס",
  trayAddTitle: "הוספת קורס ל{semester}",
  courseBack: "כל הקורסים",
  courseLooking: "זו רק הצצה. בחירת קבוצה מוסיפה גם את הקורס.",
  courseAdd: "הוספה לסמסטר הזה",
  courseFromPlan: "הקורס כאן כי הוא בתוכנית שלך בסמסטר הזה. כדי להסיר אותו, שנו את התוכנית.",
  courseOpenPlan: "פתיחת התוכנית",
  groupNumber: "קבוצה {number}",
  groupClashes: "מתנגשת עם {what}",
  groupClashesWith: "{course}, {lessonType}",
  clashWithGroup: "{group} מתנגשת עם {other}.",
  weekLine: "מה דורש תשומת לב בשבוע הזה",
  weekLineUnfold: "הצגת כל ה־{count}",
  weekLineFold: "הצגת הראשון בלבד",
  weekNeedsGroup: "{course}, חסרה קבוצה: {lessonType}",
  weekNeedGroups: "ל־{count} קורסים עדיין חסרה קבוצה",
  weekMissingNoCatalog: "בלי קטלוג לא ידוע מה חסר.",
  weekMissingUnknown: "לא ידוע מה חסר בקורס שאינו בקטלוג.",
  weekAllSet: "הכול נבחר ואין התנגשויות.",
  blockedNewTitle: "הוספת זמן להשאיר פנוי",
  blockedEditTitle: "שינוי זמן להשאיר פנוי",
  noFixedTime: "ללא שעה קבועה",
  groupsCount: "{count} קבוצות",
  groupsCountOne: "קבוצה אחת",
  weekMoreGroups: "עוד {count}",
  weekMoreGroupsLabel: "עוד {count}: פתיחת רשימת הקבוצות של {course}",

  sunday: "ראשון",
  monday: "שני",
  tuesday: "שלישי",
  wednesday: "רביעי",
  thursday: "חמישי",
  friday: "שישי",

  lessonLecture: "הרצאה",
  lessonTirgul: "תרגיל",
  lessonLab: "מעבדה",
  lessonSeminar: "סמינריון",
  lessonWorkshop: "סדנה",
  lessonProject: "פרויקט",
  lessonSupport: "תגבור",
  lessonGuidance: "הדרכה",
  lessonColloquiumRequired: "קולוקויום חובה",
  lessonColloquiumElective: "קולוקויום רשות",
  lessonDepartmentHours: "שעות מחלקה",
  lessonThesis: "תיזה",
  lessonDissertation: "דיסרטציה",
  lessonExam: "בחינה",
  lessonRegistration: "רישום",

  // #363 (declared block, the Plan Diffs row): a `drop` another Semester's primary Variant is scheduling
  planDiffBadgeScheduledElsewhere: "משובץ כעת ב{semester}",
  planDiffSaidScheduledElsewhere: "{course} מתוכנן לסמסטר הזה, ומשובץ כעת ב{semester}.",

  // --- #586 ---
  pickMoved: "השתנתה מאז שבחרתם אותה",
  pickGone: "כבר לא מוצעת",
  pickMovedShort: "השתנתה",
  pickGoneShort: "לא מוצעת",
  variantMoved: "זמנים חדשים",
  variantGone: "קבוצה לא מוצעת",
  trayPickMoved: "{group}: הקבוצה השתנתה מאז שבחרתם אותה",
  trayPickGone: "{group}: הקבוצה כבר לא מוצעת",
  pickMovedTimes: "כשנבחרה: {before}. עכשיו: {after}.",
  pickMovedClashes: "בזמנים החדשים היא תתנגש עם {what}.",
  pickUseNewTimes: "מעבר לזמנים החדשים",
  picksUseNewTimes: "מעבר לכל הזמנים החדשים",
  picksMovedCount: "{count} קבוצות השתנו מאז שבחרתם אותן. השבוע מציג את הזמנים הישנים.",
  picksMovedCountOne: "קבוצה אחת השתנתה מאז שבחרתם אותה. השבוע מציג את הזמנים הישנים.",
  pickGoneWhatNow: "בחרו קבוצה אחרת, או לחצו על הקבוצה הזו כדי להסיר אותה.",
  pickGoneNoOther: "אין קבוצה אחרת מהסוג הזה. לחצו על הקבוצה הזו כדי להסיר אותה.",
  weekPickMoved: "{group}: הקבוצה השתנתה מאז שבחרתם אותה. עכשיו: {after}.",
  weekPickGone: "{group}: הקבוצה כבר לא מוצעת.",

  // --- #184's row (#119, #262): declared block, kept at the end of the table ---
  catalogPicksUnread: "הבחירות שלך לא נקראו, ולכן הרשימה הזו אינה מציגה אותן.",
  picksRefused: "לא ניתן היה לקרוא או לכתוב את הקובץ שבו נשמרות הבחירות שלך.",
};
