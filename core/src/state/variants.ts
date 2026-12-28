import { DEFAULT_VARIANT_NAME, variantAt, withVariant, type VariantRef } from "./picks.ts";
import type { GroupPick, State, Timetable, Variant } from "./schema.ts";
import { timetableAt, variantNamed, withTimetable, type TimetableAt } from "./timetable.ts";

/**
 * The Variant edits: create, duplicate, rename, delete and make primary (#281), and mark and
 * unmark the registered one (#297).
 *
 * Each is a plain `state -> state` function beside the Pick edits, and `app` hands each to the
 * guarded writer with its own label, so each is one undo step (ADR-0013). None of them refuses
 * anything. A name that collides with another Variant's is written and reported by
 * `variantWarnings`, because every domain check is a Warning and an edit always goes through
 * (docs/design.md, "API and data rules").
 *
 * **A Variant is addressed by its name**, as `VariantRef` already has it. Two Variants sharing a
 * name is the collision `variantWarnings` names, and while it lasts the name alone addresses the
 * first of them in file order — the same one `variantAt` reads — so every edit agrees with
 * every read about which Variant a tab means. A `VariantRef` may also carry the Variant's
 * position, which reaches the others of that name (#322); every edit and read here honours it the
 * same way, through `variantNamed`.
 *
 * **Exactly one primary**, kept by the edits rather than only checked: making one primary
 * clears the flag on every other Variant of the Timetable in the same edit, and deleting the
 * primary promotes the first remaining one. A file that already breaks the rule — hand edited —
 * is repaired by the first of those, and the second never makes a breach worse.
 */

/** What `variantWarnings` reports about one Semester's Variants. */
export type VariantWarning =
  /** Two or more Variants of one Timetable carry this name, so it addresses the first. */
  | { kind: "variant-name-not-unique"; name: string }
  /** A Timetable with Variants should have exactly one primary; this one has `primaries`. */
  | { kind: "primary-variant-not-unique"; primaries: number }
  /** At most one Variant of a Timetable is the registered one; this one has `registered` (#297). */
  | { kind: "registered-variant-not-unique"; registered: number };

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * A name no Variant of this Timetable has yet: the first free letter, then the letters again
 * with a number after them.
 *
 * A letter rather than a translated word, for the reason `DEFAULT_VARIANT_NAME` gives: a
 * Variant's name is the student's own text, written into their file, and a name that arrived
 * from the UI language would read as the wrong language the moment they switched. It is what a
 * duplicated or a new Variant is called until the student names it.
 */
export function freeVariantName(state: State, at: TimetableAt): string {
  const taken = new Set(timetableAt(state, at)?.variants.map((variant) => variant.name));
  for (let round = 1; ; round++) {
    const suffix = round === 1 ? "" : String(round);
    for (const letter of LETTERS) {
      if (!taken.has(`${letter}${suffix}`)) return `${letter}${suffix}`;
    }
  }
}

/**
 * Which Variant a read is about: the one named, while it exists; otherwise the primary;
 * otherwise the first; and `DEFAULT_VARIANT_NAME` for a Timetable with none, which is the name
 * a first Pick creates.
 *
 * A name that no longer exists falls back rather than reading as an empty Variant, so a tab
 * another window deleted shows the student their primary rather than a week with nothing on it
 * that no file holds.
 */
export function resolveVariantName(
  state: State,
  at: TimetableAt,
  requested: string | undefined,
): string {
  return resolveVariant(state, at, requested).variant;
}

/**
 * `resolveVariantName`, and the position of the Variant it resolved to (#322): `position` is
 * honoured as `variantNamed` honours it, so of two Variants sharing a name the read is about the
 * one asked for. The position comes back `undefined` for a Timetable with no such Variant yet.
 */
export function resolveVariant(
  state: State,
  at: TimetableAt,
  requested: string | undefined,
  position?: number,
): { variant: string; position: number | undefined } {
  const timetable = timetableAt(state, at);
  const variants = timetable?.variants ?? [];
  const found =
    (requested === undefined ? undefined : variantNamed(timetable, requested, position)) ??
    variants.find((variant) => variant.primary) ??
    variants[0];
  if (found === undefined) return { variant: DEFAULT_VARIANT_NAME, position: undefined };
  return { variant: found.name, position: variants.indexOf(found) };
}

/**
 * Where the Variant a `VariantRef` addresses stands in file order, or `undefined` when there is
 * none: what an answer about it carries so a page can address it again while its name is shared
 * (#322).
 */
export function variantPosition(state: State, at: VariantRef): number | undefined {
  const timetable = timetableAt(state, at);
  const held = variantNamed(timetable, at.variant, at.position);
  return held === undefined ? undefined : timetable!.variants.indexOf(held);
}

