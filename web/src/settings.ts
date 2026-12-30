/**
 * The student's preferences, as the page reaches them: the two routes #115 added, behind the
 * typed client and nothing else (`docs/design.md`, "Architecture"; ADR-0002).
 *
 * Beside the components rather than inside one, for the same reason `history.ts` and
 * `timetable/picks.ts` are: the requests and every answer the API can give are testable against
 * a fake fetch, without a browser. Every shape below is read off the contract with
 * `InferResponseType` and none is redeclared here, so a refusal added to the API is a compile
 * error in the component that has to say it rather than a sentence that silently never shows.
 *
 * **Where a preference lives is ADR-0014's decision and not this module's.** A per-device display
 * preference belongs to the browser's own store — that is the colour scheme, and `./scheme.ts`
 * keeps it in `localStorage`. A preference about the person or the document belongs in the State
 * File, and a language is that kind: a Hebrew speaker wants Hebrew on every device they own. So
 * this module reads and writes a language over HTTP, and nothing here mirrors it into the browser.
 *
 * **What the first paint does.** The page cannot know the language until it has read a State
 * File, so the first render is the **guess** — `guessLanguage` over the browser's languages — and
 * the document flips when the answer lands only if the file holds a choice that differs from it: a
 * student whose stored choice disagrees with their browser sees that flash, once per load, on a
 * same-origin loopback GET. Before React mounts, what shows is `index.html`'s static
 * `<html lang="en" dir="ltr">`. Holding the first paint was weighed and turned down:
 *
 *   - **Holding the first paint** until the answer arrives. The answer may never arrive — the
 *     server is not running, or this page has no launch token — so a hold needs a timeout, which
 *     is this flash with extra steps and a blank page in front of it. `main.tsx` can apply the
 *     scheme before React mounts because `localStorage` is synchronous; nothing makes an HTTP
 *     answer synchronous.
 *
 * **The guess is shown and never written (#173, ADR-0014).** `core`'s `settingsSchema` holds `null`
 * for *never chosen*, so this page can tell that from *chose English*: `null` shows the guess, and a
 * language the file holds always wins over it. Nothing here sends the guess — the only change that
 * goes out is one the student made — so a guess can neither follow the student to another device
 * as though it were a preference nor overwrite a deliberate English choice.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.ts";
import { askApi, type AnswerOf } from "./body.ts";
import type { ApiClient } from "./changes.ts";
import { LANGUAGES, type Language } from "./i18n/strings.ts";
import type { InferRequestType, InferResponseType } from "hono/client";

type SettingsRoutes = ApiClient["api"]["settings"];
type ReadRoute = SettingsRoutes["$get"];
type SaveRoute = SettingsRoutes["$patch"];

type Answer = InferResponseType<ReadRoute>;

/** The answer that carries the preferences; the other carries the reason and the Warnings. */
type ServedSettings = Extract<Answer, { language: unknown }>;

/** Why the API would not serve or change the preferences, in one word. */
export type SettingsRefusal = Extract<Answer, { reason: unknown }>["reason"];

/**
 * A Warning the answer carried. `settings-unreadable` is the one this ticket is about: `core`
 * raises it per field it could not read, and something has to show it — a preference silently
 * back at its default is the one a student cannot tell from a preference they never set.
 */
export type SettingsWarning = ServedSettings["warnings"][number];

/**
 * Which revision of the State File the preferences were read from, and what a change made on
 * them has to be based on (docs/design.md, "External edits"). Opaque: held and handed back, never
 * taken apart, and never compared for anything but equality. `undefined` is the claim that there
 * is no State File yet, which the server fails closed on when there is one — so a page with no
 * revision in hand must not send a change at all rather than send one (#111).
 */
export type SettingsVersion = ServedSettings["version"];

/** The preferences to change, and only those. A field not named is a field left alone. */
export type SettingsChange = {
  /**
   * The translation files' set and not the contract's: the page can only ask for a language it has
   * strings for, and `languageOf` is what narrows an answer to the same set.
   */
  language?: Language;
} & Partial<NumberSettings>;

/** The preferences that are a number the checks go by (#542). */
export type NumberSettings = Pick<ServedSettings, "examSpacingDays" | "creditLoadLimit">;

