/// <reference types="@vitest/browser-playwright" />
/**
 * That the Lesson Type and status hues can be read, in both schemes (#569): text on a tint of one at 4.5:1,
 * and a border or a mark in one at 3:1 on what is behind it. In a browser, because the colors are the ones
 * the stylesheet resolves for the week's own classes, so a changed token or a changed tint is both seen.
 * The stripes of a Clash, the hatching of a Group that would Clash if picked and the Exams' cards are held
 * the same way (#572, #575, #577).
 */
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../index.css";
import { Meter } from "../progress/ProgramView.tsx";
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
/** The WCAG relative luminance of a color as the browser draws it, however it is spelled, or of several one over another. */
function luminance(color: string | string[]): number {
  canvas.clearRect(0, 0, 1, 1);
  for (const layer of [color].flat()) {
    canvas.fillStyle = layer;
    canvas.fillRect(0, 0, 1, 1);
  }
  const [red = 0, green = 0, blue = 0, alpha] = canvas.getImageData(0, 0, 1, 1).data;
  if (alpha !== 255) throw new Error(`${color} is not opaque`);
  const [r, g, b] = [red, green, blue].map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(one: string, other: string | string[]): number {
  const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (light! + 0.05) / (dark! + 0.05);
}

/** The colors of an element's stripes, over the color they are drawn on. */
const striped = ({ backgroundImage, backgroundColor }: CSSStyleDeclaration): string[][] => {
  const stripes = [...new Set(backgroundImage.match(/(?:rgba?|color)\([^)]*\)/g))];
  if (stripes.length !== 2) throw new Error(`not two stripes: ${backgroundImage}`);
  return stripes.map((stripe) => [backgroundColor, stripe]);
};

const draw = (html: string): CSSStyleDeclaration[] => {
  host.innerHTML = html;
  return [...host.querySelectorAll("[data-read]")].map((element) => getComputedStyle(element));
};

/** Every pair under its limit, so that a failure names them all. */
const under = (pairs: Array<[what: string, on: string, behind: string | string[], least: number]>): string[] =>
  pairs.flatMap(([what, on, behind, least]) => {
    const measured = contrast(on, behind);
    return measured >= least ? [] : [`${what}: ${measured.toFixed(2)}, wanted ${least}`];
  });