/**
 * Rewrites the Variant list of one Timetable. A rewrite handing back the list it was given
 * changes nothing, and the same State comes back (`withTimetable`).
 */
const withVariants = (
  state: State,
  at: TimetableAt,
  rewrite: (variants: Variant[], timetable: Timetable) => Variant[],
): State =>
  withTimetable(state, at, (timetable) => {
    const variants = rewrite(timetable.variants, timetable);
    return variants === timetable.variants ? timetable : { ...timetable, variants };
  });

/**
 * Creates an empty Variant with this name, making the Timetable if the Semester has none yet,
 * the way a first Pick does. It is primary only when it is the Timetable's first.
 *
 * A name already in use is created anyway, and `variantWarnings` names the collision.
 */
export function createVariant(state: State, at: VariantRef): State {
  return withVariants(state, at, (variants) => [
    ...variants,
    { name: at.variant, primary: variants.length === 0, picks: [], tray: [] },
  ]);
}

/**
 * Copies a Variant under a new name, right after the one it was copied from. Everything the
 * Variant holds is copied — its Picks, snapshots included, and its Tray (#283) — so the copy
 * starts as the same week and the same working set, and changing one never changes the other. The copy is never primary
 * and never registered (#297): the student registers with one Variant, and duplicating it is how
 * they try something else.
 */
export function duplicateVariant(state: State, from: VariantRef, name: string): State {
  return withVariants(state, from, (variants, timetable) => {
    const source = variantNamed(timetable, from.variant, from.position);
    if (source === undefined) return variants;

    // never registered either: the student registered with the original, not with this
    const { registered: _original, ...held } = source;
    const copy: Variant = { ...held, name, primary: false };
    const index = variants.indexOf(source);
    return [...variants.slice(0, index + 1), copy, ...variants.slice(index + 1)];
  });
}

/** The longest Variant name the API takes, so a longer one could never be addressed again. */
const LONGEST_NAME = 200;

/**
 * What a Variant the Generator makes from another is called (#444): `<source name> (<word> N)`, with the
 * smallest `N` no Variant of the Timetable has. A long source name is cut to make room. `word` is the
 * page's, in the language it is in (#517), and an ordinary part of the name from then on.
 */
export function generatedVariantName(state: State, from: VariantRef, word: string): string {
  const taken = new Set(timetableAt(state, from)?.variants.map((variant) => variant.name));
  for (let count = 1; ; count++) {
    const suffix = ` (${word} ${count})`;
    const name = from.variant.slice(0, LONGEST_NAME - suffix.length) + suffix;
    if (!taken.has(name)) return name;
  }
}

/**
 * Makes a new Variant of one Generator candidate (#444), right after the one it was generated for:
 * the candidate's Picks, and the source's Tray. Never primary and never registered, as a duplicate
 * is not.
 *
 * The Courses the source had picked are written into the copied Tray, because they were in the
 * source's through its Picks, and one the Generator left out would otherwise vanish from the copy.
 *
 * A source the file does not hold is made first, empty: a Semester whose Tray is only planned
 * Attempts shows a Variant no file holds yet, and without it the new one would be the Timetable's
 * only Variant and not primary.
 */
export function generateVariant(
  state: State,
  from: VariantRef,
  name: string,
  picks: readonly GroupPick[],
): State {
  const held = variantAt(state, from) === undefined ? createVariant(state, from) : state;
  const source = variantAt(held, from)!;
  const tray = [...new Set([...source.tray, ...source.picks.map((pick) => pick.courseNumber)])];
  const position = variantPosition(held, from)! + 1;
  return withVariant(duplicateVariant(held, from, name), { ...from, variant: name, position }, (copy) => ({
    ...copy,
    tray,
    picks: [...picks],
  }));
}

/** Renames a Variant where it stands. A name already in use is a Warning, not a refusal. */
export function renameVariant(state: State, at: VariantRef, name: string): State {
  return withVariants(state, at, (variants, timetable) => {
    const held = variantNamed(timetable, at.variant, at.position);
    if (held === undefined || held.name === name) return variants;

    return variants.map((variant) => (variant === held ? { ...variant, name } : variant));
  });
}

/**
 * Deletes a Variant. Deleting the primary promotes the first remaining Variant in file order,
 * so a Timetable with Variants always has one — unless another one is already primary, which a
 * hand-edited file can say, and then nobody is promoted rather than a third being added to the
 * breach. Deleting the last Variant leaves a Timetable with none, which is a valid file: its
 * Blocked Times stay, and the next Pick makes a Variant again.
 */
export function deleteVariant(state: State, at: VariantRef): State {
  return withVariants(state, at, (variants, timetable) => {
    const held = variantNamed(timetable, at.variant, at.position);
    if (held === undefined) return variants;

    const remaining = variants.filter((variant) => variant !== held);
    const promote = held.primary && remaining.length > 0 && !remaining.some((v) => v.primary);
    return promote
      ? remaining.map((variant, index) => (index === 0 ? { ...variant, primary: true } : variant))
      : remaining;
  });
}