export type SettingsResult =
  | {
      kind: "served";
      /**
       * `null` when the State File says nobody chose one (#173), which is where the guess applies.
       *
       * `undefined` when the API served a language this build has no strings for. Not an error
       * and not a crash: `t()` would index the translation tables with it and render nothing, so
       * an unrecognised value is read as *never told* and whatever is on screen is kept —
       * `./scheme.ts` gives every way of not knowing that same one answer.
       */
      language: Language | null | undefined;
      examSpacingDays: ServedSettings["examSpacingDays"];
      creditLoadLimit: ServedSettings["creditLoadLimit"];
      version: SettingsVersion;
      warnings: SettingsWarning[];
    }
  | { kind: "refused"; reason: SettingsRefusal | undefined; warnings: SettingsWarning[] }
  /** This page has no launch token, so the server will not talk to it (ADR-0004). */
  | { kind: "unauthorized" }
  /**
   * The answer arrived and its body is not one this page can read — Vite's HTML 500 when the
   * server is not running behind the dev proxy, hono's plain-text 404 for a path a newer bundle
   * asks for (`readBody` in ./body.ts).
   *
   * **It used to be folded into `refused` with no reason, and that is #207.** The screen says
   * that arm as `settingsNotDone` — "Your preference was not changed." — and this arm is reached
   * from the **served** arm as well as the refused one, so an unparseable 200 to a `PATCH` may
   * perfectly well have written. A sentence asserting the write did not happen is an affirmative
   * false statement about a student's own data in exactly the case where nobody knows, which is
   * the defect #197's two reviewers found in the Picks pane and fixed there. So it is its own
   * arm, as `timetable/picks.ts` makes it, and the two sentences for it claim nothing either way.
   *
   * **A body that is not JSON at all is an answer rather than a crash**, and `readBody` in
   * ./body.ts is what makes it one. That guard used to be a private copy here; two more copies
   * were written by hand in `timetable/picks.ts` and `timetable/offerings.ts` and were both still
   * letting `json()` reject, which is #171 — so there is one of it now and four modules share it.
   *
   * Letting `json()` reject was the first version of this module and it was a real bug: the
   * rejection escaped both callers, so `saving` was never cleared and the language switch stayed
   * disabled and silent for the life of the page. `useHistory` clears `stepping` in a `finally`
   * for the same reason; this module does both — it clears the flag *and* turns the body into an
   * answer, because a disabled control with no sentence is the failure #111 is about.
   */
  | { kind: "unreadable-answer" }
  /** The request never arrived: the server is not running, or not running here. */
  | { kind: "unreachable" };

/** A language the translation files have strings for, or nothing. */
const languageOf = (served: string): Language | undefined =>
  LANGUAGES.find((known) => known === served);

/**
 * The language to show when nobody chose one (#173): the first of the browser's languages, in its
 * order, that this build has strings for, and English when it has none of them. It is also the
 * first React render, before any State File is read, so for the commonest case — a student who has
 * chosen nothing — the answer landing flips nothing. Shown, never stored (ADR-0014).
 */
export const guessLanguage = (preferred: readonly string[]): Language =>
  preferred.map((tag) => languageOf(tag.split("-")[0]!.toLowerCase())).find(Boolean) ?? "en";

/**
 * Sends one request and reads its answer, every one the same way (`askApi` in ./body.ts): a body
 * that is not JSON comes back as `unreadable-answer` (see `SettingsResult`) rather than as either a
 * rejection or a lie about where the server is.
 */
const ask = (send: () => Promise<AnswerOf<ReadRoute | SaveRoute>>): Promise<SettingsResult> =>
  askApi(send, {
    refused: (body: { reason?: SettingsRefusal; error?: unknown; warnings?: SettingsWarning[] }): SettingsResult => ({
      kind: "refused",
      reason: body.reason,
      warnings: body.warnings ?? [],
    }),
    served: (body: ServedSettings): SettingsResult | undefined =>
      // the screen lists the Warnings, and an answer without them is not one to show (#382)
      Array.isArray(body.warnings)
        ? {
            kind: "served",
            language: body.language === null ? null : languageOf(body.language),
            examSpacingDays: body.examSpacingDays,
            creditLoadLimit: body.creditLoadLimit,
            version: body.version,
            warnings: body.warnings,
          }
        : undefined,
  });

/** The preferences the State File holds, and the revision a change has to be based on. */
export async function fetchSettings(client: ApiClient): Promise<SettingsResult> {
  return ask(() => client.api.settings.$get());
}

