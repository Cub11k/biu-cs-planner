/**
 * The strings of "Suggest a week" (#445, #484), in the Timetable.
 *
 * One of the tables `./strings.ts` composes into one `t()`. Hebrew is typed against this file's
 * English keys, so a key missing from either language fails the typecheck.
 */
export const generatorEnglish = {
  generatorOpen: "Suggest a week",
  generatorHeading: "Suggested timetables for {name}",
  /** What the suggestions are ranked by, before its four keys in the order they are compared (#582). */
  generatorOrder: "What matters most:",
  generatorKeyBlocked: "Time to keep free",
  generatorKeyFreeDays: "Free days",
  generatorKeyGaps: "Fewer gaps",
  generatorKeyStart: "A later start",
  generatorKeyUp: "Move up: {key}",
  generatorKeyDown: "Move down: {key}",
  generatorKeyMoved: "{key}: now {place} of {count}",
  generatorOrderDefault: "Back to the default order",
  generatorOrderIsDefault: "The order is the default again",
  /** What to suggest, when there is a choice of it (#583). */
  generatorSuggest: "Suggest",
  generatorSuggestFill: "Keep what I picked and fill in the rest",
  generatorSuggestNew: "A whole new week",
  generatorSuggestYear: "{first} and {second} together",
  /** Over the list for two semesters (#584): which variant of the other one it is about, or why only one is suggested for. */
  generatorYearOther: "For {semester}, these are about the courses of its primary variant, {name}.",
  generatorYearTrayEmpty: "There is nothing to schedule in {semester} yet, so these are for {other} alone.",
  generatorYearNothingToCombine:
    "No course to schedule in {semester} has groups to choose from, so these are for {other} alone.",
  generatorYearNothing: "There is no course with groups to choose from in either semester, so there is nothing to suggest.",
  generatorYearTotals: "Both weeks together:",
  /** Over the list, when a Pick of a Group no longer offered gives way to what is suggested. */
  generatorReplaces: "{course}: {group} is no longer offered, so it is replaced.",
  generatorFillLegend: "In the drawings, what you picked is pale and what is new is in full color.",
  generatorLoading: "Working out timetables…",
  /** That the list is there, said where a screen reader heard that it was being worked out (#562). */
  generatorCount: "{count} suggestions",
  generatorCountOne: "1 suggestion",
  generatorUnread: "The suggestions could not be read, so none are shown. That does not mean there are none.",
  generatorTrayEmpty: "There is nothing to schedule in this variant yet, so there is nothing to suggest.",
  generatorNothingToCombine: "No course to schedule here has groups to choose from.",
  generatorNone: "Every combination of the groups offered here has a clash, so there is no timetable to suggest.",
  /** No candidate, and a combination passed over that may have had no Clash (#471). */
  generatorNonePassedOver:
    "There is no timetable to suggest. Some combinations were not suggested, because a course here is " +
    "offered in two ways and its groups could be mistaken for the other one's. One of those may have no clash.",
  generatorNoneBeside: "Nothing fits beside what you picked: every combination of the others has a clash.",
  generatorNonePassedOverBeside:
    "Nothing that can be suggested fits beside what you picked. Some combinations were not suggested, because a " +
    "course here is offered in two ways and its groups could be mistaken for the other one's. One of those may fit.",
  generatorStoppedNoneBeside:
    "The search stopped at its limit before finding anything that fits beside what you picked. There may still be something.",
  generatorTryNew: "Suggest a whole new week",
  generatorStopped:
    "The search stopped at its limit before trying every combination, so there may be a better one than these.",
  generatorStoppedNone:
    "The search stopped at its limit before finding a timetable without a clash. There may still be one.",
  generatorLeftOutNoOffering: "{course} is left out: this semester's catalog does not have it.",
  generatorLeftOutNoGroups: "{course} is left out: the catalog lists no groups for it.",
  /** One of the two above, when the suggestions are for two semesters. */
  generatorLeftOutIn: "In {semester}, {said}",
  generatorOption: "Option {number}",
  generatorCourseGroups: "{course}: {groups}",
  /** A Course with several Offerings here: the Semesters of the one these Groups are of (#471). */
  generatorCourseGroupsOf: "{course} ({semesters}): {groups}",
  generatorGroup: "{lessonType} {number}",
  generatorSeparator: ", ",
  generatorBlocked: "{minutes} minutes inside time to keep free",
  generatorFreeDays: "{days} free days, Sunday to Friday",
  generatorFreeDaysOne: "1 free day, Sunday to Friday",
  generatorGaps: "{minutes} minutes of gaps between meetings",
  generatorStart: "Earliest start {time}",
  generatorNoStart: "No meetings at a fixed time",
  generatorMake: "Use this week",
  generatorMakeYear: "Use these weeks",
  generatorKeeps: "Using one makes a new variant. The one you have stays.",
  generatorKeepsYear: "Using one makes a new variant in each semester. The ones you have stay.",
  generatorKeepsIn: "Using one makes a new variant in {semester}. The one you have stays.",
  /** After one was used: where else a variant was made, which is not on the screen. */
  generatorMadeToo: "A new variant was made in {semester} too.",
  generatorMadeElsewhere: "A new variant was made in {semester}.",
  generatorFills: "Using one adds its groups to this variant.",
  generatorGone: "That variant was not made: the catalog or your variants changed. The suggestions were worked out again.",
  generatorNotFilled: "Those groups were not added: the catalog or your variants changed. The suggestions were worked out again.",
  /** In the name of the Variant made, before a number: "A (generated 1)". At most 40 characters. */
  generatorVariantWord: "generated",
  /** The undo stack's name for it, said by the shell. */
  editGenerateVariant: "making a suggested variant",
  editFillVariant: "filling in a variant",
} as const;