/**
 * Makes one Variant the primary and every other Variant of its Timetable not, in one edit — so
 * nothing the student does can leave the file saying two Variants are primary. Hands the same
 * State back when that is already exactly so.
 */
export function setPrimaryVariant(state: State, at: VariantRef): State {
  return withVariants(state, at, (variants, timetable) => {
    const held = variantNamed(timetable, at.variant, at.position);
    if (held === undefined) return variants;
    if (variants.every((variant) => variant.primary === (variant === held))) return variants;

    return variants.map((variant) =>
      variant.primary === (variant === held) ? variant : { ...variant, primary: variant === held },
    );
  });
}

/**
 * Marks one Variant as the one the student registered with (#297), **and makes it the primary**,
 * clearing both flags on every other Variant of its Timetable in the same edit — so nothing the
 * student does can leave two registered Variants, and the registered one is always the primary.
 * Hands the same State back when that is already exactly so.
 *
 * Only the flags: offering to bring the Plan along is `markRegistered` (`../plan/registration.ts`), which
 * calls this and then applies the Plan Diffs in the same edit.
 */
export function setRegisteredVariant(state: State, at: VariantRef): State {
  return withVariants(state, at, (variants, timetable) => {
    const held = variantNamed(timetable, at.variant, at.position);
    if (held === undefined) return variants;
    const settled = (variant: Variant): boolean =>
      variant === held
        ? variant.primary && variant.registered === true
        : !variant.primary && variant.registered === undefined;
    if (variants.every(settled)) return variants;

    return variants.map((variant) => {
      if (settled(variant)) return variant;
      if (variant === held) return { ...variant, primary: true, registered: true };
      const { registered: _cleared, ...rest } = variant;
      return { ...rest, primary: false };
    });
  });
}

/**
 * Takes the registered mark off a Variant, and only that (#297): it stays primary, and nothing a
 * mark with "apply all" did to the Plan is reversed — undo is how that is reversed (ADR-0013).
 * Hands the same State back when the Variant carries no mark.
 */
export function clearRegisteredVariant(state: State, at: VariantRef): State {
  return withVariants(state, at, (variants, timetable) => {
    const held = variantNamed(timetable, at.variant, at.position);
    if (held === undefined || held.registered === undefined) return variants;

    return variants.map((variant) => {
      if (variant !== held) return variant;
      const { registered: _cleared, ...rest } = variant;
      return rest;
    });
  });
}

/**
 * What is wrong with one Semester's Variants as they stand: a name two of them share, a
 * Timetable whose Variants do not have exactly one primary, and one with more than one registered
 * — which only a hand-edited file can hold, since `setRegisteredVariant` clears the others.
 *
 * Computed from a State rather than read off the file, so it describes the file **after** an
 * edit: an edit's answer carries the Warnings of the file it read, and a collision the edit has
 * just made is not among those. `parseStateFile` still reports a broken primary and a second
 * registered Variant as it reads, for whoever reads a whole file; this is the Timetable screen's
 * account of the Timetable it shows.
 */
export function variantWarnings(state: State, at: TimetableAt): VariantWarning[] {
  const variants = timetableAt(state, at)?.variants ?? [];
  const warnings: VariantWarning[] = [];

  const seen = new Set<string>();
  const reported = new Set<string>();
  for (const variant of variants) {
    if (seen.has(variant.name) && !reported.has(variant.name)) {
      warnings.push({ kind: "variant-name-not-unique", name: variant.name });
      reported.add(variant.name);
    }
    seen.add(variant.name);
  }

  const primaries = variants.filter((variant) => variant.primary).length;
  if (variants.length > 0 && primaries !== 1) {
    warnings.push({ kind: "primary-variant-not-unique", primaries });
  }

  const registered = registeredNotUnique(variants);
  if (registered !== undefined) warnings.push(registered);
  return warnings;
}

/**
 * The one rule for "at most one registered Variant" (#297), and the one place its Warning is made
 * (#356): `parseStateFile` reports it for whoever reads the whole file, with where it is, and
 * `variantWarnings` for the Timetable screen, about the State after an edit — the way
 * `primary-variant-not-unique` is reported by both. Only a hand-edited file holds two, since
 * `setRegisteredVariant` clears the others.
 */
export function registeredNotUnique(
  variants: readonly Variant[],
): Extract<VariantWarning, { kind: "registered-variant-not-unique" }> | undefined {
  const registered = variants.filter((variant) => variant.registered === true).length;
  return registered > 1 ? { kind: "registered-variant-not-unique", registered } : undefined;
}