/**
 * Changes the preferences named and answers with what the file holds afterwards.
 *
 * `basedOn` is a parameter rather than something this module remembers, exactly as it is in
 * `timetable/picks.ts`: a module that kept "the last version I saw" would happily save a second
 * tab's change onto a revision the first tab replaced.
 *
 * The route parses its body with `bodyAs` rather than a validator, so the contract types the path
 * and the answer but not the body — which is why the request is cast, as the Pick routes' are.
 */
export async function saveSettings(
  client: ApiClient,
  change: SettingsChange,
  basedOn: SettingsVersion,
): Promise<SettingsResult> {
  const request = { json: { ...change, basedOn } } as InferRequestType<SaveRoute>;
  return ask(() => client.api.settings.$patch(request));
}

/**
 * What happened to a change the student asked for, when what happened was *not that*.
 *
 * There is no `moved` arm and that is the point: a language that changed flips the whole document,
 * and a number that changed stands in its field, so neither needs a sentence beside it. What
 * needs saying is a change that did not happen — and a preference change *can* fail, because it is a
 * change to a guarded document.
 *
 * …with one arm that is not "did not happen" and must not be said as though it were:
 * `unreadable-answer` is a change whose answer this page could not read, and whether it landed is
 * the thing nobody can establish (#207).
 */
export type SettingsNotice =
  | { kind: "refused"; reason: SettingsRefusal | undefined }
  | { kind: "unauthorized" }
  | { kind: "unreadable-answer" }
  | { kind: "unreachable" };

export type UseSettingsOptions = {
  client?: ApiClient;
  /**
   * How many times the Workspace has changed since the page loaded. Named among this hook's
   * dependencies for the same reason a screen names it among its own: another tab, or an editor,
   * can change the language in the file, and this page hears about anything on disk the one way
   * it hears about anything on disk (`./changes.ts`).
   */
  changes?: number;
};

export type SettingsUse = {
  /** The language to render in: the file's when it holds a choice, and the guess otherwise. */
  language: Language;
  /**
   * The numbers the file holds, or `undefined` while the page has no word on them, the last read having
   * failed among them: a number is shown only as the student's own (#184).
   */
  numbers: NumberSettings | undefined;
  /** The Warnings the last served read carried, `settings-unreadable` among them. */
  warnings: SettingsWarning[];
  /**
   * How a preference is changed, or `undefined` for *not now*.
   *
   * `undefined` until the settings have been read, which is structural rather than careful: a
   * change carries the revision it was based on, and `undefined` there is the claim that there is
   * no State File — so a page that had not read one would send a change that fails closed and
   * then tell the student their page was stale about something they had no part in. That is #111
   * exactly. Also `undefined` while a change is in flight, so a second click cannot be sent on a
   * revision the first has already moved past.
   */
  choose: ((change: SettingsChange) => void) | undefined;
  /** What the last change did, when it did nothing. Retired by the next one. */
  notice: SettingsNotice | undefined;
  /**
   * That the last read was **refused**, and which of the two things that means.
   *
   * A separate flag from `notice` because it is about a different moment: `notice` answers for a
   * change the student asked for, and this answers for a page that could not get their preferences.
   * `undefined` for an unauthorized or unreachable answer too, which the screen already says once
   * from the Catalog — two sentences about one dead server is noise.
   *
   *   - `"never"` — this page has never had them, so the language is a guess and no number is
   *     shown.
   *   - `"again"` — it had them and a later read was refused, so the language is the last
   *     it read, and the numbers are taken away. Distinguished because the sentence for `"never"` would be **false** here:
   *     a student reading Hebrew whose file was corrupted a moment ago is not without their language,
   *     and telling them they are is the kind of untruth #111 is about.
   *   - `"answer-unreadable"` — the answer itself could not be read, so the file was not reached
   *     at all as far as this page can tell. Neither of the other two sentences is true of it:
   *     both name a read of the preferences that failed, and nothing in an unparseable body says
   *     the preferences were read (#207).
   */
  unread: SettingsUnread | undefined;
  /**
   * How many changes this page has made that were saved.
   *
   * **The State File has two writers on one page now, and this is how they stay in step.** A
   * preference change moves the file's revision, and `TimetableScreen` holds its own revision for
   * every Pick and every undo — refreshed only by the Workspace poll, up to `DEFAULT_EVERY_MS`
   * away. Without this, switching language and then clicking a Group inside that window was
   * refused `state-file-changed`, and the student read "your click was not saved" for a staleness
   * their own language switch had caused. `App` adds this to the change count it hands the screen,
   * so the screen re-reads at once — which is what `TimetableScreen` already does for the undo
   * buttons after a save rather than waiting for the poll.
   */
  writes: number;
  /**
   * Ask for the preferences again, now.
   *
   * The other direction of the same problem: a Pick moves the revision this hook is holding, so
   * whatever saves a Pick calls this rather than leaving the next language switch to be refused for
   * the next two seconds. `useHistory.ask` exists for exactly this reason and is called from the
   * same place.
   */
  ask: () => void;
};

