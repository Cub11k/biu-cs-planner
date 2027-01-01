/**
 * The Workspace screen's strings: the folder's own state and creating the Workspace Layout (#238),
 * importing a Catalog and a Requirements File (#460, #461), and the backups and restoring one.
 *
 * One of the tables `./strings.ts` composes into one `t()`; a string is added to the file of the
 * screen it is on, in both languages. Hebrew is typed against this file's English keys, so a key
 * missing from either language fails the typecheck.
 *
 * **None of these is a sentence another screen already has, on purpose** (`docs/design.md`,
 * "Backups", "Sentences the Workspace screen must not inherit"). The reason words are shared across
 * routes; the sentences are not. `workspace-refused` on the Timetable is Picks that could not be
 * read, and `backup-refused` on every other screen is a change of the student's own that was not
 * saved — here the first is a folder and the second is a restore.
 */
export const workspaceEnglish = {
  workspace: "Files and backups",
  workspaceAbout: "Everything is kept in one folder on this computer.",
  workspaceStatusLoading: "Reading the workspace folder…",
  /** The Workspace Layout is not all there; `{folders}` are its folder names on disk, which are not translated. */
  workspaceMissing: "This folder is not a workspace yet. Missing: {folders}.",
  /** A name the Workspace Layout needs is held by a plain file (#243), which creating cannot fix. */
  workspaceNotAFolder: "These are files where the workspace needs folders: {folders}. Move or rename them first.",
  workspaceListSeparator: ", ",
  workspaceCreate: "Create the workspace folders",
  workspaceCreated: "The workspace folders were created.",
  /**
   * `POST /api/workspace`'s `workspace-refused`, worded on PR #150 and carried on #67 and #238. "May"
   * because the errno does not travel, and no "nothing was changed", because a create is not
   * transactional and may have made some folders (#166).
   */
  workspaceCreateRefused:
    "The app could not create its folders here. Check the folder it was started in — something may already be using one of those names, or the app may not be allowed to write in it.",
  workspaceCreateNotDone: "Not all of the workspace folders could be created.",
  workspaceAnswerUnreadable: "The answer from the app could not be read, so it is not known whether the folders were created.",

  /** Importing a Catalog and a Requirements File (#460, #461). */
  workspaceImportOff: "Import is off until this folder is a workspace.",
  workspaceNoFile: "No file chosen.",
  workspaceImportWarnings: "What the import noticed ({count})",
  /** Said of either import, after which nothing was stored. */
  workspaceImportNotDone: "Nothing was imported.",
  workspaceImportNotReady: "This folder is not a workspace yet, so nothing was imported.",
  workspaceImportNotJson: "That file is not JSON, so nothing was imported.",
  workspaceImportUnsafe: "That file holds a name the app refuses to read, such as __proto__, so nothing was imported.",
  workspaceImportTooLarge: "That is too large to import at once: the limit is 16 MB.",
  workspaceImportFileUnreadable: "That file could not be read. It may have changed or moved since you chose it: choose it again.",
  workspaceImportAnswerUnreadable:
    "The answer to the import could not be read, so it may have been made. The lists here are being read again.",
  /** Follows `apiUnreachable`: the request may have arrived before the connection failed. */
  workspaceImportUnconfirmed: "The import may or may not have been made.",

  /** "Check for data updates" (#539). The first is the maintainer's own wording, for an app started with no source. */
  dataNoSource: "No source configured",
  dataUpdates: "Data updates",
  dataUpdatesAbout: "Looks for new catalogs and Requirements Files at the source this app was started with. It looks only when you press the button.",
  dataCheck: "Check for data updates",
  dataChecking: "Looking for data updates…",
  dataFetching: "Getting the file…",
  dataFrom: "From {source}. What you have is shown as it was when you checked.",
  dataFound: "New or changed files: {count}. Choose one to import it.",
  dataNothingNew: "Nothing new: you already have every file listed.",
  dataNothingListed: "The source lists no files.",
  dataLeftOut: "Entries of the list that could not be read and were left out: {count}.",
  dataCatalog: "Catalog {name}, {year}, crawled on {date}",
  dataRequirements: "Requirements File {name}",
  dataStatusNew: "New",
  dataStatusChanged: "Different from yours",
  dataStatusHad: "You have it",
  dataPreview: "Preview",
  dataImport: "Import",
  /** The accessible name of an entry's button: what it does, and `{entry}`, which is the entry as listed. */
  dataPreviewLabel: "Preview: {entry}",
  dataImportLabel: "Import: {entry}",
  /** Of an entry the Workspace has (#555). */
  dataPreviewAgain: "Preview again",
  dataImportAgain: "Import again",
  dataPreviewAgainLabel: "Preview again: {entry}",
  dataImportAgainLabel: "Import again: {entry}",
  /** Each reason the server gives. Nothing was written when any is said, and none speaks of the student's files. */
  dataUnreachable: "The data source could not be reached. Check your internet connection and try again.",
  dataTimedOut: "The data source took too long to answer.",
  dataAnsweredError: "The data source answered with an error.",
  dataRedirectRefused: "The data source pointed to an address the app does not follow.",
  dataTooLarge: "What the data source offers is larger than the app accepts.",
  dataMismatch: "The file that arrived is not the one the source's list describes, so it was not used.",
  dataIndexUnreadable: "The data source's list of files could not be read.",
  dataIndexTooNew: "The data source's list of files was made for a newer version of the app.",
  dataNotListed: "The data source does not list that file any more. Check for data updates again.",
  dataNotJson: "The file that arrived is not JSON, so it was not used.",
  dataWorkspaceRefused: "The workspace would not let the app read the files you have, so it cannot tell what is new.",
  dataNotDone: "The app could not do that.",
  dataAnswerUnreadable: "The app's answer about the data source could not be read.",

  workspaceCatalogs: "Catalogs",
  workspaceCatalogsAbout:
    "A catalog holds the courses of one academic year. Import a crawl of Shoham to fill it; importing another crawl for the same year updates it. Several crawls of one year can be chosen and imported together. A finished catalog, made by the app or got from someone else, is imported the same way, one at a time.",
  workspaceCatalogsNone: "No catalogs yet.",
  workspaceCatalogsUnlisted: "The catalogs in your workspace could not be listed.",
  workspaceCatalogChoose: "Choose crawl files or a catalog…",
  workspaceCatalogYear: "Academic year",
  workspaceCatalogImport: "Import the catalog",
  /** The counts are of the whole year's Catalog, every part merged, not of the file alone. */
  workspaceCatalogImported: "Imported {files}. The catalog for {year} now holds {offerings} offerings and {groups} groups.",
  /** After it, the variants that hold a pick the catalog does not agree with, whichever import that came by, each a link and what is so in it (#586, #590). */
  importPicksChanged: "In these variants, groups you picked differ from the catalog as it is now:",
  importPicksMoved: "other times",
  importVariant: "{semester}, variant {name}",
  importPicksUnread: "Your timetables could not be read, so whether a group you picked differs from the catalog is not known.",
  /** Several files whose import may have been made. They are written at once (ADR-0010). */
  workspaceCatalogTogether: "These files go in together, so either all of them were imported or none was: {files}.",
  workspaceCatalogYearsDiffer:
    "The files are of different academic years, so nothing was imported: {files}. Choose files of one year together.",
  /** A finished Catalog chosen with another file (#550), after the Catalog's name. */
  workspaceCatalogNotAlone: "A finished catalog is imported alone, so nothing was imported. Choose it again without the other files.",
  /** Said before anything is written (#478), with the same counts as the sentence above. */
  workspaceCatalogPreviewed:
    "Nothing is imported yet. With this import, the catalog for {year} would hold {offerings} offerings and {groups} groups.",
  workspaceCatalogPreviewWarnings: "Noticed in what you chose ({count})",
  workspaceCatalogDecline: "Don't import",
  workspacePreviewAnswerUnreadable: "The answer about what you chose could not be read. Nothing was imported.",
  workspaceCatalogNotACrawl: "That file is neither a crawl of Shoham nor a catalog, so nothing was imported.",
  /** A finished Catalog, fetched (#539) or chosen by hand (#550), refused by its import. */
  workspaceCatalogNotOne: "That file is not a catalog this version can read, so nothing was imported.",
  workspaceCatalogOtherYear: "The source lists that catalog under {year}, but it is for another year, so nothing was imported.",
  workspaceCatalogBadYear: "That is not an academic year the app can use, so nothing was imported.",
  workspaceCatalogStoredUnreadable:
    "The catalog for {year} already in your workspace could not be read, so nothing was imported and that catalog was left as it is. Move it out of the catalogs folder to import a new one.",
  /** `workspace-refused`, raised by reading the stored Catalog and by writing the new one. */
  workspaceCatalogRefused:
    "The workspace would not let the app read or write the catalog for {year}, so nothing was imported.",

  workspaceRequirements: "Requirements Files",
  workspaceRequirementsAbout: "A Requirements File holds the rules of one program. Import yours, then choose it on the Progress screen.",
  workspaceRequirementsNone: "No Requirements Files yet.",
  workspaceRequirementsUnlisted: "The Requirements Files in your workspace could not be listed.",
  /** A file in the folder that is no Requirements File, or that the Workspace would not read. */
  workspaceRequirementsUnread: "could not be read as a Requirements File.",
  workspaceRequirementsChoose: "Choose a Requirements File…",
  workspaceRequirementsImport: "Import the Requirements File",
  workspaceRequirementsImported: "Imported {program}. You can now choose it on the Progress screen.",
  workspaceRequirementsReplaced: "Imported {program}, replacing the file {name}.",
  workspaceRequirementsNotOne: "That file is not a Requirements File this version can read, so it was not imported.",
  workspaceRequirementsBadName: "The app cannot use that file's name. Give it a shorter one and choose it again.",
  /** `workspace-refused` is a name the Workspace will not take as well as a file it cannot touch. */
  workspaceRequirementsRefused:
    "The workspace would not take a file named {name}, so it was not imported. The name may be too long or hold a character a file name cannot, or the app may not be able to read or write that file.",
  workspaceRequirementsNotListed:
    "The Requirements Files in your workspace could not be listed, so the app cannot tell whether one would be replaced. Nothing was imported.",
  workspaceReplaceAsk: "Your workspace already has a Requirements File named {name}. Replace it?",
  workspaceReplaceCost: "The one there now is not kept.",
  workspaceReplace: "Replace it",
  workspaceReplaceKeep: "Keep the one there",

  /** What a preview says an import would change (#496). */
  importChangesCounted: "Groups added: {added}. Removed: {removed}. Moved to other times: {moved}.",
  importChangesNone: "No group is added, removed or moved.",
  importChangesHeading: "Courses whose groups change ({count})",
  importChangesRest: "Show the other {count}",
  /** "As a course of", because a Course that moved from one Semester to both is still given in the one. */
  importChangeOfferingGone: "No longer offered as a course of {semesters}.",
  importChangeOfferingAndExamsGone: "No longer offered as a course of {semesters}. The exams it had there are removed too.",
  importChangeAdded: "Added: group {group} ({lesson}; {semesters}): {times}",
  importChangeRemoved: "Removed: group {group} ({lesson}; {semesters}): {times}",
  importChangeMoved: "Moved: group {group} ({lesson}; {semesters}): was {before}, now {after}",
  importChangeNoMeetings: "no meetings",
  /** The Offering of a row whose Semester cell could not be read. */
  importChangeNoSemester: "semester not known",

  /** Each is said by the preview too, before anything is written (#478), so none says the import is done. */
  importWarnUnknown: "Something was noticed that this version of the page has no words for.",
  importWarnHoursDoNotDivide: "{course}, group {group}: its hours do not match its days, so some of its meetings may be missing.",
  importWarnMeetingUnreadable: "{course}, group {group}: a meeting's day or time could not be read, so it is missing.",
  importWarnHoursCell: "{course}, group {group}: the hours “{cell}” are not one time range, so no meeting was made of them.",
  importWarnSemesterUnreadable: "{course}, group {group}: its semester could not be read.",
  importWarnMeetingsOverlap: "{course}, group {group} ({lesson}; {semesters}): two of its own meetings overlap: {first}, and {second}.",
  importWarnMeetingNoTime: "{course}, group {group} ({lesson}; {semesters}): a meeting does not end after it starts: {meeting}.",
  importWarnGroupSuperseded: "{course}, group {group} ({lesson}; {semesters}) is not in what is being imported, so the import removes it.",
  importWarnUnusualNumber: "{course} is an unusual course number. The import keeps it as it is.",
  importWarnNumberUnreadable: "“{code}” could not be read as a course number.",
  importWarnDetailKey: "Course details under “{key}” could not be matched to a course.",
  importWarnDetailWithoutOffering: "There are details for {course} ({semesters}), which the catalog does not hold, so they were left out.",
  importWarnDetailBeforeOffering:
    "The details for {course} ({semesters}) in this file were left out, because only a file merged after it has the course.",
  importWarnWeeklyHours: "{course}: its weekly hours could not be read.",
  importWarnDetailGroupUnknown: "{course}: its weekly hours could not be matched to one of its groups, so they were left out.",
  importWarnDetailGroupAmbiguous: "{course}: its weekly hours are for group {group}, and there is more than one, so they were left out.",
  importWarnDetailWithoutGroup: "There are details for a group this crawl does not hold (Shoham id {lid}), so they were left out.",
  importWarnLidNotUnique: "Two rows of the crawl share the Shoham id {lid}.",
  importWarnExamUnreadable: "{course}: an exam could not be read.",
  importWarnYearMismatch: "The file stored for {part} says it is the catalog for {catalog}, so it was left as it is.",
  importWarnSourceOlder:
    "{query}: what is being imported was crawled on {date}, and what is stored on {stored}. The import can replace newer data with older.",
  importWarnProvenanceMissing: "The crawl does not say when or where it was made.",

  requirementsWarnFileUnreadable: "It has no readable version and program.",
  requirementsWarnTooNew: "It was written for a newer version of the app (format {found}).",
  requirementsWarnUnsupported: "Its format, {found}, is not one this app reads.",
  requirementsWarnUnsafeKey: "It holds a name the app refuses to read: {key}, at {at}.",
  requirementsWarnEntryDropped: "{at} could not be read and was left out.",
  requirementsWarnEntryDroppedField: "{at} was left out, because its {field} could not be read.",
  requirementsWarnListUnreadable: "{at} should be a list and is not, so it was read as empty.",
  requirementsWarnSection: "{at} could not be read, so its defaults are used.",
  requirementsWarnSectionField: "{field} in {at} could not be read, so its default is used.",
  requirementsWarnTooDeep: "{at} is nested too deep and was left out, with everything inside it.",
  requirementsWarnDuplicateId: "{at} was left out, because its id {id} is already used at {first}.",
  requirementsWarnUnknownPool: "{at} names the pool {pool}, which the file does not define.",
  requirementsWarnUnknownSet: "{at} names the course set {set}, which the file does not define.",
  requirementsWarnUnknownRequirement: "{at} names the requirement {id}, which the file does not define.",
  /** `{id}` is the one of the two that is no credits Requirement: the one named, or the one at `{at}` itself. */
  requirementsWarnSurplusNotCredits:
    "{at} takes only courses beyond another requirement's quota, which only two credits requirements can do. {id} is not one, so that was ignored.",
  requirementsWarnSurplusLoop:
    "{at} takes only courses beyond the quota of {id}, which leads back to where it started, so that was ignored.",
  requirementsWarnEquivalenceLoop: "The equivalences at {at} lead back to where they start, so all of them are read as {course}.",
  requirementsWarnCreditsMissing: "{at}: the credits of {course} are missing, so it counts as 0 credits.",

  /** The settings that are a number (#542). */
  settingsHeading: "Settings",
  settingsSpacing: "Exam spacing, in days",
  settingsSpacingAbout:
    "You are warned when two exams are fewer days apart than this. 0 turns that warning off; two exams on one day are still shown as a clash.",
  settingsCreditLimit: "Credit load limit for a semester",
  settingsCreditLimitAbout: "The Plan warns you when a semester holds more credits than this.",
  settingsNotACount: "Not saved: this has to be a whole number, 0 or more.",

  workspaceBackups: "Backups",
  workspaceBackupsAbout:
    "Each time your work is saved, a copy of what the save replaced is kept. Restoring one puts it back; your settings stay as they are, and Undo takes the restore back.",
  workspaceBackupsLoading: "Reading your backups…",
  workspaceBackupsNone: "No backups yet.",
  /** `GET /api/backups`'s `workspace-refused`: `.backups/` is there and cannot be listed. */
  workspaceBackupsUnreadable: "The backups folder could not be read, so no backups can be listed.",
  workspaceBackupsAnswerUnreadable: "The answer about your backups could not be read.",
  /** The State File could not be read, so there is no revision a restore could be based on. */
  workspaceStateFileUnreadable: "The file your work is saved in could not be opened, so no backup can be restored over it.",
  workspaceRestore: "Restore",
  /** The accessible name of one backup's Restore button; `{when}` is the moment it was taken. */
  workspaceRestoreLabel: "Restore the backup from {when}",
  workspaceRestored: "Restored the backup from {when}. Undo puts back what it replaced.",
  /**
   * A restore over a State File that could not be read (#412). Undo cannot put that file back, so
   * the sentence says where it is instead: the save copied it into `.backups/` first, so it is
   * listed with the rest — and pruned like the rest, which is why it says "now".
   */
  workspaceRestoredOverUnreadable:
    "Restored the backup from {when}. The file it replaced could not be read, so undo cannot put it back; " +
    "a copy of it is now among your backups.",
  /** Raised by the snapshot or by the State File it replaced: the restore answer does not say which. */
  workspaceRestoredPartly: "Some entries could not be read and were left out.",
  workspaceRestoreUnchanged: "Your work already matches the backup from {when}, so nothing changed.",
  workspaceRestoreStale: "Your work changed elsewhere since this page read it, so the backup was not restored. The page is reading it again.",
  workspaceRestoreFileUnreadable: "The file your work is saved in could not be read, so the backup was not restored.",
  /** `workspace-refused`, raised by a failed write too, so the save is "read or written" (#262). */
  workspaceRestoreRefused:
    "The workspace would not let the app read that backup, or read or write your saved work, so it was not restored.",
  /**
   * The restore's `backup-refused` (#229): a restore is a save, and a save first copies what it
   * replaces; that copy could not be written, so the restore was refused and the work is as it was.
   */
  workspaceRestoreBackupRefused:
    "A copy of your current work could not be kept first, so the backup was not restored and your work is as it was.",
  workspaceRestoreNotFound: "That backup is no longer there. The list is being read again.",
  workspaceRestoreUnreadable: "That backup could not be read as saved work, so it was not restored.",
  workspaceRestoreNotDone: "The backup was not restored.",
  workspaceRestoreAnswerUnreadable:
    "The answer to the restore could not be read, so it may have been made. The page is reading your work again.",
  /** The undo stack's name for a restore, `restore-backup` (`app/src/backups.ts`). */
  editRestoreBackup: "restoring a backup",

  /**
   * The State File's own Warnings (#172), one persistent line drawn from the latest served read:
   * `{list}` is the sentences below, joined for the language. "Opened anyway" because a Warning is
   * not an error and must not read like one. `../workspace/fileWarnings.ts` holds the rule.
   */
  workspaceFileWarnings: "Some of your saved work is not as the app expects, and it opened anyway: {list}.",
  fileWarningEntryDropped: "an entry that could not be read was left out",
  fileWarningListUnreadable: "a list that could not be read is treated as empty",
  fileWarningCohortUnreadable: "your cohort could not be read, so none is set",
  fileWarningPrimaryNotUnique: "a timetable has more than one primary variant",
  fileWarningRegisteredNotUnique: "a timetable has more than one variant marked registered",
  fileWarningBlockedSemester: "an entry of time to keep free names a semester other than its timetable's",
  fileWarningBlockedRange: "an entry of time to keep free does not end after it starts",
  fileWarningPickNotUnique: "a variant has two picks for one lesson type of a course",
  fileWarningTimetableNotUnique: "one semester has two timetables",
  fileWarningAttemptIdNotUnique: "two entries of your Plan shared an id, so one was given a new one",
} as const;