describe.each(["light", "dark"] as const)("in the %s scheme", (scheme) => {
  beforeEach(() => applyScheme(ROOT, scheme));

  it.each(LESSON_SLOTS)("reads the text and the borders of a %s", (slot) => {
    const [paper, tile, name, detail, row, soft, dot, track, small, option, clash, clashName, clashDetail, other, otherDetail, hatched, kept] = draw(`
      <div data-read style="background: var(--paper)"></div>
      <div class="tile is-picked" data-lesson-slot="${slot}" data-read>
        <span class="tile-name" data-read>a</span><span class="tile-detail" data-read>a</span>
      </div>
      <button class="group-row" aria-pressed="true" data-lesson-slot="${slot}" data-read>
        <span class="text-ink-soft" data-read>a</span><span class="group-dot" data-read></span>
      </button>
      <div class="small-week"><div data-read><i data-lesson-slot="${slot}" data-read></i></div></div>
      <div class="tile" data-lesson-slot="${slot}" data-read></div>
      <div class="tile is-picked is-clashing" data-lesson-slot="${slot}" data-read>
        <span class="tile-name" data-read>a</span><span class="tile-detail" data-read>a</span>
      </div>
      <div class="tile is-picked is-clashing is-other" data-lesson-slot="${slot}" data-read><span class="tile-detail" data-read>a</span></div>
      <div class="tile is-hatched" data-lesson-slot="${slot}" data-read></div>
      <div class="small-week"><div><i data-kept data-lesson-slot="${slot}" data-read></i></div></div>`);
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
        ["the border of a Pick a suggestion is beside", kept!.borderTopColor, track!.backgroundColor, 3],
        ["the border of a Group not picked", option!.borderTopColor, paper!.backgroundColor, 3],
        ...striped(clash!).flatMap((stripe): Array<[string, string, string[], number]> => [
          ["a clashing Pick's name", clashName!.color, stripe, 4.5],
          ["a clashing Pick's details", clashDetail!.color, stripe, 4.5],
        ]),
        ...striped(other!).map((stripe): [string, string, string[], number] => ["another Course's, clashing", otherDetail!.color, stripe, 4.5]),
        ["the border of a Group that would Clash, on the week", hatched!.borderTopColor, paper!.backgroundColor, 3],
        ...striped(hatched!).map((stripe): [string, string, string[], number] => ["the border of a Group that would Clash, on its hatching", hatched!.borderTopColor, stripe, 3]),
      ]),
    ).toEqual([]);
    // and still lighter than a Pick's
    for (const notPicked of [option!, hatched!]) {
      expect(notPicked.borderTopStyle).toBe("dashed");
      expect(contrast(notPicked.borderTopColor, paper!.backgroundColor)).toBeLessThan(contrast(tile!.borderTopColor, paper!.backgroundColor));
    }
  });

  // a Pick that has moved or is gone (#586), on everything that says so
  it.each(LESSON_SLOTS)("reads the marks of a changed Pick of a %s", (slot) => {
    const tile = (kind: string): string =>
      `<div class="tile is-picked ${kind}" data-lesson-slot="${slot}" data-read><span class="tile-mark" data-read>a</span><span class="tile-name" data-read>a</span><span class="tile-detail" data-read>a</span></div>`;
    const [paper, row, rowMark, lineMark, tab, tabMark, moved, band, , , gone, , goneName, goneDetail] = draw(`
      <div data-read style="background: var(--paper)"></div>
      <button class="group-row" aria-pressed="true" data-lesson-slot="${slot}" data-read><span class="text-warn" data-read>a</span></button>
      <span class="text-warn" data-read>a</span>
      <div class="variant-tab" data-read><span class="tag is-warn" data-read>a</span></div>
      ${tile("")}${tile("is-gone")}`);
    expect(tab).toBeDefined();
    expect(
      under([
        ["the word on a block", band!.color, band!.backgroundColor, 4.5],
        ["the band on a block", band!.backgroundColor, moved!.backgroundColor, 3],
        ["the band on one that is gone", band!.backgroundColor, gone!.backgroundColor, 3],
        ["the name of one that is gone", goneName!.color, gone!.backgroundColor, 4.5],
        ["the details of one that is gone", goneDetail!.color, gone!.backgroundColor, 4.5],
        ["the border of one that is gone", gone!.borderTopColor, gone!.backgroundColor, 3],
        ["a chosen Group's row", rowMark!.color, row!.backgroundColor, 4.5],
        ["a Course's row and the line under the week", lineMark!.color, paper!.backgroundColor, 4.5],
        ["a tab", tabMark!.color, tabMark!.backgroundColor, 4.5],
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

  it("sees the planned part of a Progress bar, and less of it than of the done part", async () => {
    const root = createRoot(host);
    root.render(<Meter done={5} planned={5} needed={20} />);
    await vi.waitFor(() => expect(host.querySelectorAll("i")).toHaveLength(2));
    const [track, done, planned] = [host.firstElementChild!, ...host.querySelectorAll("i")].map((part) => getComputedStyle(part).backgroundColor);
    expect(under([["done", done!, track!, 3], ["planned", planned!, track!, 3]])).toEqual([]);
    expect(contrast(planned!, track!)).toBeLessThan(contrast(done!, track!));
    root.unmount();
  });

  it("reads the Exams' cards, and what the Exam Calendar says around them", () => {
    const card = (kind: string): string => `
      <button class="exam-card ${kind}" data-read>
        <span class="exam-date" data-read>a</span><span class="exam-detail" data-read>a</span><span class="exam-words" data-read>a</span>
      </button>`;
    const read = (kind: string) => draw(`<div class="exam-view">${card(kind)}</div>`) as [CSSStyleDeclaration, CSSStyleDeclaration, CSSStyleDeclaration, CSSStyleDeclaration];
    const [paper] = draw(`<div data-read style="background: var(--paper)"></div>`).map(({ backgroundColor }) => backgroundColor);
    const pairs = ["", "is-later", "is-clashing", "is-other"].flatMap((kind): Array<[string, string, string | string[], number]> => {
      const [box, first, detail, words] = read(kind);
      const [border, texts] = [box.borderInlineStartColor, [first.color, detail.color, ...(kind === "is-clashing" ? [words.color] : [])]];
      const behind = kind === "is-clashing" ? striped(box) : [box.backgroundColor];
      return [
        ...behind.flatMap((on) => texts.map((text, at): [string, string, string | string[], number] => [`a card ${kind}, line ${at + 1}`, text, on, 4.5])),
        // the others lose their color on purpose, and their words say all of it
        ...(kind === "is-other" ? [] : [[`a card ${kind}, its border`, border, paper!, 3] as [string, string, string, number]]),
      ];
    });
    const [since, tight, free, today] = draw(`
      <div class="exam-view"><div class="exam-calendar"><ol>
        <li><p class="exam-since" data-read>a</p><p class="exam-since is-tight" data-read>a</p></li>
        <li class="is-free" data-read></li>
        <li aria-current="date"><span class="exam-day-number" data-read>a</span></li>
      </ol></div></div>`);
    expect(
      under([
        ...pairs,
        ["the days since", since!.color, paper!, 4.5],
        ["too few of them", tight!.color, paper!, 4.5],
        ["a day with no Exam", free!.color, paper!, 4.5],
        ["today", today!.color, today!.backgroundColor, 4.5],
      ]),
    ).toEqual([]);
  });
});