/** Which of the three things a read that brought no preferences means; see `SettingsUse.unread`. */
export type SettingsUnread = "never" | "again" | "answer-unreadable";

/** How a read failed: the two answers that bring no preferences and are not the same news. */
type ReadFailure = "refused" | "unreadable-answer";

/**
 * Which sentence a read that brought no preferences owes, out of what the answer was and whether
 * this page has ever held them.
 *
 * A function rather than three ternaries at the return, and taking `known` rather than reading it,
 * so the decision can be asked without a browser — the whole of the `never`/`again` distinction is
 * which of two sentences is **false**, and that is worth being able to test directly.
 */
export const unreadAfter = (
  failed: ReadFailure | undefined,
  everHeld: boolean,
): SettingsUnread | undefined => {
  if (failed === undefined) return undefined;
  // An answer nobody could read says nothing about the file, so neither "you are looking at the
  // defaults" nor "you are looking at the last version read" is what is true of it: what is true
  // is that this page has no word on the preferences at all.
  if (failed === "unreadable-answer") return "answer-unreadable";
  return everHeld ? "again" : "never";
};

/** What the page knows about the preferences: only ever set from an answer that carried them. */
type Known = { language: Language | null; numbers: NumberSettings; version: SettingsVersion; warnings: SettingsWarning[] };

/**
 * The language the page renders in, and the way to change it.
 *
 * Answers are counted rather than flagged, the way `useReloading` and `useHistory` count them: a
 * change's own write moves the Workspace change count, so the re-read that triggers can be sent
 * before the change lands and answer after it, and a bare "is this effect current" flag would let
 * that older answer put the previous language back.
 */
