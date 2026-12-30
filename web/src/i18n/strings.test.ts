import { expect, it } from "vitest";
import { DIRECTION, LANGUAGES, STRING_KEYS, t } from "./strings.ts";

it("fills a placeholder with the value given for it", () => {
  expect(t("en", "catalogMissing", { year: 2027 })).toContain("2027");
  expect(t("en", "groupsCount", { count: 5 })).toBe("5 groups");
});

it("leaves a placeholder nobody filled alone rather than printing undefined", () => {
  expect(t("en", "groupsCount", {})).toBe("{count} groups");
});

it("answers in every language it offers, each with a direction", () => {
  for (const language of LANGUAGES) {
    expect(t(language, "timetable")).not.toBe("");
    expect(["ltr", "rtl"]).toContain(DIRECTION[language]);
  }
});

/**
 * A placeholder is the one part of a string a translator can silently drop, and the type
 * system cannot see it: `Record<StringKey, string>` says Hebrew has a row for `undoneEdit`,
 * not that the row still has `{edit}` in it. A translation that lost one would print a
 * sentence with a hole where the name of the edit belonged, in one language only.
 */
const placeholdersIn = (template: string): string[] =>
  [...template.matchAll(/\{(\w+)\}/g)].map((found) => found[1]!).sort();

it("keeps every placeholder in every language, so a translation cannot lose one", () => {
  for (const key of STRING_KEYS) {
    const [first = "en", ...rest] = LANGUAGES;
    const expected = placeholdersIn(t(first, key));
    for (const language of rest) {
      expect(placeholdersIn(t(language, key)), `${key} in ${language}`).toEqual(expected);
    }
  }
});

/**
 * The four sentences #232 added, in Hebrew as well as English (`CLAUDE.md`). The type makes a
 * Hebrew row exist; this says it is not the English sentence copied across.
 */
it.each([
  "picksBackupRefused",
  "historyBackupRefused",
  "settingsBackupRefused",
  "picksSaveAnswerUnreadable",
  "saveUnconfirmed",
] as const)("has %s in Hebrew, and not as the English sentence", (key) => {
  expect(t("he", key)).not.toBe(t("en", key));
  expect(t("he", key)).toMatch(/[\u0590-\u05FF]/);
});

/** #493: a Blocked Time has one name on screen, "time to keep free", and this is the other one. */
it("never calls time to keep free a blocked time", () => {
  for (const key of STRING_KEYS) {
    expect(t("en", key), key).not.toMatch(/blocked time/i);
    expect(t("he", key), key).not.toMatch(/זמן חסום|זמנים חסומים|הזמן החסום/);
  }
});

/** #493: "Pick a exam". A Lesson Type is any of a dozen names, so no sentence may put an article before one. */
it("puts no article before a Lesson Type", () => {
  for (const key of STRING_KEYS) expect(t("en", key), key).not.toMatch(/\b(a|an|the) \{lessonType\}/i);
});