export const workspaceHebrew: Record<keyof typeof workspaceEnglish, string> = {
  workspace: "קבצים וגיבויים",
  workspaceAbout: "הכול נשמר בתיקייה אחת במחשב הזה.",
  workspaceStatusLoading: "קורא את תיקיית סביבת העבודה…",
  workspaceMissing: "התיקייה הזו אינה עדיין סביבת עבודה. חסרות: {folders}.",
  workspaceNotAFolder: "אלה קבצים במקום שבו סביבת העבודה צריכה תיקיות: {folders}. העבירו אותם או שנו את שמם קודם.",
  workspaceListSeparator: ", ",
  workspaceCreate: "יצירת תיקיות סביבת העבודה",
  workspaceCreated: "תיקיות סביבת העבודה נוצרו.",
  workspaceCreateRefused:
    "לא ניתן היה ליצור את תיקיות האפליקציה כאן. בדקו את התיקייה שממנה הופעלה האפליקציה — ייתכן שאחד מהשמות האלה כבר בשימוש, או שאין לאפליקציה הרשאת כתיבה בה.",
  workspaceCreateNotDone: "לא ניתן היה ליצור את כל תיקיות סביבת העבודה.",
  workspaceAnswerUnreadable: "לא ניתן היה לקרוא את התשובה מהאפליקציה, ולכן לא ידוע אם התיקיות נוצרו.",

  workspaceImportOff: "הייבוא כבוי עד שהתיקייה הזו תהיה סביבת עבודה.",
  workspaceNoFile: "לא נבחר קובץ.",
  workspaceImportWarnings: "מה עלה בייבוא ({count})",
  workspaceImportNotDone: "דבר לא יובא.",
  workspaceImportNotReady: "התיקייה הזו אינה עדיין סביבת עבודה, ולכן דבר לא יובא.",
  workspaceImportNotJson: "הקובץ הזה אינו JSON, ולכן דבר לא יובא.",
  workspaceImportUnsafe: "בקובץ הזה יש שם שהאפליקציה מסרבת לקרוא, כמו __proto__, ולכן דבר לא יובא.",
  workspaceImportTooLarge: "זה גדול מדי לייבוא בבת אחת: המגבלה היא 16 MB.",
  workspaceImportFileUnreadable: "לא ניתן היה לקרוא את הקובץ. ייתכן שהוא השתנה או הועבר מאז שנבחר: בחרו אותו שוב.",
  workspaceImportAnswerUnreadable: "לא ניתן היה לקרוא את התשובה לייבוא, ולכן ייתכן שהוא בוצע. הרשימות כאן נקראות מחדש.",
  workspaceImportUnconfirmed: "לא ידוע אם הייבוא בוצע.",

  dataNoSource: "לא הוגדר מקור נתונים",
  dataUpdates: "עדכוני נתונים",
  dataUpdatesAbout: "מחפש קטלוגים וקובצי דרישות חדשים במקור שהאפליקציה הופעלה איתו. החיפוש נעשה רק בלחיצה על הכפתור.",
  dataCheck: "חיפוש עדכוני נתונים",
  dataChecking: "מחפש עדכוני נתונים…",
  dataFetching: "מוריד את הקובץ…",
  dataFrom: "מתוך {source}. מה שכבר אצלכם מוצג כפי שהיה בזמן החיפוש.",
  dataFound: "קבצים חדשים או שונים: {count}. בחרו קובץ כדי לייבא אותו.",
  dataNothingNew: "אין חדש: כל הקבצים שברשימה כבר אצלכם.",
  dataNothingListed: "אין קבצים ברשימה של המקור.",
  dataLeftOut: "רשומות ברשימה שלא ניתן היה לקרוא והושמטו: {count}.",
  dataCatalog: "קטלוג {name}, {year}, נזחל ב-{date}",
  dataRequirements: "קובץ דרישות {name}",
  dataStatusNew: "חדש",
  dataStatusChanged: "שונה משלכם",
  dataStatusHad: "כבר אצלכם",
  dataPreview: "תצוגה מקדימה",
  dataImport: "ייבוא",
  dataPreviewLabel: "תצוגה מקדימה: {entry}",
  dataImportLabel: "ייבוא: {entry}",
  dataPreviewAgain: "תצוגה מקדימה חוזרת",
  dataImportAgain: "ייבוא חוזר",
  dataPreviewAgainLabel: "תצוגה מקדימה חוזרת: {entry}",
  dataImportAgainLabel: "ייבוא חוזר: {entry}",
  dataUnreachable: "לא ניתן היה להגיע למקור הנתונים. בדקו את החיבור לאינטרנט ונסו שוב.",
  dataTimedOut: "מקור הנתונים לא ענה בזמן.",
  dataAnsweredError: "מקור הנתונים ענה בשגיאה.",
  dataRedirectRefused: "מקור הנתונים הפנה לכתובת שהאפליקציה אינה עוקבת אחריה.",
  dataTooLarge: "מה שמקור הנתונים מציע גדול ממה שהאפליקציה מקבלת.",
  dataMismatch: "הקובץ שהגיע אינו הקובץ שמתואר ברשימה של המקור, ולכן לא נעשה בו שימוש.",
  dataIndexUnreadable: "לא ניתן היה לקרוא את רשימת הקבצים של מקור הנתונים.",
  dataIndexTooNew: "רשימת הקבצים של מקור הנתונים נוצרה לגרסה חדשה יותר של האפליקציה.",
  dataNotListed: "הקובץ הזה כבר לא נמצא ברשימה של מקור הנתונים. חפשו שוב עדכוני נתונים.",
  dataNotJson: "הקובץ שהגיע אינו JSON, ולכן לא נעשה בו שימוש.",
  dataWorkspaceRefused: "סביבת העבודה לא אפשרה לאפליקציה לקרוא את הקבצים שיש לכם, ולכן לא ידוע מה חדש.",
  dataNotDone: "האפליקציה לא הצליחה לעשות זאת.",
  dataAnswerUnreadable: "לא ניתן היה לקרוא את התשובה של האפליקציה לגבי מקור הנתונים.",

  workspaceCatalogs: "קטלוגים",
  workspaceCatalogsAbout:
    "קטלוג מכיל את הקורסים של שנה אקדמית אחת. ייבאו זחילה משוהם כדי למלא אותו; ייבוא של זחילה נוספת לאותה שנה מעדכן אותו. אפשר לבחור כמה זחילות של אותה שנה ולייבא אותן יחד. גם קטלוג מוכן, שנוצר באפליקציה או התקבל ממישהו אחר, מיובא כך, אחד בכל פעם.",
  workspaceCatalogsNone: "אין עדיין קטלוגים.",
  workspaceCatalogsUnlisted: "לא ניתן היה להציג את הקטלוגים שבסביבת העבודה שלכם.",
  workspaceCatalogChoose: "בחירת קובצי זחילה או קטלוג…",
  workspaceCatalogYear: "שנה אקדמית",
  workspaceCatalogImport: "ייבוא הקטלוג",
  workspaceCatalogImported: "הייבוא הושלם: {files}. בקטלוג לשנת {year} יש עכשיו {offerings} היצעי קורסים ו-{groups} קבוצות.",
  importPicksChanged: "בחלופות האלה, קבוצות שבחרתם שונות ממה שבקטלוג עכשיו:",
  importPicksMoved: "זמנים אחרים",
  importVariant: "{semester}, חלופה {name}",
  importPicksUnread: "לא ניתן היה לקרוא את מערכות השעות שלכם, ולכן לא ידוע אם קבוצה שבחרתם שונה ממה שבקטלוג.",
  workspaceCatalogTogether: "הקבצים האלה נכנסים יחד, ולכן או שכולם יובאו או שאף אחד מהם לא יובא: {files}.",
  workspaceCatalogYearsDiffer: "הקבצים הם של שנים אקדמיות שונות, ולכן דבר לא יובא: {files}. בחרו יחד קבצים של שנה אחת.",
  workspaceCatalogNotAlone: "קטלוג מוכן מיובא לבדו, ולכן דבר לא יובא. בחרו אותו שוב בלי הקבצים האחרים.",
  workspaceCatalogPreviewed:
    "עדיין לא יובא דבר. עם הייבוא הזה יהיו {offerings} היצעי קורסים ו-{groups} קבוצות בקטלוג לשנת {year}.",
  workspaceCatalogPreviewWarnings: "מה עלה במה שבחרתם ({count})",
  workspaceCatalogDecline: "לא לייבא",
  workspacePreviewAnswerUnreadable: "לא ניתן היה לקרוא את התשובה לגבי מה שבחרתם. דבר לא יובא.",
  workspaceCatalogNotACrawl: "הקובץ הזה אינו זחילה משוהם ואינו קטלוג, ולכן דבר לא יובא.",
  workspaceCatalogNotOne: "הקובץ הזה אינו קטלוג שגרסה זו יודעת לקרוא, ולכן דבר לא יובא.",
  workspaceCatalogOtherYear: "המקור רשם את הקטלוג הזה תחת {year}, אבל הוא של שנה אחרת, ולכן דבר לא יובא.",
  workspaceCatalogBadYear: "זו אינה שנה אקדמית שהאפליקציה יכולה להשתמש בה, ולכן דבר לא יובא.",
  workspaceCatalogStoredUnreadable:
    "לא ניתן היה לקרוא את הקטלוג לשנת {year} שכבר נמצא בסביבת העבודה, ולכן דבר לא יובא והקטלוג ההוא נשאר כפי שהוא. כדי לייבא קטלוג חדש, הוציאו אותו מתיקיית הקטלוגים.",
  workspaceCatalogRefused: "סביבת העבודה לא אפשרה לאפליקציה לקרוא או לכתוב את הקטלוג לשנת {year}, ולכן דבר לא יובא.",

  workspaceRequirements: "קובצי דרישות",
  workspaceRequirementsAbout: "קובץ דרישות מכיל את הכללים של תוכנית לימודים אחת. ייבאו את שלכם, ואז בחרו אותה במסך ההתקדמות.",
  workspaceRequirementsNone: "אין עדיין קובצי דרישות.",
  workspaceRequirementsUnlisted: "לא ניתן היה להציג את קובצי הדרישות שבסביבת העבודה שלכם.",
  workspaceRequirementsUnread: "לא ניתן היה לקרוא אותו כקובץ דרישות.",
  workspaceRequirementsChoose: "בחירת קובץ דרישות…",
  workspaceRequirementsImport: "ייבוא קובץ הדרישות",
  workspaceRequirementsImported: "תוכנית הלימודים {program} יובאה. אפשר לבחור אותה עכשיו במסך ההתקדמות.",
  workspaceRequirementsReplaced: "תוכנית הלימודים {program} יובאה והחליפה את הקובץ {name}.",
  workspaceRequirementsNotOne: "הקובץ הזה אינו קובץ דרישות שגרסה זו יודעת לקרוא, ולכן הוא לא יובא.",
  workspaceRequirementsBadName: "האפליקציה אינה יכולה להשתמש בשם של הקובץ הזה. תנו לו שם קצר יותר ובחרו אותו שוב.",
  workspaceRequirementsRefused:
    "סביבת העבודה לא קיבלה קובץ בשם {name}, ולכן הוא לא יובא. ייתכן שהשם ארוך מדי או שיש בו תו שאסור בשם של קובץ, או שהאפליקציה אינה יכולה לקרוא או לכתוב את הקובץ הזה.",
  workspaceRequirementsNotListed:
    "לא ניתן היה להציג את קובצי הדרישות שבסביבת העבודה שלכם, ולכן לא ידוע אם אחד מהם יוחלף. דבר לא יובא.",
  workspaceReplaceAsk: "בסביבת העבודה כבר יש קובץ דרישות בשם {name}. להחליף אותו?",
  workspaceReplaceCost: "הקובץ שנמצא שם עכשיו לא יישמר.",
  workspaceReplace: "החלפה",
  workspaceReplaceKeep: "להשאיר את הקיים",

  importChangesCounted: "קבוצות שנוספות: {added}. מוסרות: {removed}. עוברות לזמנים אחרים: {moved}.",
  importChangesNone: "אף קבוצה לא נוספת, מוסרת או עוברת לזמן אחר.",
  importChangesHeading: "קורסים שהקבוצות שלהם משתנות ({count})",
  importChangesRest: "הצגת השאר ({count})",
  importChangeOfferingGone: "כבר לא מוצע כקורס של {semesters}.",
  importChangeOfferingAndExamsGone: "כבר לא מוצע כקורס של {semesters}. גם הבחינות שהיו לו שם מוסרות.",
  importChangeAdded: "נוספת: קבוצה {group} ({lesson}; {semesters}): {times}",
  importChangeRemoved: "מוסרת: קבוצה {group} ({lesson}; {semesters}): {times}",
  importChangeMoved: "עוברת: קבוצה {group} ({lesson}; {semesters}): הייתה {before}, עכשיו {after}",
  importChangeNoMeetings: "ללא מפגשים",
  importChangeNoSemester: "סמסטר לא ידוע",

  importWarnUnknown: "עלה משהו שלגרסה הזו של הדף אין מילים בשבילו.",
  importWarnHoursDoNotDivide: "{course}, קבוצה {group}: השעות אינן תואמות את הימים, ולכן ייתכן שחלק מהמפגשים חסרים.",
  importWarnMeetingUnreadable: "{course}, קבוצה {group}: לא ניתן היה לקרוא יום או שעה של מפגש, ולכן הוא חסר.",
  importWarnHoursCell: "{course}, קבוצה {group}: השעות ״{cell}״ אינן טווח זמן אחד, ולכן לא נוצר מהן מפגש.",
  importWarnSemesterUnreadable: "{course}, קבוצה {group}: לא ניתן היה לקרוא את הסמסטר.",
  importWarnMeetingsOverlap: "{course}, קבוצה {group} ({lesson}; {semesters}): שניים מהמפגשים שלה חופפים: {first}, וגם {second}.",
  importWarnMeetingNoTime: "{course}, קבוצה {group} ({lesson}; {semesters}): מפגש אינו מסתיים אחרי שהוא מתחיל: {meeting}.",
  importWarnGroupSuperseded: "{course}, קבוצה {group} ({lesson}; {semesters}) אינה מופיעה במה שמיובא, ולכן הייבוא מסיר אותה.",
  importWarnUnusualNumber: "{course} הוא מספר קורס חריג. הייבוא משאיר אותו כפי שהוא.",
  importWarnNumberUnreadable: "לא ניתן היה לקרוא את ״{code}״ כמספר קורס.",
  importWarnDetailKey: "לא ניתן היה להתאים לקורס את הפרטים שתחת ״{key}״.",
  importWarnDetailWithoutOffering: "יש פרטים על {course} ({semesters}), שאינו בקטלוג, ולכן הם הושמטו.",
  importWarnDetailBeforeOffering:
    "הפרטים על {course} ({semesters}) שבקובץ הזה הושמטו, כי הקורס נמצא רק בקובץ שמוזג אחריו.",
  importWarnWeeklyHours: "{course}: לא ניתן היה לקרוא את השעות השבועיות.",
  importWarnDetailGroupUnknown: "{course}: לא ניתן היה להתאים את השעות השבועיות לאחת מהקבוצות שלו, ולכן הן הושמטו.",
  importWarnDetailGroupAmbiguous: "{course}: השעות השבועיות הן של קבוצה {group}, ויש יותר מאחת כזו, ולכן הן הושמטו.",
  importWarnDetailWithoutGroup: "יש פרטים על קבוצה שאינה בזחילה הזו (מזהה שוהם {lid}), ולכן הם הושמטו.",
  importWarnLidNotUnique: "לשתי שורות בזחילה יש אותו מזהה שוהם, {lid}.",
  importWarnExamUnreadable: "{course}: לא ניתן היה לקרוא בחינה.",
  importWarnYearMismatch: "הקובץ השמור לשנת {part} מציין שהוא הקטלוג לשנת {catalog}, ולכן הוא נשאר כפי שהוא.",
  importWarnSourceOlder:
    "{query}: מה שמיובא נזחל ב-{date}, ומה ששמור נזחל ב-{stored}. הייבוא עלול להחליף נתונים חדשים בישנים יותר.",
  importWarnProvenanceMissing: "הזחילה אינה מציינת מתי והיכן נוצרה.",

  requirementsWarnFileUnreadable: "אין בו גרסה ותוכנית לימודים שאפשר לקרוא.",
  requirementsWarnTooNew: "הוא נכתב לגרסה חדשה יותר של האפליקציה (פורמט {found}).",
  requirementsWarnUnsupported: "הפורמט שלו, {found}, אינו פורמט שהאפליקציה הזו קוראת.",
  requirementsWarnUnsafeKey: "יש בו שם שהאפליקציה מסרבת לקרוא: {key}, ב-{at}.",
  requirementsWarnEntryDropped: "לא ניתן היה לקרוא את {at}, והוא הושמט.",
  requirementsWarnEntryDroppedField: "{at} הושמט, כי לא ניתן היה לקרוא את {field} שלו.",
  requirementsWarnListUnreadable: "{at} צריך להיות רשימה ואינו כזה, ולכן נקרא כרשימה ריקה.",
  requirementsWarnSection: "לא ניתן היה לקרוא את {at}, ולכן נעשה שימוש בברירות המחדל שלו.",
  requirementsWarnSectionField: "לא ניתן היה לקרוא את {field} ב-{at}, ולכן נעשה שימוש בברירת המחדל שלו.",
  requirementsWarnTooDeep: "{at} מקונן עמוק מדי והושמט, עם כל מה שבתוכו.",
  requirementsWarnDuplicateId: "{at} הושמט, כי המזהה שלו, {id}, כבר נמצא בשימוש ב-{first}.",
  requirementsWarnUnknownPool: "{at} מפנה למאגר {pool}, שהקובץ אינו מגדיר.",
  requirementsWarnUnknownSet: "{at} מפנה לקבוצת הקורסים {set}, שהקובץ אינו מגדיר.",
  requirementsWarnUnknownRequirement: "{at} מפנה לדרישה {id}, שהקובץ אינו מגדיר.",
  requirementsWarnSurplusNotCredits:
    "{at} מקבלת רק קורסים שמעבר למכסה של דרישה אחרת, וזה אפשרי רק בין שתי דרישות של נקודות זכות. {id} אינה כזו, ולכן ההגדרה לא נלקחה בחשבון.",
  requirementsWarnSurplusLoop:
    "{at} מקבלת רק קורסים שמעבר למכסה של {id}, וזו מובילה חזרה לנקודת ההתחלה, ולכן ההגדרה לא נלקחה בחשבון.",
  requirementsWarnEquivalenceLoop: "השקילויות ב-{at} חוזרות לנקודת ההתחלה, ולכן כולן נקראות כ-{course}.",
  requirementsWarnCreditsMissing: "{at}: נקודות הזכות של {course} חסרות, ולכן הוא נספר כ-0 נקודות.",

  settingsHeading: "הגדרות",
  settingsSpacing: "מרווח בין בחינות, בימים",
  settingsSpacingAbout:
    "תופיע אזהרה כשבין שתי בחינות יש פחות ימים מזה. 0 מבטל את האזהרה הזו; שתי בחינות באותו יום עדיין יוצגו כהתנגשות.",
  settingsCreditLimit: "מגבלת נקודות זכות לסמסטר",
  settingsCreditLimitAbout: "התוכנית תזהיר כשבסמסטר יש יותר נקודות זכות מזה.",
  settingsNotACount: "לא נשמר: צריך להיות מספר שלם, 0 או יותר.",

  workspaceBackups: "גיבויים",
  workspaceBackupsAbout:
    "בכל פעם שהעבודה שלך נשמרת, נשמר עותק של מה שהשמירה החליפה. שחזור של עותק מחזיר אותו; ההגדרות שלך נשארות כפי שהן, ו״ביטול״ מבטל את השחזור.",
  workspaceBackupsLoading: "קורא את הגיבויים שלך…",
  workspaceBackupsNone: "אין עדיין גיבויים.",
  workspaceBackupsUnreadable: "לא ניתן היה לקרוא את תיקיית הגיבויים, ולכן אי אפשר להציג גיבויים.",
  workspaceBackupsAnswerUnreadable: "לא ניתן היה לקרוא את התשובה על הגיבויים שלך.",
  workspaceStateFileUnreadable: "לא ניתן היה לפתוח את הקובץ שבו העבודה שלך שמורה, ולכן אי אפשר לשחזר אליו גיבוי.",
  workspaceRestore: "שחזור",
  workspaceRestoreLabel: "שחזור הגיבוי מ-{when}",
  workspaceRestored: "הגיבוי מ-{when} שוחזר. ״ביטול״ מחזיר את מה שהוחלף.",
  workspaceRestoredOverUnreadable:
    "הגיבוי מ-{when} שוחזר. לא ניתן היה לקרוא את הקובץ שהוחלף, ולכן ״ביטול״ לא יחזיר אותו; " +
    "עותק שלו נמצא עכשיו בין הגיבויים שלך.",
  workspaceRestoredPartly: "חלק מהרשומות לא ניתנו לקריאה והושמטו.",
  workspaceRestoreUnchanged: "העבודה שלך כבר זהה לגיבוי מ-{when}, ולכן דבר לא השתנה.",
  workspaceRestoreStale: "העבודה שלך השתנתה במקום אחר מאז שהדף קרא אותה, ולכן הגיבוי לא שוחזר. הדף קורא אותה מחדש.",
  workspaceRestoreFileUnreadable: "לא ניתן היה לקרוא את הקובץ שבו העבודה שלך שמורה, ולכן הגיבוי לא שוחזר.",
  workspaceRestoreRefused:
    "סביבת העבודה לא אפשרה לאפליקציה לקרוא את הגיבוי, או לקרוא או לכתוב את העבודה השמורה, ולכן הוא לא שוחזר.",
  workspaceRestoreBackupRefused: "לא ניתן היה לשמור קודם עותק של העבודה הנוכחית, ולכן הגיבוי לא שוחזר והעבודה שלך נשארה כפי שהייתה.",
  workspaceRestoreNotFound: "הגיבוי הזה כבר אינו קיים. הרשימה נקראת מחדש.",
  workspaceRestoreUnreadable: "לא ניתן היה לקרוא את הגיבוי הזה כעבודה שמורה, ולכן הוא לא שוחזר.",
  workspaceRestoreNotDone: "הגיבוי לא שוחזר.",
  workspaceRestoreAnswerUnreadable: "לא ניתן היה לקרוא את התשובה לשחזור, ולכן ייתכן שהוא בוצע. הדף קורא את העבודה שלך מחדש.",
  editRestoreBackup: "שחזור גיבוי",

  workspaceFileWarnings: "חלק מהעבודה השמורה שלך אינו כפי שהאפליקציה מצפה, והיא נפתחה בכל זאת: {list}.",
  fileWarningEntryDropped: "רשומה שלא ניתן היה לקרוא הושמטה",
  fileWarningListUnreadable: "רשימה שלא ניתן היה לקרוא נקראה כריקה",
  fileWarningCohortUnreadable: "לא ניתן היה לקרוא את המחזור שלך, ולכן לא נקבע מחזור",
  fileWarningPrimaryNotUnique: "למערכת שעות יש יותר מחלופה ראשית אחת",
  fileWarningRegisteredNotUnique: "למערכת שעות יש יותר מחלופה אחת המסומנת כרשומה",
  fileWarningBlockedSemester: "רישום של זמן להשאיר פנוי מציין סמסטר אחר מזה של מערכת השעות שלו",
  fileWarningBlockedRange: "רישום של זמן להשאיר פנוי אינו מסתיים אחרי שהוא מתחיל",
  fileWarningPickNotUnique: "בחלופה יש שתי בחירות לאותו סוג שיעור של קורס",
  fileWarningTimetableNotUnique: "לסמסטר אחד יש שתי מערכות שעות",
  fileWarningAttemptIdNotUnique: "לשתי רשומות בתוכנית שלך היה אותו מזהה, ולכן אחת מהן קיבלה מזהה חדש",
};