export function useSettings(options: UseSettingsOptions = {}): SettingsUse {
  const { client = api, changes = 0 } = options;
  const [known, setKnown] = useState<Known | undefined>(undefined);
  const [notice, setNotice] = useState<SettingsNotice | undefined>(undefined);
  /**
   * How the last read failed, or `undefined` for *it did not*. A kind and not a flag: a refusal
   * and an answer this page could not read are two different pieces of news, and until #207 they
   * were one (`unreadAfter`). Which sentence it owes is still decided at return.
   */
  const [readFailed, setReadFailed] = useState<ReadFailure | undefined>(undefined);
  /**
   * The answer a change was refused on, held by identity, so no second change goes out on a
   * revision the file has already moved past.
   *
   * `settingsStale` tells the student the page has re-read and to try again, and until #115's
   * reviewer found it that sentence was true only eventually: `saving` was already false, so a
   * student who followed the instruction before the re-read landed sent the same spent revision and
   * read the same sentence again. `TimetableScreen`'s `steppedOn` gates a press the same way and
   * for the same reason.
   *
   * By identity and not by revision, because a file reverted to the revision it had is still news
   * and waiting for a different string would wait for ever. Any newer answer releases it, because
   * `show` always builds a new object.
   */
  const [refusedOn, setRefusedOn] = useState<Known | undefined>(undefined);
  /** How many changes this page has saved; see `SettingsUse.writes`. */
  const [writes, setWrites] = useState(0);
  const [saving, setSaving] = useState(false);
  /** Ask again, for a refusal whose whole remedy is a fresher revision. */
  const [asks, setAsks] = useState(0);
  /** Which answer the page is showing. Every source of one moves it. */
  const shown = useRef(0);

  /** Ask again, now, rather than at the next poll. Stable, so a caller may memoise on it. */
  const ask = useCallback(() => setAsks((count) => count + 1), []);

  /**
   * A served answer, whoever it came from. The language is kept when the answer names one this
   * build cannot render, rather than snapping to the default — the file holds a language, and the
   * page not knowing the word for it is not the student having chosen English.
   */
  const show = (fresh: Extract<SettingsResult, { kind: "served" }>): void => {
    setKnown((was) => ({
      language: fresh.language === undefined ? (was?.language ?? null) : fresh.language,
      numbers: { examSpacingDays: fresh.examSpacingDays, creditLoadLimit: fresh.creditLoadLimit },
      version: fresh.version,
      warnings: fresh.warnings,
    }));
  };

  useEffect(() => {
    const mine = (shown.current += 1);
    // `fetchSettings` resolves rather than rejects for every answer the API can give, so there is
    // no `catch` here: a rejection would be a bug in the client, not an answer.
    void fetchSettings(client).then((fresh) => {
      if (shown.current !== mine) return;
      // Only these two bring no preferences and are news about them. An unauthorized or
      // unreachable answer is left alone deliberately: the screen already says that once from the
      // Catalog, and two sentences about one dead server is noise.
      setReadFailed(
        fresh.kind === "refused" || fresh.kind === "unreadable-answer" ? fresh.kind : undefined,
      );
      if (fresh.kind !== "served") return;
      show(fresh);
    });

    return () => {
      // whatever this run asked about is no longer what the page is waiting on
      shown.current += 1;
    };
  }, [client, changes, asks]);

  const choose =
    // Nothing read yet, a change in flight, or a change already refused on this very answer and
    // the re-read it asked for still on its way. All three are "the control cannot be honoured".
    known === undefined || saving || refusedOn === known
      ? undefined
      : (change: SettingsChange): void => {
          // whatever the last change was told, this one is the account owed now
          setNotice(undefined);
          setSaving(true);
          void saveSettings(client, change, known.version)
            .then((fresh) => {
              if (fresh.kind === "served") {
                // an answer from the write itself is the newest there is, by definition
                shown.current += 1;
                show(fresh);
                // This write moved the file's revision, and the screen is holding its own for the
                // next Pick. Counted so `App` can tell it at once instead of a poll later.
                setWrites((count) => count + 1);
                return;
              }
              setNotice(
                fresh.kind === "refused" ? { kind: "refused", reason: fresh.reason } : fresh,
              );
              // The file is not what this page read, so the revision in hand is spent and the
              // remedy is a fresher one. Only this reason among the refusals: nothing else is
              // mended by asking again, and holding the switch shut over a refusal with no answer
              // coming would disable it until something else happened to re-render.
              if (fresh.kind === "refused" && fresh.reason === "state-file-changed") {
                setRefusedOn(known);
                setAsks((count) => count + 1);
              }
              /**
               * An answer nobody could read is the same problem without the server's word for it:
               * the arm is reached from the served arm, so the `PATCH` may have written and
               * `known.version` may already be spent. So this asks again — the same "stop relying
               * on what you are holding and go and look" that `TimetableScreen.takeStep` does for
               * a step it could not read (#206).
               *
               * **`setWrites` is deliberately not moved, and `setRefusedOn` deliberately not set.**
               * `writes` means *this page saved a change*, which is exactly what is not known, and
               * `App` adds it to the screen's change count — so moving it would encode the claim
               * the sentence refuses to make. The screen's own revision is therefore left to the
               * Workspace poll, which is how it hears about every other write it did not make:
               * if the `PATCH` landed, the watcher saw the file change. `refusedOn` is left alone
               * because `settingsAnswerUnreadable` does not tell the student to try again, and a
               * switch held shut over a sentence that asks nothing of them is the control that
               * cannot be used and explains nothing — #111's failure.
               */
              if (fresh.kind === "unreadable-answer") setAsks((count) => count + 1);
              // A change whose save was made and whose revision could not be read (#326) is the
              // same "may have been saved", with the server's word for it, and gets the same
              // re-read and nothing more, for the reasons above (#344).
              if (fresh.kind === "refused" && fresh.reason === "save-revision-unreadable") {
                setAsks((count) => count + 1);
              }
            })
            // In a `finally` and not in the `then`: an answer this module could not read used to
            // reject, leaving this flag set and the switch dead and silent for the life of the
            // page. `readBody` now makes that an answer rather than a rejection, and this is the
            // belt as well — `useHistory.step` clears `stepping` the same way.
            .finally(() => setSaving(false));
        };

  return {
    // nobody chose, or nothing read yet: the guess, which nothing here ever sends
    language: known?.language ?? guessLanguage(navigator.languages),
    numbers: readFailed === undefined ? known?.numbers : undefined,
    warnings: known?.warnings ?? [],
    choose,
    notice,
    // Computed here rather than stored, so it reads the `known` of this render: a refused read
    // means two different things depending on whether this page ever had the preferences, and a
    // flag set inside the effect would have been deciding that from a stale closure.
    unread: unreadAfter(readFailed, known !== undefined),
    writes,
    ask,
  };
}