export const generatorHebrew: Record<keyof typeof generatorEnglish, string> = {
  generatorOpen: "הצעת שבוע",
  generatorHeading: "מערכות שעות מוצעות עבור {name}",
  generatorOrder: "מה הכי חשוב:",
  generatorKeyBlocked: "זמן להשאיר פנוי",
  generatorKeyFreeDays: "ימים פנויים",
  generatorKeyGaps: "פחות חלונות",
  generatorKeyStart: "התחלה מאוחרת יותר",
  generatorKeyUp: "העברה למעלה: {key}",
  generatorKeyDown: "העברה למטה: {key}",
  generatorKeyMoved: "{key}: עכשיו במקום {place} מתוך {count}",
  generatorOrderDefault: "חזרה לסדר הרגיל",
  generatorOrderIsDefault: "הסדר חזר לסדר הרגיל",
  generatorSuggest: "מה להציע",
  generatorSuggestFill: "להשאיר את מה שבחרתי ולהשלים",
  generatorSuggestNew: "שבוע חדש לגמרי",
  generatorSuggestYear: "{first} ו{second} יחד",
  generatorYearOther: "עבור {semester}, ההצעות הן לפי הקורסים של החלופה הראשית שלו, {name}.",
  generatorYearTrayEmpty: "עדיין אין מה לשבץ ב{semester}, ולכן ההצעות הן עבור {other} בלבד.",
  generatorYearNothingToCombine: "לאף קורס לשיבוץ ב{semester} אין קבוצות לבחור מהן, ולכן ההצעות הן עבור {other} בלבד.",
  generatorYearNothing: "בשני הסמסטרים אין קורס עם קבוצות לבחור מהן, ולכן אין מה להציע.",
  generatorYearTotals: "שני השבועות יחד:",
  generatorReplaces: "{course}: {group}. הקבוצה כבר לא מוצעת, ולכן היא מוחלפת.",
  generatorFillLegend: "בציורים, מה שבחרתם בהיר, ומה שחדש בצבע מלא.",
  generatorLoading: "מחשב הצעות למערכת שעות…",
  generatorCount: "{count} הצעות",
  generatorCountOne: "הצעה אחת",
  generatorUnread: "לא ניתן היה לקרוא את ההצעות, ולכן אף אחת אינה מוצגת. אין פירוש הדבר שאין הצעות.",
  generatorTrayEmpty: "עדיין אין מה לשבץ בחלופה הזו, ולכן אין מה להציע.",
  generatorNothingToCombine: "לאף קורס לשיבוץ כאן אין קבוצות לבחור מהן.",
  generatorNone: "בכל צירוף של הקבוצות המוצעות כאן יש התנגשות, ולכן אין מערכת להציע.",
  generatorNonePassedOver:
    "אין מערכת שעות להציע. חלק מהצירופים לא הוצעו, כי קורס כאן ניתן בשתי צורות והקבוצות שלו " +
    "עלולות להיחשב לקבוצות של הצורה האחרת. ייתכן שלאחד מהם אין התנגשות.",
  generatorNoneBeside: "שום דבר לא משתלב לצד מה שבחרתם: בכל צירוף של השאר יש התנגשות.",
  generatorNonePassedOverBeside:
    "שום דבר שאפשר להציע לא משתלב לצד מה שבחרתם. חלק מהצירופים לא הוצעו, כי קורס כאן ניתן בשתי צורות " +
    "והקבוצות שלו עלולות להיחשב לקבוצות של הצורה האחרת. ייתכן שאחד מהם משתלב.",
  generatorStoppedNoneBeside:
    "החיפוש נעצר במגבלה שלו לפני שנמצא משהו שמשתלב לצד מה שבחרתם. ייתכן שבכל זאת יש כזה.",
  generatorTryNew: "הצעת שבוע חדש לגמרי",
  generatorStopped: "החיפוש נעצר במגבלה שלו לפני שנוסו כל הצירופים, ולכן ייתכן שיש מערכת טובה מאלה.",
  generatorStoppedNone: "החיפוש נעצר במגבלה שלו לפני שנמצאה מערכת ללא התנגשות. ייתכן שבכל זאת יש כזו.",
  generatorLeftOutNoOffering: "{course} לא נכלל: הוא אינו בקטלוג של הסמסטר הזה.",
  generatorLeftOutNoGroups: "{course} לא נכלל: בקטלוג אין לו קבוצות.",
  generatorLeftOutIn: "ב{semester}, {said}",
  generatorOption: "אפשרות {number}",
  generatorCourseGroups: "{course}: {groups}",
  generatorCourseGroupsOf: "{course} ({semesters}): {groups}",
  generatorGroup: "{lessonType} {number}",
  generatorSeparator: ", ",
  generatorBlocked: "{minutes} דקות בתוך זמן שביקשתם להשאיר פנוי",
  generatorFreeDays: "{days} ימים פנויים, ראשון עד שישי",
  generatorFreeDaysOne: "יום פנוי אחד, ראשון עד שישי",
  generatorGaps: "{minutes} דקות חלון בין מפגשים",
  generatorStart: "ההתחלה המוקדמת ביותר {time}",
  generatorNoStart: "אין מפגשים בשעה קבועה",
  generatorMake: "שימוש בשבוע הזה",
  generatorMakeYear: "שימוש בשבועות האלה",
  generatorKeeps: "השימוש יוצר חלופה חדשה. הקיימת נשארת.",
  generatorKeepsYear: "השימוש יוצר חלופה חדשה בכל סמסטר. הקיימות נשארות.",
  generatorKeepsIn: "השימוש יוצר חלופה חדשה ב{semester}. הקיימת נשארת.",
  generatorMadeToo: "נוצרה חלופה חדשה גם ב{semester}.",
  generatorMadeElsewhere: "נוצרה חלופה חדשה ב{semester}.",
  generatorFills: "השימוש בהצעה מוסיף את הקבוצות שלה לחלופה הזו.",
  generatorGone: "החלופה לא נוצרה: הקטלוג או החלופות שלכם השתנו. ההצעות חושבו מחדש.",
  generatorNotFilled: "הקבוצות לא נוספו: הקטלוג או החלופות שלכם השתנו. ההצעות חושבו מחדש.",
  generatorVariantWord: "מוצעת",
  editGenerateVariant: "יצירת חלופה מוצעת",
  editFillVariant: "השלמת חלופה",
};
