/**
 * The Overview's strings (#488): what it adds to the ones its panes draw with, which are their own
 * screens'.
 *
 * One of the tables `./strings.ts` composes into one `t()`; a string is added to the file of the
 * screen it is on, in both languages. Hebrew is typed against this file's English keys, so a key
 * missing from either language fails the typecheck.
 */
export const overviewEnglish = {
  overview: "Overview",
  /** Beside the name of the Week's pane and the Exams': which Variant they show. */
  overviewVariant: "Variant {name}",
  /** At the foot of a pane with less room than its content. */
  overviewMoreOne: "1 more not shown here in full",
  overviewMore: "{count} more not shown here in full",
  overviewMoreUncounted: "There is more than fits here",
  overviewNothingLeft: "Nothing is left to choose.",
  overviewStillToChooseOf: "Still to choose: {program}",
} as const;

export const overviewHebrew: Record<keyof typeof overviewEnglish, string> = {
  overview: "סקירה",
  overviewVariant: "חלופה {name}",
  overviewMoreOne: "ועוד אחד שלא מוצג כאן במלואו",
  overviewMore: "ועוד {count} שלא מוצגים כאן במלואם",
  overviewMoreUncounted: "יש עוד מעבר למה שנכנס כאן",
  overviewNothingLeft: "לא נשאר מה לבחור.",
  overviewStillToChooseOf: "עדיין לבחירה: {program}",
};
