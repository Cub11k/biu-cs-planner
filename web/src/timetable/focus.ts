/**
 * Gives the focus to the first of these that is there, once an edit took away the control that had it
 * (#493). Only when nothing has it: a student who went on meanwhile keeps their place.
 */
export function focusWhenLost(...wanted: ReadonlyArray<HTMLElement | null | undefined>): void {
  if (document.activeElement !== null && document.activeElement !== document.body) return;
  wanted.find((element) => element !== null && element !== undefined)?.focus();
}
