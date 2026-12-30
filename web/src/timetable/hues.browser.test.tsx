/// <reference types="@vitest/browser-playwright" />
/**
 * That the Lesson Type and status hues can be read, in both schemes (#569): text on a tint of one at 4.5:1,
 * and a border or a mark in one at 3:1 on what is behind it. In a browser, because the colors are the ones
 * the stylesheet resolves for the week's own classes, so a changed token or a changed tint is both seen.
 *
 * Not held here, because the light scheme never did: a hue at 55%, as the dashed border of a Group not
 * picked and the planned part of a Progress bar have it, whose words say the same; and the small text of a
 * Pick that Clashes, where a stripe of red pen runs under it.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../index.css";
import { applyScheme } from "../scheme.ts";
import { LESSON_SLOTS } from "./lessonType.ts";

const ROOT = document.documentElement;
const STATUSES = ["planned", "registered", "passed", "failed", "exempt", "credited"];

let host: HTMLElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => {
  host.remove();
  applyScheme(ROOT, "system");
});

const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
/** The WCAG relative luminance of a color as the browser draws it, however it is spelled. */
function luminance(color: string): number {
  canvas.clearRect(0, 0, 1, 1);
  canvas.fillStyle = color;
  canvas.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0, alpha] = canvas.getImageData(0, 0, 1, 1).data;
  if (alpha !== 255) throw new Error(`${color} is not opaque`);
  const [r, g, b] = [red, green, blue].map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(one: string, other: string): number {
  const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (light! + 0.05) / (dark! + 0.05);
}

const draw = (html: string): CSSStyleDeclaration[] => {
  host.innerHTML = html;
  return [...host.querySelectorAll("[data-read]")].map((element) => getComputedStyle(element));
};

/** Every pair under its limit, so that a failure names them all. */
const under = (pairs: Array<[what: string, on: string, behind: string, least: number]>): string[] =>
  pairs.flatMap(([what, on, behind, least]) => {
    const measured = contrast(on, behind);
    return measured >= least ? [] : [`${what}: ${measured.toFixed(2)}, wanted ${least}`];
  });

describe.each(["light", "dark"] as const)("in the %s scheme", (scheme) => {
  beforeEach(() => applyScheme(ROOT, scheme));

  it.each(LESSON_SLOTS)("reads the text and the borders of a %s", (slot) => {
    const [paper, tile, name, detail, row, soft, dot, track, small] = draw(`
      <div data-read style="background: var(--paper)"></div>
      <div class="tile is-picked" data-lesson-slot="${slot}" data-read>
        <span class="tile-name" data-read>a</span><span class="tile-detail" data-read>a</span>
      </div>
      <button class="group-row" aria-pressed="true" data-lesson-slot="${slot}" data-read>
        <span class="text-ink-soft" data-read>a</span><span class="group-dot" data-read></span>
      </button>
      <div class="small-week"><div data-read><i data-lesson-slot="${slot}" data-read></i></div></div>`);
    expect(tile!.backgroundColor).not.toBe(paper!.backgroundColor);
    expect(row!.backgroundColor).not.toBe(paper!.backgroundColor);
    expect(
      under([
        ["a Pick's name", name!.color, tile!.backgroundColor, 4.5],
        ["a Pick's details", detail!.color, tile!.backgroundColor, 4.5],
        ["a Pick's border on its tint", tile!.borderTopColor, tile!.backgroundColor, 3],
        ["a Pick's border on the week", tile!.borderTopColor, paper!.backgroundColor, 3],
        ["a chosen Group's text", row!.color, row!.backgroundColor, 4.5],
        ["a chosen Group's details", soft!.color, row!.backgroundColor, 4.5],
        ["a chosen Group's dot", dot!.borderTopColor, row!.backgroundColor, 3],
        ["a suggestion's block", small!.backgroundColor, track!.backgroundColor, 3],
      ]),
    ).toEqual([]);
  });

  it("sees the mark of every status", () => {
    const [paper, track, ...marks] = draw(
      `<div data-read style="background: var(--paper)"></div><div data-read style="background: var(--rule-soft)"></div>${STATUSES.map((status) => `<i data-read style="color: var(--status-${status})"></i>`).join("")}`,
    );
    expect(new Set(marks.map(({ color }) => color)).size).toBe(STATUSES.length);
    expect(
      under([
        ...marks.map(({ color }, at): [string, string, string, number] => [STATUSES[at]!, color, paper!.backgroundColor, 3]),
        // the done part of a Progress bar
        ["passed, in a bar", marks[STATUSES.indexOf("passed")]!.color, track!.backgroundColor, 3],
      ]),
    ).toEqual([]);
  });
});
